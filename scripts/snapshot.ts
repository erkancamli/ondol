/**
 * Builds public/data/snapshot.json: every launch from the Ammora V4 auto-route factory on
 * GIWA Sepolia, its token/curve state and every curve Swap. The site loads this file first
 * and then catches up from `lastBlock` to the chain head in the browser, so the snapshot
 * only needs to be refreshed now and then (a GitHub Action does it hourly).
 *
 *   npx tsx scripts/snapshot.ts           # incremental if a snapshot exists
 *   npx tsx scripts/snapshot.ts --full    # rebuild from the factory start block
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, http } from "viem";
import { FACTORY_START_BLOCK, RPC_URL, CHAIN_ID } from "../src/lib/constants";
import { readLaunchStates, scanLaunchLogs, scanSwapLogs, type Snapshot } from "../src/lib/indexer";

const FILE = new URL("../public/data/snapshot.json", import.meta.url);
const full = process.argv.includes("--full");
const client = createPublicClient({ transport: http(RPC_URL, { retryCount: 2, timeout: 30_000 }) });

const chainId = await client.getChainId();
if (chainId !== CHAIN_ID) throw new Error(`RPC is chain ${chainId}, expected ${CHAIN_ID}`);

const prev: Snapshot | null = !full && existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : null;
// Stay a few blocks behind the head so a reorg cannot leave a phantom row behind.
const head = (await client.getBlockNumber()) - 12n;
const from = prev ? BigInt(prev.lastBlock) + 1n : FACTORY_START_BLOCK;
console.log(`scan ${from} → ${head} (${head - from + 1n} blocks)`);

const progress = (label: string) => (d: number, t: number) => {
  if (d % 50 === 0 || d === t) process.stdout.write(`\r${label} ${d}/${t}   `);
};

const raws = await scanLaunchLogs(client, from, head, 8, progress("launches"));
console.log(`\nnew launches: ${raws.length}`);

const known = new Map((prev?.launches ?? []).map((l) => [l.curve.toLowerCase(), l]));
const all = [...known.values(), ...raws.filter((r) => !known.has(r.curve.toLowerCase()))];

// New curves need their whole history; known curves only the new window.
const swaps: Snapshot["swaps"] = structuredClone(prev?.swaps ?? {});
const oldCurves = [...known.values()].map((l) => l.curve);
const fresh = raws.filter((r) => !known.has(r.curve.toLowerCase()));
const merge = (part: Snapshot["swaps"]) => {
  for (const [k, rows] of Object.entries(part)) {
    const seen = new Set((swaps[k] ?? []).map((r) => `${r[6]}:${r[0]}:${r[3]}:${r[4]}`));
    swaps[k] = [...(swaps[k] ?? []), ...rows.filter((r) => !seen.has(`${r[6]}:${r[0]}:${r[3]}:${r[4]}`))].sort((a, b) => a[0] - b[0]);
  }
};
merge(await scanSwapLogs(client, oldCurves, from, head, 8, progress("swaps(old)")));
if (fresh.length) {
  const start = BigInt(Math.min(...fresh.map((f) => f.block)));
  merge(await scanSwapLogs(client, fresh.map((f) => f.curve), start, head, 8, progress("swaps(new)")));
}
console.log(`\nswap rows: ${Object.values(swaps).reduce((s, r) => s + r.length, 0)}`);

const launches = await readLaunchStates(client, all, head);
launches.sort((a, b) => b.block - a.block);
const blk = await client.getBlock({ blockNumber: head });

const snap: Snapshot = {
  version: 1,
  chainId,
  lastBlock: Number(head),
  lastBlockTime: Number(blk.timestamp),
  generatedAt: new Date().toISOString(),
  launches,
  swaps,
};
writeFileSync(FILE, JSON.stringify(snap));
console.log(`wrote ${launches.length} launches, ${(JSON.stringify(snap).length / 1024).toFixed(0)} KiB`);
