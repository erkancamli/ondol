import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { formatEther, type Address } from "viem";
import { publicClient } from "./chain";
import { CHAIN_ID } from "./constants";
import { launchPrice, marketCapEth, priceFromSqrt, progressOf, blockToTime } from "./format";
import { readLaunchStates, scanLaunchLogs, scanSwapLogs, type Launch, type Snapshot, type SwapRow } from "./indexer";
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
  holders: number; // distinct buyers seen (approximation shown as "traders")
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
  refreshNow: () => Promise<void>;
  refreshOne: (curve: Address) => Promise<void>;
  addLocalLaunch: (curve: Address, token: Address, creator: Address, block: number, tx: `0x${string}`, configId: string, metadataURI: string) => Promise<void>;
};

const Ctx = createContext<DataState | null>(null);
const POLL_MS = 6_000;
const FULL_STATE_MS = 60_000;
/** Test builds against a local fork skip the periodic full-state refresh (every read is remote there). */
const LITE = import.meta.env.VITE_ONDOL_LITE === "1";

function derive(l: Launch, rows: SwapRow[] | undefined, head: number, headTime: number): Market {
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
    holders: traders.size,
    spark: [...swaps.slice(-30).map((r) => priceFromSqrt(r[5], l.decimals)), price],
  };
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [launches, setLaunches] = useState<Launch[]>([]);
  const [swaps, setSwaps] = useState<Record<string, SwapRow[]>>({});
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
    setSwaps((prev) => {
      const next = { ...prev };
      for (const [k, rows] of Object.entries(part)) {
        const have = new Set((next[k] ?? []).map((r) => `${r[6]}:${r[3]}:${r[4]}`));
        const add = rows.filter((r) => !have.has(`${r[6]}:${r[3]}:${r[4]}`));
        if (add.length) next[k] = [...(next[k] ?? []), ...add].sort((a, b) => a[0] - b[0]);
      }
      return next;
    });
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
        const curves = [...launchesRef.current.map((l) => l.curve), ...fresh.map((f) => f.curve)];
        const part = await scanSwapLogs(publicClient, curves, BigInt(from), BigInt(to), 6);
        mergeSwaps(part);
        const touched = new Set(Object.keys(part));
        const stale = launchesRef.current.filter((l) => touched.has(l.curve.toLowerCase()));
        const full = !LITE && (forceFull || Date.now() - lastFull.current > FULL_STATE_MS);
        const targets = full ? launchesRef.current.filter((l) => l.status !== 3 || touched.has(l.curve.toLowerCase())) : stale;
        if (full) lastFull.current = Date.now();
        const updated = await readLaunchStates(publicClient, [...targets, ...fresh]);
        upsert(updated);
        lastBlock.current = to;
      }
      setHead(to);
      setHeadTime(Number(blk.timestamp));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message.split("\n")[0]! : "Could not reach the GIWA RPC.");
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
        if (snap.chainId !== CHAIN_ID) throw new Error("Snapshot is for a different chain");
        if (stop) return;
        setLaunches(snap.launches);
        setSwaps(snap.swaps);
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
    () => launches.map((l) => derive(l, swaps[l.curve.toLowerCase()], head, headTime)),
    [launches, swaps, head, headTime],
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
    ready, error, syncing, head, headTime, markets, byToken, swaps,
    refreshNow: () => sync(true), refreshOne, addLocalLaunch,
  }), [ready, error, syncing, head, headTime, markets, byToken, swaps, sync, refreshOne, addLocalLaunch]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useData() {
  const v = useContext(Ctx);
  if (!v) throw new Error("DataProvider missing");
  return v;
}
