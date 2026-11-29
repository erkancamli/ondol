/**
 * Builds public/data/snapshot.json: every launch from the Ammora V4 auto-route factory on
 * GIWA Sepolia, its token/curve/pool state, every curve and graduated-pool trade and every
 * token holder balance. The site loads this file first and then catches up from `lastBlock`
 * in the browser; a GitHub Action refreshes it hourly.
 *
 *   npx tsx scripts/snapshot.ts           # incremental if a v2 snapshot exists
 *   npx tsx scripts/snapshot.ts --full    # rebuild from the factory start block
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, http, zeroAddress } from "viem";
import { FACTORY_START_BLOCK, RPC_URL, CHAIN_ID } from "../src/lib/constants";
import { applyTransfers, mergeSwapRows, readLaunchStates, scanLaunchLogs, scanMarketLogs, type MarketRef, type Snapshot } from "../src/lib/indexer";

const FILE = new URL("../public/data/snapshot.json", import.meta.url);
const client = createPublicClient({ transport: http(RPC_URL, { retryCount: 2, timeout: 30_000 }) });

const chainId = await client.getChainId();
if (chainId !== CHAIN_ID) throw new Error(`RPC is chain ${chainId}, expected ${CHAIN_ID}`);

const loaded = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : null;
const prev: Snapshot | null = !process.argv.includes("--full") && loaded?.version === 2 ? loaded : null;
// Stay a few blocks behind the head so a reorg cannot leave a phantom row behind.
const head = (await client.getBlockNumber()) - 12n;
const from = prev ? BigInt(prev.lastBlock) + 1n : FACTORY_START_BLOCK;
console.log(`scan ${from} -> ${head} (${head - from + 1n} blocks)`);

const progress = (label: string) => (d: number, t: number) => {
  if (d % 50 === 0 || d === t) process.stdout.write(`\r${label} ${d}/${t}   `);
};

const raws = await scanLaunchLogs(client, from, head, 8, progress("launches"));
console.log(`\nnew launches: ${raws.length}`);

const known = new Map((prev?.launches ?? []).map((l) => [l.curve.toLowerCase(), l]));
const fresh = raws.filter((r) => !known.has(r.curve.toLowerCase()));
// Read state first so pools that appeared since the last run are known.
const launches = await readLaunchStates(client, [...known.values(), ...fresh], head);
const prevPool = new Map([...known.values()].map((l) => [l.curve.toLowerCase(), l.canonicalPool]));

let swaps = prev?.swaps ?? {};
let holders = prev?.holders ?? {};
const ref = (l: (typeof launches)[number]): MarketRef => ({ curve: l.curve, token: l.token, pool: l.canonicalPool });

// 1. Known markets with a known pool: only the new window.
const steady = launches.filter((l) => known.has(l.curve.toLowerCase()) && prevPool.get(l.curve.toLowerCase()) === l.canonicalPool);
const a = await scanMarketLogs(client, steady.map(ref), from, head, 8, progress("markets"));
swaps = mergeSwapRows(swaps, a.swaps);
holders = applyTransfers(holders, a.transfers);

// 2. New launches: their whole history. Known launches that just graduated: their pool from the
//    last curve trade on (graduation always follows it), curve and token rows deduplicate.
const catchUp = launches.filter((l) => !steady.includes(l));
if (catchUp.length) {
  const start = BigInt(Math.min(...catchUp.map((l) => {
    const rows = swaps[l.curve.toLowerCase()];
    return known.has(l.curve.toLowerCase()) ? Math.min(rows?.at(-1)?.[0] ?? l.block, Number(from)) : l.block;
  })));
  const b = await scanMarketLogs(client, catchUp.map(ref), start, head, 8, progress("catch-up"));
  swaps = mergeSwapRows(swaps, b.swaps);
  // Transfers of new tokens: whole history. Known tokens: only the new window (older ones are already applied).
  const newTokens = new Set(fresh.map((f) => f.token.toLowerCase()));
  holders = applyTransfers(holders, b.transfers.filter((t) => newTokens.has(t[0]) || t[4] >= Number(from)));
}
console.log(`\ntrades: ${Object.values(swaps).reduce((s, r) => s + r.length, 0)}, holders: ${Object.values(holders).reduce((s, h) => s + Object.keys(h).length, 0)}`);

launches.sort((x, y) => y.block - x.block);
const blk = await client.getBlock({ blockNumber: head });
const snap: Snapshot = {
  version: 2,
  chainId,
  lastBlock: Number(head),
  lastBlockTime: Number(blk.timestamp),
  generatedAt: new Date().toISOString(),
  launches,
  swaps,
  holders,
};
writeFileSync(FILE, JSON.stringify(snap));
console.log(`wrote ${launches.length} launches, ${(JSON.stringify(snap).length / 1024).toFixed(0)} KiB (${launches.filter((l) => l.canonicalPool !== zeroAddress).length} graduated pools)`);
