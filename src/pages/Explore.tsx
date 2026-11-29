import { useMemo, useState } from "react";
import { useData, type Market } from "../lib/data";
import { ago, eth, pctChange, short } from "../lib/format";
import { href } from "../lib/router";
import { Empty, SearchIcon, Spinner, Tiles, TokenAvatar } from "../ui";

type Tab = "trending" | "new" | "graduating" | "graduated";
const TABS: Array<{ id: Tab; label: string }> = [
  { id: "trending", label: "Trending" },
  { id: "new", label: "New" },
  { id: "graduating", label: "Close to graduating" },
  { id: "graduated", label: "Graduated" },
];

export default function Explore() {
  const { ready, markets } = useData();
  const [tab, setTab] = useState<Tab>("trending");
  const [q, setQ] = useState("");
  const [limit, setLimit] = useState(24);

  const totals = useMemo(() => {
    let vol = 0, trades = 0, grad = 0;
    for (const m of markets) { vol += m.vol24h; trades += m.trades24h; if (m.status >= 2) grad++; }
    return { vol, trades, grad, count: markets.length };
  }, [markets]);

  const closest = useMemo(
    () => markets.filter((m) => m.status === 1 && m.progress > 0).sort((a, b) => b.progress - a.progress).slice(0, 3),
    [markets],
  );

  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    let xs = markets;
    if (needle) {
      xs = xs.filter((m) => m.name.toLowerCase().includes(needle) || m.symbol.toLowerCase().includes(needle) || m.token.toLowerCase() === needle || m.creator.toLowerCase() === needle);
    }
    switch (tab) {
      case "new": return [...xs].sort((a, b) => b.block - a.block);
      case "graduating": return xs.filter((m) => m.status === 1).sort((a, b) => b.progress - a.progress);
      case "graduated": return xs.filter((m) => m.status >= 2).sort((a, b) => (b.lastTradeAt ?? b.createdAt) - (a.lastTradeAt ?? a.createdAt));
      default: return [...xs].sort((a, b) => b.vol24h - a.vol24h || (b.lastTradeAt ?? 0) - (a.lastTradeAt ?? 0) || b.block - a.block);
    }
  }, [markets, tab, q]);

  return (
    <div className="page">
      <section className="hero">
        <div className="hero-copy">
          <h1>Launch a token on GIWA. Trade it from the first block.</h1>
          <p className="lede">
            Every token on Ondol starts on an Ammora bonding curve. Buyers set the price as they go. When the curve
            fills, the token graduates into a locked Ammora liquidity pool and keeps trading there.
          </p>
          <div className="row gap">
            <a className="btn btn-primary btn-lg" href={href.create}>Create a token</a>
            <a className="btn btn-ghost btn-lg" href={href.about}>How it works</a>
          </div>
          <dl className="hero-facts">
            <div><dt>Tokens</dt><dd>{ready ? totals.count.toLocaleString("en-US") : "…"}</dd></div>
            <div><dt>Graduated</dt><dd>{ready ? totals.grad : "…"}</dd></div>
            <div><dt>Trades, 24h</dt><dd>{ready ? totals.trades : "…"}</dd></div>
            <div><dt>Volume, 24h</dt><dd>{ready ? eth(totals.vol, 3) : "…"}</dd></div>
          </dl>
        </div>
        <div className="hero-ondol" aria-label="Closest to graduation">
          <h2 className="ondol-title">Closest to graduation</h2>
          {!ready && <div className="center"><Spinner /></div>}
          {closest.map((m) => (
            <a key={m.key} className="ondol-row" href={href.token(m.token)}>
              <div className="ondol-row-top">
                <TokenAvatar seed={m.token} image={m.meta.image} symbol={m.symbol} size={36} />
                <div className="ondol-name">
                  <strong>{m.name}</strong>
                  <span>{m.symbol}</span>
                </div>
                <span className="ondol-pct">{Math.floor(m.progress * 100)}%</span>
              </div>
              <Tiles value={m.progress} count={14} size="lg" />
              <span className="ondol-sub">{eth(Number(BigInt(m.quoteReserve)) / 1e18, 4)} of {eth(Number(BigInt(m.migrationQuoteThreshold)) / 1e18, 3)} raised</span>
            </a>
          ))}
          {ready && closest.length === 0 && <p className="muted">No curve has started filling yet.</p>}
        </div>
      </section>

      <section className="market" aria-label="Tokens">
        <div className="market-bar">
          <div className="tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? "tab active" : "tab"} onClick={() => { setTab(t.id); setLimit(24); }}>
                {t.label}
              </button>
            ))}
          </div>
          <label className="search">
            <SearchIcon />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, ticker or address" aria-label="Search tokens" />
          </label>
        </div>

        {!ready ? (
          <div className="grid">{Array.from({ length: 9 }, (_, i) => <div key={i} className="card skeleton" />)}</div>
        ) : list.length === 0 ? (
          <Empty title={q ? "No token matches that search" : "Nothing here yet"} action={<a className="btn btn-primary" href={href.create}>Create the first one</a>}>
            {q ? "Try a ticker, a name, or paste a token address." : "Be the first to launch in this category."}
          </Empty>
        ) : (
          <>
            <div className="grid">
              {list.slice(0, limit).map((m) => <TokenCard key={m.key} m={m} />)}
            </div>
            {list.length > limit && (
              <div className="center">
                <button type="button" className="btn btn-ghost" onClick={() => setLimit((l) => l + 24)}>Show more ({list.length - limit} left)</button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

export function TokenCard({ m }: { m: Market }) {
  const graduated = m.status >= 2;
  return (
    <a className="card token-card" href={href.token(m.token)}>
      <div className="tc-top">
        <TokenAvatar seed={m.token} image={m.meta.image} symbol={m.symbol} />
        <div className="tc-id">
          <strong className="tc-name">{m.name}</strong>
          <span className="tc-sym">{m.symbol}</span>
        </div>
        {graduated ? <span className="badge badge-gold">{m.status === 2 ? "Ready to graduate" : "Graduated"}</span> : m.createdAt > Date.now() / 1000 - 3600 ? <span className="badge">New</span> : null}
      </div>
      {m.meta.description && <p className="tc-desc">{m.meta.description}</p>}
      <dl className="tc-nums">
        <div><dt>Market cap</dt><dd>{eth(m.mcap, 4)}</dd></div>
        <div><dt>24h volume</dt><dd>{m.vol24h ? eth(m.vol24h, 4) : "–"}</dd></div>
        <div><dt>24h change</dt><dd className={m.change24h == null || Math.abs(m.change24h) < 1e-4 ? "" : m.change24h > 0 ? "up" : "down"}>{pctChange(m.change24h)}</dd></div>
      </dl>
      <div className="tc-progress">
        <Tiles value={m.progress} graduated={graduated} />
        <span>{graduated ? "In pool" : `${Math.floor(m.progress * 100)}%`}</span>
      </div>
      <div className="tc-foot">
        <span>by {short(m.creator)}</span>
        <span>{ago(m.createdAt)}</span>
      </div>
    </a>
  );
}
