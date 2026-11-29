import { t } from "../lib/i18n";
import { useMemo, useState } from "react";
import { formatEther } from "viem";
import { useData, type Market } from "../lib/data";
import { ago, compact, eth, pctChange, short } from "../lib/format";
import { href, navigate } from "../lib/router";
import { usePref, useWatchlist } from "../lib/prefs";
import { Empty, Icon, SearchIcon, Sparkline, Spinner, StarButton, Tiles, TokenAvatar } from "../ui";

type Tab = "trending" | "new" | "graduating" | "graduated";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "trending", label: t("Trending") },
  { id: "new", label: t("New") },
  { id: "graduating", label: t("Close to graduating") },
  { id: "graduated", label: t("Graduated") },
];
type SortKey = "mcap" | "vol24h" | "change24h" | "progress" | "createdAt" | "price";

export default function Explore() {
  const { ready, markets } = useData();
  const [tab, setTab] = useState<Tab>("trending");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(30);
  const [view, setView] = usePref<"grid" | "table">("ondol.view", "grid");
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 } | null>(null);

  const totals = useMemo(() => {
    let vol = 0, trades = 0, grad = 0;
    for (const m of markets) { vol += m.vol24h; trades += m.trades24h; if (m.status >= 2) grad++; }
    return { vol, trades, grad, count: markets.length };
  }, [markets]);

  const trending = useMemo(() => {
    const active = [...markets].sort((a, b) => b.vol24h - a.vol24h || (b.lastTradeAt ?? 0) - (a.lastTradeAt ?? 0));
    return active.slice(0, 6);
  }, [markets]);

  const closest = useMemo(
    () => markets.filter((m) => m.status === 1 && m.progress > 0).sort((a, b) => b.progress - a.progress).slice(0, 4),
    [markets],
  );

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let xs = markets;
    if (needle) xs = xs.filter((m) => m.name.toLowerCase().includes(needle) || m.symbol.toLowerCase().includes(needle) || m.token.toLowerCase() === needle || m.creator.toLowerCase() === needle);
    let out: Market[];
    switch (tab) {
      case "new": out = [...xs].sort((a, b) => b.block - a.block); break;
      case "graduating": out = xs.filter((m) => m.status === 1).sort((a, b) => b.progress - a.progress); break;
      case "graduated": out = xs.filter((m) => m.status >= 2).sort((a, b) => (b.lastTradeAt ?? b.createdAt) - (a.lastTradeAt ?? a.createdAt)); break;
      default: out = [...xs].sort((a, b) => b.vol24h - a.vol24h || (b.lastTradeAt ?? 0) - (a.lastTradeAt ?? 0) || b.block - a.block);
    }
    if (sort) out = [...out].sort((a, b) => ((a[sort.k] ?? -Infinity) as number) > ((b[sort.k] ?? -Infinity) as number) ? sort.dir : -sort.dir);
    return out;
  }, [markets, tab, q, sort]);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t("Explore")}</h1>
          <p>{t("Every token from Ammora's GIWA launch factory, live from the chain. Tokens trade on a bonding curve, then graduate into a locked Ammora pool.")}</p>
        </div>
        <div className="chips-stats" aria-label={t("Market totals")}>
          <span className="chip-stat"><span className="live-dot" aria-hidden="true" />{t("Tokens ")}<b>{ready ? totals.count : "…"}</b></span>
          <span className="chip-stat">{t("Graduated ")}<b>{ready ? totals.grad : "…"}</b></span>
          <span className="chip-stat">{t("Trades, 24h ")}<b>{ready ? totals.trades : "…"}</b></span>
          <span className="chip-stat">{t("Volume, 24h ")}<b>{ready ? eth(totals.vol, 3) : "…"}</b></span>
        </div>
      </div>

      <section className="hero2" aria-label={t("Highlights")}>
        <div>
          <div className="section-head"><h2>{t("Trending now")}</h2><a href={href.activity} className="muted">{t("See live trades")}</a></div>
          <div className="trend">
            {!ready && Array.from({ length: 6 }, (_, i) => <div key={i} className="card skeleton" style={{ height: 150 }} />)}
            {trending.map((m, i) => <TrendCard key={m.key} m={m} rank={i + 1} />)}
          </div>
        </div>
        <div className="panel grad-board">
          <h2><Icon.fire /> {t("Closest to graduation")}</h2>
          {!ready && <div className="center pad"><Spinner /></div>}
          {closest.map((m) => (
            <a key={m.key} className="grad-row" href={href.token(m.token)}>
              <div className="grad-top">
                <TokenAvatar seed={m.token} image={m.meta.image} symbol={m.symbol} size={30} />
                <strong>{m.name} <span className="muted">{m.symbol}</span></strong>
                <span className="grad-pct">{Math.floor(m.progress * 100)}%</span>
              </div>
              <Tiles value={m.progress} count={14} />
              <span className="grad-sub">{t("{0} of {1} raised", eth(Number(formatEther(BigInt(m.quoteReserve))), 4), eth(Number(formatEther(BigInt(m.migrationQuoteThreshold))), 3))}</span>
            </a>
          ))}
          {ready && closest.length === 0 && <p className="muted">{t("No curve has started filling yet.")}</p>}
        </div>
      </section>

      <section className="section" aria-label={t("All tokens")}>
        <div className="toolbar">
          <div className="tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "tab active" : "tab"} onClick={() => { setTab(t.id); setLimit(30); setSort(null); }}>{t.label}</button>
            ))}
          </div>
          <span className="grow" />
          <label className="filter">
            <SearchIcon />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Filter by name, ticker or address")} aria-label={t("Filter tokens")} />
          </label>
          <div className="seg-view" role="group" aria-label={t("View")}>
            <button type="button" className={view === "grid" ? "on" : ""} aria-pressed={view === "grid"} aria-label={t("Cards")} onClick={() => setView("grid")}><Icon.grid /></button>
            <button type="button" className={view === "table" ? "on" : ""} aria-pressed={view === "table"} aria-label={t("Table")} onClick={() => setView("table")}><Icon.list /></button>
          </div>
        </div>

        {!ready ? (
          <div className="grid">{Array.from({ length: 9 }, (_, i) => <div key={i} className="card skeleton" />)}</div>
        ) : list.length === 0 ? (
          <Empty title={q ? t("No token matches that filter") : t("Nothing here yet")} action={<a className="btn btn-primary" href={href.create}>{t("Create a token")}</a>}>
            {q ? t("Try a ticker, a name, or paste a token address.") : t("Be the first to launch in this category.")}
          </Empty>
        ) : view === "grid" ? (
          <div className="grid">{list.slice(0, limit).map((m) => <TokenCard key={m.key} m={m} />)}</div>
        ) : (
          <MarketTable list={list.slice(0, limit)} sort={sort} setSort={setSort} />
        )}
        {ready && list.length > limit && (
          <div className="center pad"><button type="button" className="btn btn-ghost" onClick={() => setLimit((l) => l + 30)}>{t("Show more ({0} left)", list.length - limit)}</button></div>
        )}
      </section>
    </div>
  );
}

function TrendCard({ m, rank }: { m: Market; rank: number }) {
  return (
    <a className="trend-card" href={href.token(m.token)}>
      <span className="trend-rank">#{rank}</span>
      <div className="trend-top">
        <TokenAvatar seed={m.token} image={m.meta.image} symbol={m.symbol} size={40} />
        <div className="trend-id"><strong>{m.name}</strong><span>{m.symbol}</span></div>
      </div>
      <Sparkline points={m.spark} />
      <div className="trend-nums">
        <span>{t("Market cap")}<b>{eth(m.mcap, 3)}</b></span>
        <span>24h<b className={m.change24h == null || Math.abs(m.change24h) < 1e-4 ? "" : m.change24h > 0 ? "up" : "down"}>{pctChange(m.change24h)}</b></span>
        <span>{t("Volume")}<b>{m.vol24h ? eth(m.vol24h, 3) : "–"}</b></span>
      </div>
    </a>
  );
}

export function TokenCard({ m }: { m: Market }) {
  const graduated = m.status >= 2;
  const { has, toggle } = useWatchlist();
  return (
    <a className="card token-card" href={href.token(m.token)}>
      <div className="tc-top">
        <TokenAvatar seed={m.token} image={m.meta.image} symbol={m.symbol} />
        <div className="tc-id">
          <strong className="tc-name">{m.name}</strong>
          <span className="tc-sym">{m.symbol}</span>
        </div>
        {graduated ? <span className="badge badge-gold">{m.status === 2 ? t("Ready to graduate") : t("Graduated")}</span> : m.createdAt > Date.now() / 1000 - 3600 ? <span className="badge">{t("New")}</span> : null}
        <StarButton on={has(m.token)} onToggle={() => toggle(m.token)} label={m.symbol} />
      </div>
      {m.meta.description && <p className="tc-desc">{m.meta.description}</p>}
      <dl className="tc-nums">
        <div><dt>{t("Market cap")}</dt><dd>{eth(m.mcap, 4)}</dd></div>
        <div><dt>{t("24h volume")}</dt><dd>{m.vol24h ? eth(m.vol24h, 4) : "–"}</dd></div>
        <div><dt>{t("24h change")}</dt><dd className={m.change24h == null || Math.abs(m.change24h) < 1e-4 ? "" : m.change24h > 0 ? "up" : "down"}>{pctChange(m.change24h)}</dd></div>
      </dl>
      <div className="tc-progress">
        <Tiles value={m.progress} graduated={graduated} />
        <span>{graduated ? t("In pool") : `${Math.floor(m.progress * 100)}%`}</span>
      </div>
      <div className="tc-foot">
        <span>{t("by {0}", short(m.creator))}</span>
        <span>{ago(m.createdAt)}</span>
      </div>
    </a>
  );
}

export function MarketTable({ list, sort, setSort }: { list: Market[]; sort: { k: SortKey; dir: 1 | -1 } | null; setSort: (s: { k: SortKey; dir: 1 | -1 } | null) => void }) {
  const { has, toggle } = useWatchlist();
  const H = ({ k, children, cls }: { k: SortKey; children: string; cls?: string }) => (
    <th className={cls} aria-sort={sort?.k === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" className={sort?.k === k ? "on" : ""} onClick={() => setSort(sort?.k === k ? (sort.dir === -1 ? { k, dir: 1 } : null) : { k, dir: -1 })}>
        {children}{sort?.k === k ? (sort.dir === -1 ? <Icon.down /> : <Icon.up />) : null}
      </button>
    </th>
  );
  return (
    <div className="mtable-wrap">
      <table className="mtable">
        <thead>
          <tr>
            <th className="l">{t("Token")}</th>
            <H k="price">{t("Price")}</H>
            <H k="change24h">24h</H>
            <H k="vol24h">{t("Volume 24h")}</H>
            <H k="mcap">{t("Market cap")}</H>
            <H k="progress" cls="hide-sm">{t("Curve")}</H>
            <H k="createdAt" cls="hide-sm">{t("Age")}</H>
            <th aria-label={t("Watchlist")} />
          </tr>
        </thead>
        <tbody>
          {list.map((m) => (
            <tr key={m.key} onClick={() => navigate(href.token(m.token))}>
              <td className="l">
                <a className="cell-token" href={href.token(m.token)} onClick={(e) => e.stopPropagation()}>
                  <TokenAvatar seed={m.token} image={m.meta.image} symbol={m.symbol} size={28} />
                  <span className="nm">{m.name}</span><span className="sy">{m.symbol}</span>
                </a>
              </td>
              <td>{compact(m.price, 3)}</td>
              <td className={m.change24h == null || Math.abs(m.change24h) < 1e-4 ? "muted" : m.change24h > 0 ? "up" : "down"}>{pctChange(m.change24h)}</td>
              <td>{m.vol24h ? eth(m.vol24h, 4) : "–"}</td>
              <td>{eth(m.mcap, 4)}</td>
              <td className="hide-sm">{m.status >= 2 ? <span className="badge badge-gold">{m.status === 2 ? t("Ready") : t("Graduated")}</span> : `${Math.floor(m.progress * 100)}%`}</td>
              <td className="hide-sm muted">{ago(m.createdAt)}</td>
              <td onClick={(e) => e.stopPropagation()}><StarButton on={has(m.token)} onToggle={() => toggle(m.token)} label={m.symbol} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
