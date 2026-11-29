import {
  ammoraLaunchFactoryV4Abi,
  ammoraLaunchPoolV4Abi,
} from "@ammora-protocol/sdk";
import {
  erc20Abi,
  getAbiItem,
  type Address,
  type PublicClient,
} from "viem";
import { FACTORY, LOG_SPAN, MULTICALL3 } from "./constants";
import { parseMetadataURI, type TokenMeta } from "./metadata";

export const launchCreatedEvent = getAbiItem({ abi: ammoraLaunchFactoryV4Abi, name: "LaunchCreated" });
export const swapEvent = getAbiItem({ abi: ammoraLaunchPoolV4Abi, name: "Swap" });
export const migratedEvent = getAbiItem({ abi: ammoraLaunchPoolV4Abi, name: "MigratedV4" });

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
  // live state (as of `stateBlock`)
  status: number;
  sqrtPrice: string;
  baseReserve: string;
  quoteReserve: string;
  migrationQuoteThreshold: string;
  canonicalPool: Address;
  feeBps: number;
};

/** Compact swap row: [block, side (0 buy, 1 sell), trader, quoteAmount, baseAmount, nextSqrtPrice, txHash] */
export type SwapRow = [number, 0 | 1, Address, string, string, string, `0x${string}`];

export type Snapshot = {
  version: 1;
  chainId: number;
  lastBlock: number;
  lastBlockTime: number;
  generatedAt: string;
  launches: Launch[];
  swaps: Record<string, SwapRow[]>; // keyed by lowercase curve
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

export async function scanSwapLogs(client: PublicClient, curves: Address[], from: bigint, to: bigint, concurrency = 6, onProgress?: (done: number, total: number) => void) {
  const out: Record<string, SwapRow[]> = {};
  if (curves.length === 0 || from > to) return out;
  const rs = ranges(from, to);
  let done = 0;
  // Address lists are chunked so one request never carries an oversized filter.
  const groups: Address[][] = [];
  for (let i = 0; i < curves.length; i += 400) groups.push(curves.slice(i, i + 400));
  const jobs = rs.flatMap((r) => groups.map((g) => [r, g] as const));
  await mapLimit(jobs, concurrency, async ([[a, b], g]) => {
    const logs = await withRetry(() => client.getLogs({ address: g, event: swapEvent, fromBlock: a, toBlock: b }));
    for (const l of logs) {
      const k = l.address.toLowerCase();
      const baseForQuote = l.args.baseForQuote!;
      const amountIn = l.args.amountIn!;
      const amountOut = l.args.amountOut!;
      // Buy: quote in, base out. Sell: base in, quote out.
      const quote = baseForQuote ? amountOut : amountIn;
      const base = baseForQuote ? amountIn : amountOut;
      (out[k] ??= []).push([
        Number(l.blockNumber),
        baseForQuote ? 1 : 0,
        l.args.trader!,
        quote.toString(),
        base.toString(),
        l.args.nextSqrtPrice!.toString(),
        l.transactionHash!,
      ]);
    }
    onProgress?.(++done, jobs.length);
  });
  for (const k of Object.keys(out)) out[k]!.sort((x, y) => x[0] - y[0]);
  return out;
}

type Raw = Awaited<ReturnType<typeof scanLaunchLogs>>[number];

/** Read token + curve state for many launches with Multicall3. */
export async function readLaunchStates(client: PublicClient, raws: Array<Raw | Launch>, blockNumber?: bigint, concurrency = 3): Promise<Launch[]> {
  const batches: Array<Array<Raw | Launch>> = [];
  for (let i = 0; i < raws.length; i += 40) batches.push(raws.slice(i, i + 40));
  const res = await mapLimit(batches, concurrency, async (batch) => {
    const calls = batch.flatMap((r) => [
      { address: r.token, abi: erc20Abi, functionName: "name" },
      { address: r.token, abi: erc20Abi, functionName: "symbol" },
      { address: r.token, abi: erc20Abi, functionName: "decimals" },
      { address: r.token, abi: erc20Abi, functionName: "totalSupply" },
      { address: r.curve, abi: ammoraLaunchPoolV4Abi, functionName: "status" },
      { address: r.curve, abi: ammoraLaunchPoolV4Abi, functionName: "sqrtPrice" },
      { address: r.curve, abi: ammoraLaunchPoolV4Abi, functionName: "baseReserve" },
      { address: r.curve, abi: ammoraLaunchPoolV4Abi, functionName: "quoteReserve" },
      { address: r.curve, abi: ammoraLaunchPoolV4Abi, functionName: "migrationQuoteThreshold" },
      { address: r.curve, abi: ammoraLaunchPoolV4Abi, functionName: "canonicalPool" },
      { address: r.curve, abi: ammoraLaunchPoolV4Abi, functionName: "currentFeeBps" },
    ] as const);
    const results = await withRetry(() => client.multicall({
      contracts: calls as never,
      multicallAddress: MULTICALL3,
      allowFailure: true,
      ...(blockNumber ? { blockNumber } : {}),
    }));
    return batch.map((r, i) => {
      const v = (j: number) => {
        const x = results[i * 11 + j] as { status: string; result?: unknown };
        return x.status === "success" ? x.result : undefined;
      };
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
        name: String(v(0) ?? prev?.name ?? meta.name ?? "Unnamed"),
        symbol: String(v(1) ?? prev?.symbol ?? meta.symbol ?? "?"),
        decimals: Number(v(2) ?? prev?.decimals ?? 9),
        totalSupply: String(v(3) ?? prev?.totalSupply ?? "0"),
        status: Number(v(4) ?? prev?.status ?? 0),
        sqrtPrice: String(v(5) ?? prev?.sqrtPrice ?? "0"),
        baseReserve: String(v(6) ?? prev?.baseReserve ?? "0"),
        quoteReserve: String(v(7) ?? prev?.quoteReserve ?? "0"),
        migrationQuoteThreshold: String(v(8) ?? prev?.migrationQuoteThreshold ?? "0"),
        canonicalPool: (v(9) as Address | undefined) ?? prev?.canonicalPool ?? "0x0000000000000000000000000000000000000000",
        feeBps: Number(v(10) ?? prev?.feeBps ?? 0),
      } satisfies Launch;
    });
  });
  return res.flat();
}
