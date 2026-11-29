import { t } from "./i18n";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatEther, zeroAddress, type Address } from "viem";
import { publicClient } from "./chain";
import { CHAIN_ID } from "./constants";
import { launchPrice, marketCapEth, priceFromSqrt, progressOf, blockToTime } from "./format";
import { applyTransfers, mergeSwapRows, readLaunchStates, scanLaunchLogs, scanMarketLogs, type Holders, type Launch, type MarketRef, type Snapshot, type SwapRow } from "./indexer";
import { cleanText } from "./metadata";

export type Market = Launch & {
  key: string; // lowercase curve
  price: number; // ETH per token
  mcap: number; // ETH
  progress: number; // 0..1
  vol24h: number; // ETH
  trades: number;
  trades24h: number;
  change24h: number | null; // fraction
  createdAt: number; // unix seconds
  lastTradeAt: number | null;
  traders: number; // distinct wallets that traded
  holders: number; // wallets holding a balance, excluding the curve and pool
  spark: number[]; // prices after the last trades, oldest first
};

type DataState = {
  ready: boolean;
  error: string | null;
  syncing: boolean;
  head: number;
  headTime: number;
  markets: Market[];
  byToken: Map<string, Market>;
  swaps: Record<string, SwapRow[]>;
  holders: Holders;
  refreshNow: () => Promise<void>;
  refreshOne: (curve: Address) => Promise<void>;
  addLocalLaunch: (curve: Address, token: Address, creator: Address, block: number, tx: `0x${string}`, configId: string, metadataURI: string) => Promise<void>;
};

const Ctx = createContext<DataState | null>(null);
const POLL_MS = 6_000;
const FULL_STATE_MS = 60_000;
/** Test builds against a local fork skip the periodic full-state refresh (every read is remote there). */
const LITE = import.meta.env.VITE_ONDOL_LITE === "1";

function derive(l: Launch, rows: SwapRow[] | undefined, bal: Record<string, string> | undefined, head: number, headTime: number): Market {
  const swaps = rows ?? [];
  const cutoff = head - 86_400;
  let vol24h = 0;
  let trades24h = 0;
  let firstIn24: SwapRow | undefined;
  let lastBefore: SwapRow | undefined;
  const traders = new Set<string>();
  for (const s of swaps) {
    traders.add(s[2].toLowerCase());
    if (s[0] >= cutoff) {
      vol24h += Number(formatEther(BigInt(s[3])));
      trades24h++;
      firstIn24 ??= s;
    } else lastBefore = s;
  }
  const price = launchPrice(l, swaps);
  const ref = lastBefore ?? firstIn24;
  const refPrice = ref ? priceFromSqrt(ref[5], l.decimals) : null;
  const change24h = refPrice && trades24h > 0 ? price / refPrice - 1 : null;
  const last = swaps[swaps.length - 1];
  return {
    ...l,
    name: cleanText(l.name).slice(0, 64) || "Unnamed",
    symbol: cleanText(l.symbol).slice(0, 16) || "?",
    meta: { ...l.meta, description: l.meta.description ? cleanText(l.meta.description) : undefined },
    key: l.curve.toLowerCase(),
    price,
    mcap: marketCapEth(l, price),
    progress: progressOf(l),
    vol24h,
    trades: swaps.length,
    trades24h,
    change24h,
    createdAt: blockToTime(l.block, head, headTime),
    lastTradeAt: last ? blockToTime(last[0], head, headTime) : null,
    traders: traders.size,
    holders: countHolders(l, bal),
    spark: [...swaps.slice(-30).map((r) => priceFromSqrt(r[5], l.decimals)), price],
  };
}

export function countHolders(l: Launch, bal: Record<string, string> | undefined) {
  if (!bal) return 0;
  const skip = new Set([l.curve.toLowerCase(), l.canonicalPool.toLowerCase(), zeroAddress]);
  let n = 0;
  for (const a in bal) if (!skip.has(a)) n++;
  return n;
}

/** The token page the user has open; its transfers are always followed live. */
let focusToken: string | null = null;
export function setFocusToken(t: string | null) { focusToken = t; }

const refOf = (l: Launch): MarketRef => ({ curve: l.curve, token: l.token, pool: l.canonicalPool });

export function DataProvider({ children }: { children: ReactNode }) {
  const [launches, setLaunches] = useState<Launch[]>([]);
  const [swaps, setSwaps] = useState<Record<string, SwapRow[]>>({});
  const [holders, setHolders] = useState<Holders>({});
  const swapsRef = useRef<Record<string, SwapRow[]>>({});
  swapsRef.current = swaps;
  const [head, setHead] = useState(0);
  const [headTime, setHeadTime] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const lastBlock = useRef(0);
  const launchesRef = useRef<Launch[]>([]);
  const busy = useRef(false);
  const lastFull = useRef(0);

  launchesRef.current = launches;

  const mergeSwaps = useCallback((part: Record<string, SwapRow[]>) => {
    if (Object.keys(part).length === 0) return;
    setSwaps((prev) => mergeSwapRows(prev, part));
  }, []);

  const upsert = useCallback((rows: Launch[]) => {
    if (!rows.length) return;
    setLaunches((prev) => {
      const map = new Map(prev.map((l) => [l.curve.toLowerCase(), l]));
      for (const r of rows) map.set(r.curve.toLowerCase(), r);
      return [...map.values()].sort((a, b) => b.block - a.block);
    });
  }, []);

  const sync = useCallback(async (forceFull = false) => {
    if (busy.current || lastBlock.current === 0) return;
    busy.current = true;
    try {
      const blk = await publicClient.getBlock();
      const to = Number(blk.number);
      const from = lastBlock.current + 1;
      if (to >= from) {
        if (to - from > 20_000) setSyncing(true);
        const fresh = await scanLaunchLogs(publicClient, BigInt(from), BigInt(to), 6);
        const freshRefs: MarketRef[] = fresh.map((f) => ({ curve: f.curve, token: f.token, pool: zeroAddress }));
        const all = [...launchesRef.current.map(refOf), ...freshRefs];
        // 1. Trades: one request with no address filter, so the cost does not grow with the token count.
        const swapsPart = await scanMarketLogs(publicClient, all, BigInt(from), BigInt(to), 6, undefined, true, "swaps");
        const touched = new Set(Object.keys(swapsPart.swaps));
        // 2. Transfers (holders) and buyer names for first buys: only markets that moved, new ones and the open token.
        const focus = focusToken?.toLowerCase();
        const detail = all.filter((r) => touched.has(r.curve.toLowerCase()) || freshRefs.includes(r) || r.token.toLowerCase() === focus);
        const part = detail.length ? await scanMarketLogs(publicClient, detail, BigInt(from), BigInt(to), 6) : { swaps: {}, transfers: [] as never[] };
        // Detailed rows win: they carry the real buyer for first buys made through the executor.
        mergeSwaps(mergeSwapRows(part.swaps, swapsPart.swaps));
        if (part.transfers.length) setHolders((h) => applyTransfers(h, part.transfers));
        for (const k of Object.keys(part.swaps)) touched.add(k);
        const stale = launchesRef.current.filter((l) => touched.has(l.curve.toLowerCase()));
        // Curve state only changes through trades and graduation, so a full refresh only needs the
        // markets that are waiting to graduate (or everything once, at start).
        const full = forceFull || Date.now() - lastFull.current > FULL_STATE_MS;
        const waiting = launchesRef.current.filter((l) => l.status === 2);
        const targets = LITE ? stale : full ? (forceFull ? launchesRef.current.filter((l) => l.status !== 3) : [...waiting, ...stale]) : stale;
        if (full) lastFull.current = Date.now();
        const updated = await readLaunchStates(publicClient, [...targets, ...fresh]);
        // A market that graduated in this window: pick up its pool trades since its last curve trade.
        const before = new Map(launchesRef.current.map((l) => [l.curve.toLowerCase(), l.canonicalPool]));
        const newPools = updated.filter((u) => u.canonicalPool !== zeroAddress && before.get(u.curve.toLowerCase()) !== u.canonicalPool);
        if (newPools.length) {
          const startAt = Math.min(...newPools.map((u) => swapsRef.current[u.curve.toLowerCase()]?.at(-1)?.[0] ?? u.block), from);
          const extra = await scanMarketLogs(publicClient, newPools.map((u) => ({ curve: u.curve, token: u.token, pool: u.canonicalPool })), BigInt(startAt), BigInt(to), 6);
          const poolOnly: Record<string, SwapRow[]> = {};
          for (const [k, rows] of Object.entries(extra.swaps)) poolOnly[k] = rows.filter((r) => r[7] === 1);
          mergeSwaps(poolOnly);
        }
        upsert(updated);
        lastBlock.current = to;
      }
      setHead(to);
      setHeadTime(Number(blk.timestamp));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message.split("\n")[0]! : t("Could not reach the GIWA RPC."));
    } finally {
      busy.current = false;
      setSyncing(false);
    }
  }, [mergeSwaps, upsert]);

  // Boot from the static snapshot, then catch up live.
  useEffect(() => {
    let stop = false;
    (async () => {
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}data/snapshot.json`, { cache: "no-cache" });
        const snap = (await res.json()) as Snapshot;
        // Older snapshots have 7-field rows: give them a curve venue and a stable index.
        if ((snap.version as number) !== 2) for (const rows of Object.values(snap.swaps)) rows.forEach((r, i) => { r[7] ??= 0; r[8] ??= i; });
        if (snap.chainId !== CHAIN_ID) throw new Error("Snapshot is for a different chain");
        if (stop) return;
        setLaunches(snap.launches);
        setSwaps(snap.swaps);
        setHolders(snap.version === 2 ? snap.holders ?? {} : {});
        lastBlock.current = snap.lastBlock;
        setHead(snap.lastBlock);
        setHeadTime(snap.lastBlockTime);
        setReady(true);
        lastFull.current = 0;
        await sync(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setReady(true);
      }
    })();
    return () => { stop = true; };
  }, [sync]);

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") void sync();
    }, POLL_MS);
    return () => clearInterval(t);
  }, [sync]);

  const refreshOne = useCallback(async (curve: Address) => {
    const l = launchesRef.current.find((x) => x.curve.toLowerCase() === curve.toLowerCase());
    if (!l) return;
    const [u] = await readLaunchStates(publicClient, [l]);
    if (u) upsert([u]);
    await sync();
  }, [upsert, sync]);

  const addLocalLaunch = useCallback(async (curve: Address, token: Address, creator: Address, block: number, tx: `0x${string}`, configId: string, metadataURI: string) => {
    const rows = await readLaunchStates(publicClient, [{ curve, token, creator, block, tx, configId, metadataURI }]);
    upsert(rows);
  }, [upsert]);

  const markets = useMemo(
    () => launches.map((l) => derive(l, swaps[l.curve.toLowerCase()], holders[l.token.toLowerCase()], head, headTime)),
    [launches, swaps, holders, head, headTime],
  );
  const byToken = useMemo(() => {
    const m = new Map<string, Market>();
    for (const x of markets) {
      m.set(x.token.toLowerCase(), x);
      m.set(x.curve.toLowerCase(), x);
    }
    return m;
  }, [markets]);

  const value = useMemo<DataState>(() => ({
    ready, error, syncing, head, headTime, markets, byToken, swaps, holders,
    refreshNow: () => sync(true), refreshOne, addLocalLaunch,
  }), [ready, error, syncing, head, headTime, markets, byToken, swaps, holders, sync, refreshOne, addLocalLaunch]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useData() {
  const v = useContext(Ctx);
  if (!v) throw new Error("DataProvider missing");
  return v;
}
