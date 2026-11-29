import { erc20Abi, zeroAddress, type Address, type PublicClient } from "viem";
import { curveAbi, launchCreatedEvent, poolAbi, poolSwapCompoundingEvent, poolSwapConcentratedEvent, swapEvent, transferEvent } from "./abi";
import { FACTORY, LOG_SPAN, MULTICALL3, WETH } from "./constants";

/** Ammora's FirstBuyExecutor on GIWA Sepolia (giwaSepoliaAtomicLaunchTargets.firstBuyExecutor). */
export const FIRST_BUY_EXECUTOR = "0x1a19a3b0e69b33db3a2f9b2487866b4be04dd451";
import { parseMetadataURI, type TokenMeta } from "./metadata";

/** Curve status as stored by the V4 pool. */
export const STATUS = { Active: 1, ReadyToMigrate: 2, Migrated: 3 } as const;

export type Launch = {
  token: Address;
  curve: Address;
  creator: Address;
  configId: string;
  block: number;
  tx: `0x${string}`;
  meta: TokenMeta;
  name: string;
  symbol: string;
  decimals: number;
  totalSupply: string;
  status: number;
  sqrtPrice: string;
  baseReserve: string;
  quoteReserve: string;
  migrationQuoteThreshold: string;
  canonicalPool: Address;
  poolSqrtPrice: string; // "0" until graduated
  feeBps: number;
};

/** Compact trade row:
 *  [block, side (0 buy, 1 sell), trader, quoteAmount, baseAmount, sqrtPriceAfter, txHash, venue (0 curve, 1 pool), logIndex] */
export type SwapRow = [number, 0 | 1, Address, string, string, string, `0x${string}`, 0 | 1, number];

/** token (lowercase) -> holder (lowercase) -> raw balance as a decimal string */
export type Holders = Record<string, Record<string, string>>;

export type Snapshot = {
  version: 2;
  chainId: number;
  lastBlock: number;
  lastBlockTime: number;
  generatedAt: string;
  launches: Launch[];
  swaps: Record<string, SwapRow[]>; // keyed by lowercase curve; pool trades are filed under their curve
  holders: Holders;
};

export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  });
  await Promise.all(workers);
  return out;
}

async function withRetry<T>(fn: () => Promise<T>, tries = 4): Promise<T> {
  let err: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      err = e;
      await new Promise((r) => setTimeout(r, 400 * (i + 1)));
    }
  }
  throw err;
}

export function ranges(from: bigint, to: bigint, span = LOG_SPAN): Array<[bigint, bigint]> {
  const out: Array<[bigint, bigint]> = [];
  for (let a = from; a <= to; a += span) out.push([a, a + span - 1n > to ? to : a + span - 1n]);
  return out;
}

export async function scanLaunchLogs(client: PublicClient, from: bigint, to: bigint, concurrency = 6, onProgress?: (done: number, total: number) => void) {
  const rs = ranges(from, to);
  let done = 0;
  const chunks = await mapLimit(rs, concurrency, async ([a, b]) => {
    const logs = await withRetry(() => client.getLogs({ address: FACTORY, event: launchCreatedEvent, fromBlock: a, toBlock: b }));
    onProgress?.(++done, rs.length);
    return logs;
  });
  return chunks.flat().map((l) => ({
    token: l.args.token!,
    curve: l.args.curve!,
    creator: l.args.creator!,
    configId: l.args.configId!.toString(),
    metadataURI: l.args.metadataURI ?? "",
    block: Number(l.blockNumber),
    tx: l.transactionHash!,
  }));
}

export type MarketRef = { curve: Address; token: Address; pool: Address };
export type MarketLogs = { swaps: Record<string, SwapRow[]>; transfers: Array<[string, string, string, string, number, number]> }; // token, from, to, value, block, logIndex

/** One pass over curve swaps, graduated pool swaps and token transfers for the given markets. */
export async function scanMarketLogs(client: PublicClient, markets: MarketRef[], from: bigint, to: bigint, concurrency = 6, onProgress?: (done: number, total: number) => void, wide = false, only?: "swaps" | "transfers"): Promise<MarketLogs> {
  const out: MarketLogs = { swaps: {}, transfers: [] };
  markets = [...new Map(markets.map((m) => [m.curve.toLowerCase(), m])).values()];
  if (markets.length === 0 || from > to) return out;
  const byCurve = new Map(markets.map((m) => [m.curve.toLowerCase(), m]));
  const byPool = new Map(markets.filter((m) => m.pool !== zeroAddress).map((m) => [m.pool.toLowerCase(), m]));
  const tokens = new Set(markets.map((m) => m.token.toLowerCase()));
  const addresses = only === "transfers" ? markets.map((m) => m.token)
    : only === "swaps" ? [...markets.map((m) => m.curve), ...[...byPool.values()].map((m) => m.pool)]
    : [...markets.map((m) => m.curve), ...markets.map((m) => m.token), ...[...byPool.values()].map((m) => m.pool)];
  const events = only === "transfers" ? [transferEvent] : only === "swaps" ? [swapEvent, poolSwapConcentratedEvent, poolSwapCompoundingEvent] : [swapEvent, poolSwapConcentratedEvent, poolSwapCompoundingEvent, transferEvent];
  // wide: one request without an address filter, matched here. Its cost does not grow with the
  // number of tokens, which suits short live windows; long backfills keep address groups.
  const groups: Array<Address[] | undefined> = [];
  if (wide && only === "swaps") groups.push(undefined);
  else for (let i = 0; i < addresses.length; i += 400) groups.push(addresses.slice(i, i + 400));
  const rs = ranges(from, to);
  const jobs = rs.flatMap((r) => groups.map((g) => [r, g] as const));
  let done = 0;
  const weth = WETH.toLowerCase();
  const seen = new Set<string>();
  // Curve buys routed through the first buy executor name the executor as trader; the token
  // transfer out of the curve in the same transaction names the real buyer.
  const curveOut = new Map<string, string>(); // tx:curve -> recipient
  const viaExecutor: Array<[string, SwapRow]> = [];
  await mapLimit(jobs, concurrency, async ([[a, b], g]) => {
    const logs = await withRetry(() => client.getLogs({
      ...(g ? { address: g } : {}),
      events,
      fromBlock: a,
      toBlock: b,
      strict: true,
    }));
    for (const l of logs) {
      const id = `${l.transactionHash}:${l.logIndex}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const addr = l.address.toLowerCase();
      const block = Number(l.blockNumber);
      const li = l.logIndex ?? 0;
      if (l.eventName === "Transfer") {
        if (!tokens.has(addr)) continue;
        const a2 = l.args as { from: Address; to: Address; value: bigint };
        out.transfers.push([addr, a2.from.toLowerCase(), a2.to.toLowerCase(), a2.value.toString(), block, li]);
        if (byCurve.has(a2.from.toLowerCase())) curveOut.set(`${l.transactionHash}:${a2.from.toLowerCase()}`, a2.to);
      } else if (l.eventName === "Swap" && byCurve.has(addr) && "baseForQuote" in l.args) {
        const x = l.args as { trader: Address; baseForQuote: boolean; amountIn: bigint; amountOut: bigint; nextSqrtPrice: bigint };
        const quote = x.baseForQuote ? x.amountOut : x.amountIn;
        const base = x.baseForQuote ? x.amountIn : x.amountOut;
        const row: SwapRow = [block, x.baseForQuote ? 1 : 0, x.trader, quote.toString(), base.toString(), x.nextSqrtPrice.toString(), l.transactionHash!, 0, li];
        if (x.trader.toLowerCase() === FIRST_BUY_EXECUTOR) viaExecutor.push([addr, row]);
        (out.swaps[addr] ??= []).push(row);
      } else if (l.eventName === "Swap" && byPool.has(addr) && "tokenIn" in l.args) {
        const m = byPool.get(addr)!;
        const x = l.args as { sender: Address; recipient: Address; tokenIn: Address; amountIn: bigint; amountOut: bigint; sqrtPrice: bigint };
        const buy = x.tokenIn.toLowerCase() === weth;
        const quote = buy ? x.amountIn : x.amountOut;
        const base = buy ? x.amountOut : x.amountIn;
        const trader = buy ? x.recipient : x.sender;
        (out.swaps[m.curve.toLowerCase()] ??= []).push([block, buy ? 0 : 1, trader, quote.toString(), base.toString(), x.sqrtPrice.toString(), l.transactionHash!, 1, li]);
      }
    }
    onProgress?.(++done, jobs.length);
  });
  for (const [curve, row] of viaExecutor) {
    const to = curveOut.get(`${row[6]}:${curve}`);
    if (to) row[2] = to as Address;
  }
  for (const k of Object.keys(out.swaps)) out.swaps[k]!.sort((x, y) => x[0] - y[0] || x[8] - y[8]);
  out.transfers.sort((x, y) => x[4] - y[4] || x[5] - y[5]);
  return out;
}

/** Merge new swap rows (dedup by tx and log index). */
export function mergeSwapRows(into: Record<string, SwapRow[]>, part: Record<string, SwapRow[]>) {
  const next = { ...into };
  for (const [k, rows] of Object.entries(part)) {
    const have = new Set((next[k] ?? []).map((r) => `${r[6]}:${r[8]}`));
    const add = rows.filter((r) => !have.has(`${r[6]}:${r[8]}`));
    if (add.length) next[k] = [...(next[k] ?? []), ...add].sort((a, b) => a[0] - b[0] || a[8] - b[8]);
  }
  return next;
}

/** Apply transfers to holder balances (zero balances are dropped). */
export function applyTransfers(into: Holders, transfers: MarketLogs["transfers"]): Holders {
  if (!transfers.length) return into;
  const next: Holders = { ...into };
  const touched = new Set<string>();
  for (const [token, from, to, value] of transfers) {
    if (!touched.has(token)) { next[token] = { ...(next[token] ?? {}) }; touched.add(token); }
    const t = next[token]!;
    const v = BigInt(value);
    if (from !== zeroAddress) {
      const nb = BigInt(t[from] ?? "0") - v;
      if (nb > 0n) t[from] = nb.toString(); else delete t[from];
    }
    if (to !== zeroAddress) t[to] = (BigInt(t[to] ?? "0") + v).toString();
  }
  return next;
}

type Raw = Awaited<ReturnType<typeof scanLaunchLogs>>[number];

/** Read token, curve and pool state for many launches with Multicall3. */
export async function readLaunchStates(client: PublicClient, raws: Array<Raw | Launch>, blockNumber?: bigint, concurrency = 3): Promise<Launch[]> {
  const batches: Array<Array<Raw | Launch>> = [];
  for (let i = 0; i < raws.length; i += 40) batches.push(raws.slice(i, i + 40));
  const N = 11;
  const res = await mapLimit(batches, concurrency, async (batch) => {
    const calls = batch.flatMap((r) => [
      { address: r.token, abi: erc20Abi, functionName: "name" },
      { address: r.token, abi: erc20Abi, functionName: "symbol" },
      { address: r.token, abi: erc20Abi, functionName: "decimals" },
      { address: r.token, abi: erc20Abi, functionName: "totalSupply" },
      { address: r.curve, abi: curveAbi, functionName: "status" },
      { address: r.curve, abi: curveAbi, functionName: "sqrtPrice" },
      { address: r.curve, abi: curveAbi, functionName: "baseReserve" },
      { address: r.curve, abi: curveAbi, functionName: "quoteReserve" },
      { address: r.curve, abi: curveAbi, functionName: "migrationQuoteThreshold" },
      { address: r.curve, abi: curveAbi, functionName: "canonicalPool" },
      { address: r.curve, abi: curveAbi, functionName: "currentFeeBps" },
    ] as const);
    const results = await withRetry(() => client.multicall({
      contracts: calls as never,
      multicallAddress: MULTICALL3,
      allowFailure: true,
      ...(blockNumber ? { blockNumber } : {}),
    }));
    const v = (i: number, j: number) => {
      const x = results[i * N + j] as { status: string; result?: unknown };
      return x.status === "success" ? x.result : undefined;
    };
    // Second round: the graduated pool's own price.
    const pools = batch.map((_, i) => (v(i, 9) as Address | undefined) ?? zeroAddress);
    const poolIdx = pools.map((p, i) => (p !== zeroAddress ? i : -1)).filter((i) => i >= 0);
    const poolPrices = new Map<number, string>();
    if (poolIdx.length) {
      const pr: unknown = await withRetry(() => client.multicall({
        contracts: poolIdx.map((i) => ({ address: pools[i]!, abi: poolAbi, functionName: "sqrtPrice" })) as never,
        multicallAddress: MULTICALL3,
        allowFailure: true,
        ...(blockNumber ? { blockNumber } : {}),
      }));
      (pr as Array<{ status: string; result?: unknown }>).forEach((x, k) => { if ((x as { status: string }).status === "success") poolPrices.set(poolIdx[k]!, String((x as { result: bigint }).result)); });
    }
    return batch.map((r, i) => {
      const prev = "meta" in r ? r : undefined;
      const meta = prev ? prev.meta : parseMetadataURI((r as Raw).metadataURI);
      return {
        token: r.token,
        curve: r.curve,
        creator: r.creator,
        configId: r.configId,
        block: r.block,
        tx: r.tx,
        meta,
        name: String(v(i, 0) ?? prev?.name ?? meta.name ?? "Unnamed"),
        symbol: String(v(i, 1) ?? prev?.symbol ?? meta.symbol ?? "?"),
        decimals: Number(v(i, 2) ?? prev?.decimals ?? 9),
        totalSupply: String(v(i, 3) ?? prev?.totalSupply ?? "0"),
        status: Number(v(i, 4) ?? prev?.status ?? 0),
        sqrtPrice: String(v(i, 5) ?? prev?.sqrtPrice ?? "0"),
        baseReserve: String(v(i, 6) ?? prev?.baseReserve ?? "0"),
        quoteReserve: String(v(i, 7) ?? prev?.quoteReserve ?? "0"),
        migrationQuoteThreshold: String(v(i, 8) ?? prev?.migrationQuoteThreshold ?? "0"),
        canonicalPool: pools[i]! !== zeroAddress ? pools[i]! : prev?.canonicalPool ?? zeroAddress,
        poolSqrtPrice: poolPrices.get(i) ?? prev?.poolSqrtPrice ?? "0",
        feeBps: Number(v(i, 10) ?? prev?.feeBps ?? 0),
      } satisfies Launch;
    });
  });
  return res.flat();
}
