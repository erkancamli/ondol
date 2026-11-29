import { LOCALE, t } from "../lib/i18n";
import { useMemo, useRef, useState } from "react";
import { useData } from "../lib/data";
import { useWallet } from "../lib/wallet";
import { ago, blockToTime, short, units } from "../lib/format";
import { href } from "../lib/router";
import { Empty, TokenAvatar } from "../ui";

type Row = { id: string; block: number; kind: "buy" | "sell" | "launch"; token: string; tokenAddr: string; seed: string; image?: string; eth?: string; amount?: string; decimals: number; who: string };

export default function Activity() {
  const { markets, swaps, head, headTime, ready } = useData();
  const { account } = useWallet();
  const [filter, setFilter] = useState<"all" | "buy" | "sell" | "launch" | "mine">("all");
  const [limit, setLimit] = useState(60);
  const firstHead = useRef<number | null>(null);
  if (firstHead.current === null && head) firstHead.current = head;

  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const m of markets) {
      out.push({ id: `l-${m.key}`, block: m.block, kind: "launch", token: m.symbol, tokenAddr: m.token, seed: m.token, image: m.meta.image, decimals: m.decimals, who: m.creator });
      for (const r of swaps[m.key] ?? []) {
        out.push({ id: `${r[6]}-${r[8] ?? r[3]}`, block: r[0], kind: r[1] === 0 ? "buy" : "sell", token: m.symbol, tokenAddr: m.token, seed: m.token, image: m.meta.image, eth: r[3], amount: r[4], decimals: m.decimals, who: r[2] });
      }
    }
    return out.sort((a, b) => b.block - a.block);
  }, [markets, swaps]);

  const shown = rows.filter((r) => filter === "all" || (filter === "mine" ? !!account && r.who.toLowerCase() === account.toLowerCase() : r.kind === filter));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t("Live trades")}</h1>
          <p>{t("Every buy, sell and launch on Ammora's GIWA launch factory, newest first. New rows appear as the chain moves.")}</p>
        </div>
        <div className="chips-stats"><span className="chip-stat"><span className="live-dot" aria-hidden="true" />{t("Block ")}<b>{head ? head.toLocaleString(LOCALE) : "…"}</b></span></div>
      </div>
      <div className="toolbar">
        <div className="tabs" role="tablist">
          {(["all", "buy", "sell", "launch", "mine"] as const).map((f) => (
            <button key={f} type="button" role="tab" aria-selected={filter === f} className={filter === f ? "tab active" : "tab"} onClick={() => setFilter(f)} disabled={f === "mine" && !account}>
              {{ all: t("Everything"), buy: t("Buys"), sell: t("Sells"), launch: t("Launches"), mine: t("Mine") }[f]}
            </button>
          ))}
        </div>
      </div>
      {!ready ? <div className="card skeleton" /> : shown.length === 0 ? (
        <Empty title={t("Nothing here yet")}>{t("Trades will show up here as they happen.")}</Empty>
      ) : (
        <div className="panel" style={{ padding: 0, overflow: "hidden" }}>
          <div className="feed" role="table">
            <div className="feed-row feed-head" role="row"><span>{t("Type")}</span><span>{t("Token")}</span><span className="r">{t("ETH")}</span><span className="r hide-sm">{t("Amount")}</span><span className="hide-sm">{t("Wallet")}</span><span className="r">{t("When")}</span></div>
            {shown.slice(0, limit).map((r) => (
              <a key={r.id} role="row" className={`feed-row${firstHead.current && r.block > firstHead.current ? " fresh" : ""}`} href={href.token(r.tokenAddr)}>
                <span className={`k ${r.kind === "buy" ? "up" : r.kind === "sell" ? "down" : "gold"}`}>{r.kind === "buy" ? t("Buy") : r.kind === "sell" ? t("Sell") : t("Launch")}</span>
                <span className="cell-token"><TokenAvatar seed={r.seed} image={r.image} symbol={r.token} size={24} /><span className="nm">{r.token}</span></span>
                <span className="r">{r.eth ? units(r.eth, 18, 5) : "–"}</span>
                <span className="r hide-sm">{r.amount ? units(r.amount, r.decimals) : "–"}</span>
                <span className="hide-sm muted">{account && r.who.toLowerCase() === account.toLowerCase() ? t("You") : short(r.who)}</span>
                <span className="r muted">{ago(blockToTime(r.block, head, headTime))}</span>
              </a>
            ))}
          </div>
        </div>
      )}
      {shown.length > limit && <div className="center pad"><button type="button" className="btn btn-ghost" onClick={() => setLimit((l) => l + 100)}>{t("Show older")}</button></div>}
    </div>
  );
}
