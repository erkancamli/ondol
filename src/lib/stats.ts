import { formatEther } from "viem";
import type { Market } from "./data";
import { FIRST_BUY_EXECUTOR, type SwapRow } from "./indexer";

export type WalletStats = {
  addr: string; // lowercase
  volume: number; // ETH traded
  bought: number;
  sold: number;
  trades: number;
  tokensTraded: number;
  created: number;
  graduated: number;
  creatorVolume: number; // ETH traded on tokens this wallet created
  firstBlock: number;
  lastBlock: number;
};

const blank = (addr: string): WalletStats => ({ addr, volume: 0, bought: 0, sold: 0, trades: 0, tokensTraded: 0, created: 0, graduated: 0, creatorVolume: 0, firstBlock: Infinity, lastBlock: 0 });

/** Aggregates every wallet that traded or created on Ondol's markets. `sinceBlock` limits trades to a window. */
export function walletStats(markets: Market[], swaps: Record<string, SwapRow[]>, sinceBlock = 0): Map<string, WalletStats> {
  const by = new Map<string, WalletStats>();
  const get = (a: string) => {
    let s = by.get(a);
    if (!s) { s = blank(a); by.set(a, s); }
    return s;
  };
  for (const m of markets) {
    const creator = get(m.creator.toLowerCase());
    if (m.block >= sinceBlock) {
      creator.created++;
      if (m.status >= 2) creator.graduated++;
    }
    const seen = new Set<string>();
    for (const r of swaps[m.key] ?? []) {
      if (r[0] < sinceBlock) continue;
      const v = Number(formatEther(BigInt(r[3])));
      if (r[2].toLowerCase() === FIRST_BUY_EXECUTOR) continue;
      const s = get(r[2].toLowerCase());
      s.volume += v;
      if (r[1] === 0) s.bought += v; else s.sold += v;
      s.trades++;
      s.firstBlock = Math.min(s.firstBlock, r[0]);
      s.lastBlock = Math.max(s.lastBlock, r[0]);
      if (!seen.has(s.addr)) { seen.add(s.addr); s.tokensTraded++; }
      creator.creatorVolume += v;
    }
  }
  return by;
}
