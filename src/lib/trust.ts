/*
 * Plain checks a buyer can act on, computed only from on-chain data Ondol already has.
 * They describe behaviour (who holds, who sold, how the launch went); they never call a token safe.
 */
import type { Market } from "./data";
import type { Holders, SwapRow } from "./indexer";
import { LOCALE, t } from "./i18n";

export type Level = "good" | "warn" | "bad" | "info";
export type Check = { id: string; level: Level; title: string; detail: string };

const pct = (part: bigint, whole: bigint) => (whole > 0n ? Number((part * 1_000_000n) / whole) / 10_000 : 0);
const fmt = (p: number) => (p < 0.01 && p > 0 ? `<${(0.01).toLocaleString(LOCALE)}` : p.toLocaleString(LOCALE, { maximumFractionDigits: p < 10 ? 1 : 0 }));

export function trustChecks(m: Market, rows: SwapRow[], holders: Holders, markets: Market[]): Check[] {
  const out: Check[] = [];
  const supply = BigInt(m.totalSupply) || 1n;
  const creator = m.creator.toLowerCase();
  const bal = holders[m.token.toLowerCase()] ?? {};
  const skip = new Set([m.curve.toLowerCase(), m.canonicalPool.toLowerCase()]);

  // 1. What the creator holds and whether they sold.
  let cBought = 0n, cSold = 0n;
  for (const r of rows) if (r[2].toLowerCase() === creator) { if (r[1] === 0) cBought += BigInt(r[4]); else cSold += BigInt(r[4]); }
  const cHold = BigInt(bal[creator] ?? "0");
  const cHoldPct = pct(cHold, supply);
  if (cSold > 0n && cBought > 0n && cSold * 2n >= cBought) {
    out.push({ id: "creator-sold", level: "bad", title: t("The creator sold"), detail: t("The creator sold {0}% of what they bought and now holds {1}% of the supply.", fmt(pct(cSold, cBought)), fmt(cHoldPct)) });
  } else if (cSold > 0n) {
    out.push({ id: "creator-sold", level: "warn", title: t("The creator sold some"), detail: t("The creator sold {0}% of what they bought and still holds {1}% of the supply.", fmt(pct(cSold, cBought || 1n)), fmt(cHoldPct)) });
  } else if (cHoldPct >= 20) {
    out.push({ id: "creator-holds", level: "warn", title: t("The creator holds a large share"), detail: t("The creator holds {0}% of the supply. If they sell, the price falls a lot.", fmt(cHoldPct)) });
  } else {
    out.push({ id: "creator-holds", level: "good", title: t("The creator has not sold"), detail: cHold > 0n ? t("The creator holds {0}% of the supply and has not sold any.", fmt(cHoldPct)) : t("The creator holds none of the supply.") });
  }

  // 2. Concentration outside the curve and pool.
  const wallets = Object.entries(bal).filter(([a]) => !skip.has(a)).map(([, v]) => BigInt(v)).sort((a, b) => (b > a ? 1 : b < a ? -1 : 0));
  const top10 = wallets.slice(0, 10).reduce((s, v) => s + v, 0n);
  const top10Pct = pct(top10, supply);
  const top1Pct = pct(wallets[0] ?? 0n, supply);
  if (wallets.length === 0) out.push({ id: "top10", level: "info", title: t("No holders yet"), detail: t("Every token is still in the curve.") });
  else out.push({
    id: "top10",
    level: top1Pct >= 15 || top10Pct >= 50 ? "bad" : top10Pct >= 30 ? "warn" : "good",
    title: t("Top 10 wallets hold {0}%", fmt(top10Pct)),
    detail: t("{0} wallets hold this token. The largest holds {1}% of the supply.", wallets.length, fmt(top1Pct)),
  });

  // 3. The first minute after launch: who bought before anyone could look.
  const early = rows.filter((r) => r[1] === 0 && r[0] <= m.block + 60);
  if (early.length) {
    // Net tokens taken in the first minute (buys minus sells), so quick flips do not count twice.
    const earlySold = rows.filter((r) => r[1] === 1 && r[0] <= m.block + 60).reduce((s, r) => s + BigInt(r[4]), 0n);
    const bought = early.reduce((s, r) => s + BigInt(r[4]), 0n);
    const earlyBase = bought > earlySold ? bought - earlySold : 0n;
    const earlyWallets = new Set(early.map((r) => r[2].toLowerCase()));
    const byWallet = new Map<string, bigint>();
    for (const r of early) byWallet.set(r[2].toLowerCase(), (byWallet.get(r[2].toLowerCase()) ?? 0n) + BigInt(r[4]));
    const biggest = [...byWallet.values()].reduce((a, b) => (b > a ? b : a), 0n);
    const earlyPct = pct(earlyBase, supply);
    out.push({
      id: "early",
      level: earlyPct >= 25 ? "bad" : earlyPct >= 10 ? "warn" : "good",
      title: t("{0}% bought in the first minute", fmt(earlyPct)),
      detail: earlyWallets.size === 1 && byWallet.has(creator)
        ? t("Only the creator bought in the first minute.")
        : t("{0} wallets bought in the first minute; the largest took {1}% of the supply.", earlyWallets.size, fmt(pct(biggest, supply))),
    });
  } else out.push({ id: "early", level: "good", title: t("No rush at launch"), detail: t("Nobody bought in the first minute after launch.") });

  // 4. The creator's track record on Ondol.
  const mine = markets.filter((x) => x.creator.toLowerCase() === creator && x.key !== m.key);
  const grad = mine.filter((x) => x.status >= 2).length;
  const dead = mine.filter((x) => x.trades <= 1 && x.createdAt < Date.now() / 1000 - 86_400).length;
  if (mine.length === 0) out.push({ id: "history", level: "info", title: t("First token from this creator"), detail: t("This wallet has not launched another token here.") });
  else out.push({
    id: "history",
    level: mine.length >= 5 && grad === 0 ? "warn" : "info",
    title: t("The creator launched {0} other tokens", mine.length),
    detail: t("{0} of them graduated; {1} never traded after the first day.", grad, dead),
  });

  // 5. Liquidity and links.
  if (m.status === 3) out.push({ id: "liquidity", level: "good", title: t("Starting liquidity is locked"), detail: t("The pool's starting liquidity was locked at graduation and cannot be pulled.") });
  else out.push({ id: "liquidity", level: "info", title: t("Sells always go back to the curve"), detail: t("Until graduation the curve itself buys back, so there is always a price to sell at.") });
  const links = [m.meta.website, m.meta.x, m.meta.telegram].filter(Boolean).length;
  out.push(links ? { id: "links", level: "info", title: t("{0} links added", links), detail: t("Links are set by the creator. Check that they point to the real project.") }
    : { id: "links", level: "warn", title: t("No links"), detail: t("The creator added no website or social links.") });
  return out;
}

export function trustSummary(checks: Check[]) {
  const bad = checks.filter((c) => c.level === "bad").length;
  const warn = checks.filter((c) => c.level === "warn").length;
  return { bad, warn, level: (bad ? "bad" : warn >= 2 ? "warn" : "good") as Level };
}

