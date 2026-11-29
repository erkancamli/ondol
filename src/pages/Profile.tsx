import { t } from "../lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { formatEther, formatUnits, getAddress, type Address } from "viem";
import { useData, type Market } from "../lib/data";
import { useWallet } from "../lib/wallet";
import { claimableFees } from "../lib/fees";
import { walletStats } from "../lib/stats";
import { ago, blockToTime, compact, eth, short, units, fmtPct } from "../lib/format";
import { href } from "../lib/router";
import { explorerAddress } from "../lib/chain";
import { Addr, Empty, Spinner, Stat, TokenAvatar } from "../ui";
import { MarketTable } from "./Explore";

export default function Profile({ id }: { id: string }) {
  const { ready, markets, swaps, holders, byToken, head, headTime } = useData();
  const { account } = useWallet();
  const addr = useMemo(() => getAddress(id), [id]);
  const me = account?.toLowerCase() === addr.toLowerCase();
  const key = addr.toLowerCase();
  const [tab, setTab] = useState<"created" | "holdings" | "trades">("created");
  const [sort, setSort] = useState<Parameters<typeof MarketTable>[0]["sort"]>(null);
  const [fees, setFees] = useState<bigint | null>(null);
  const [limit, setLimit] = useState(30);

  useEffect(() => {
    let live = true;
    setFees(null);
    claimableFees(addr as Address).then((v) => { if (live) setFees(v); }).catch(() => {});
    return () => { live = false; };
  }, [addr]);

  const stats = useMemo(() => walletStats(markets, swaps).get(key), [markets, swaps, key]);
  const created = useMemo(() => {
    const xs = markets.filter((m) => m.creator.toLowerCase() === key);
    return sort ? [...xs].sort((a, b) => ((a[sort.k] ?? -Infinity) as number) > ((b[sort.k] ?? -Infinity) as number) ? sort.dir : -sort.dir) : xs;
  }, [markets, key, sort]);
  const holdings = useMemo(() => {
    const out: Array<{ m: Market; qty: number; value: number; share: number }> = [];
    for (const [token, bal] of Object.entries(holders)) {
      const v = bal[key];
      if (!v) continue;
      const m = byToken.get(token);
      if (!m) continue;
      const qty = Number(formatUnits(BigInt(v), m.decimals));
      out.push({ m, qty, value: qty * m.price, share: Number((BigInt(v) * 1_000_000n) / (BigInt(m.totalSupply) || 1n)) / 10_000 });
    }
    return out.sort((a, b) => b.value - a.value);
  }, [holders, byToken, key]);
  const trades = useMemo(() => {
    const out: Array<{ m: Market; r: (typeof swaps)[string][number] }> = [];
    for (const m of markets) for (const r of swaps[m.key] ?? []) if (r[2].toLowerCase() === key) out.push({ m, r });
    return out.sort((a, b) => b.r[0] - a.r[0] || b.r[8] - a.r[8]);
  }, [markets, swaps, key]);

  if (!ready) return <div className="page center pad"><Spinner /></div>;
  const worth = holdings.reduce((s, h) => s + h.value, 0);
  const graduated = created.filter((m) => m.status >= 2).length;
  const empty = !stats && holdings.length === 0;

  return (
    <div className="page profile-page">
      <div className="pf-head">
        <TokenAvatar seed={addr} symbol={addr.slice(2, 4)} size={60} />
        <div className="pf-id">
          <h1>{me ? t("Your profile") : short(addr)}</h1>
          <div className="tp-meta">
            <Addr a={addr} label={addr} />
            {stats && stats.firstBlock !== Infinity && <span>{t("First trade ")}{ago(blockToTime(stats.firstBlock, head, headTime))}</span>}
          </div>
        </div>
        <div className="tp-links">
          {me && <a className="btn btn-ghost btn-sm" href={href.portfolio}>{t("Open portfolio")}</a>}
          <a className="btn btn-ghost btn-sm" href={explorerAddress(addr)} target="_blank" rel="noreferrer">{t("View on explorer")}</a>
        </div>
      </div>

      <div className="tp-stats">
        <Stat label={t("Traded")} value={stats ? eth(stats.volume, 4) : "–"} sub={stats ? t("{0} trades on {1} tokens", stats.trades, stats.tokensTraded) : t("No trades yet")} />
        <Stat label={t("Holding")} value={holdings.length ? eth(worth, 4) : "–"} sub={t("{0} tokens at today's price", holdings.length)} />
        <Stat label={t("Tokens created")} value={created.length} sub={t("{0} graduated", graduated)} />
        <Stat label={t("Volume on their tokens")} value={stats?.creatorVolume ? eth(stats.creatorVolume, 4) : "–"} sub={t("Every trader, curve and pool")} />
        <Stat label={t("Fees to claim")} value={fees == null ? <Spinner small /> : eth(Number(formatEther(fees)), 5)} sub={me ? <a href={href.portfolio}>{t("Claim in Portfolio")}</a> : t("Creator and referral share")} />
      </div>

      {empty && created.length === 0 ? (
        <Empty title={t("Nothing on Ondol yet")} action={me ? <a className="btn btn-primary" href={href.explore}>{t("Explore tokens")}</a> : undefined}>
          {t("This wallet has not created, traded or held a token from Ammora's GIWA launch factory.")}</Empty>
      ) : (
        <section className="panel">
          <div className="tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "created"} className={tab === "created" ? "tab active" : "tab"} onClick={() => setTab("created")}>{t("Created ")}<span className="count">{created.length}</span></button>
            <button type="button" role="tab" aria-selected={tab === "holdings"} className={tab === "holdings" ? "tab active" : "tab"} onClick={() => setTab("holdings")}>{t("Holdings ")}<span className="count">{holdings.length}</span></button>
            <button type="button" role="tab" aria-selected={tab === "trades"} className={tab === "trades" ? "tab active" : "tab"} onClick={() => setTab("trades")}>{t("Trades ")}<span className="count">{trades.length}</span></button>
          </div>
          {tab === "created" && (created.length ? <MarketTable list={created} sort={sort} setSort={setSort} /> : <Empty title={t("No tokens created")}>{me ? <a href={href.create}>{t("Create your first token")}</a> : t("This wallet has not launched a token.")}</Empty>)}
          {tab === "holdings" && (holdings.length ? (
            <div className="table-wrap">
              <table className="table stack">
                <thead><tr><th>{t("Token")}</th><th>{t("Amount")}</th><th>{t("Worth")}</th><th>{t("Share of supply")}</th></tr></thead>
                <tbody>
                  {holdings.map(({ m, qty, value, share }) => (
                    <tr key={m.key}>
                      <td><a className="tok-cell" href={href.token(m.token)}><TokenAvatar seed={m.token} image={m.meta.image} symbol={m.symbol} size={26} /><span>{m.name}</span><span className="muted">{m.symbol}</span></a></td>
                      <td>{compact(qty)}</td>
                      <td>{eth(value, 5)}</td>
                      <td>{share < 0.01 ? `<${fmtPct(0.01)}` : fmtPct(share, 2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty title={t("No holdings")}>{t("This wallet holds none of these tokens right now.")}</Empty>)}
          {tab === "trades" && (trades.length ? (
            <>
              <div className="table-wrap">
                <table className="table stack">
                  <thead><tr><th>{t("Token")}</th><th>{t("Type")}</th><th>{t("ETH")}</th><th>{t("Amount")}</th><th>{t("Where")}</th><th>{t("When")}</th></tr></thead>
                  <tbody>
                    {trades.slice(0, limit).map(({ m, r }) => (
                      <tr key={`${r[6]}-${r[8]}`}>
                        <td><a className="tok-cell" href={href.token(m.token)}><TokenAvatar seed={m.token} image={m.meta.image} symbol={m.symbol} size={26} /><span>{m.symbol}</span></a></td>
                        <td className={r[1] === 0 ? "up" : "down"}>{r[1] === 0 ? "Buy" : "Sell"}</td>
                        <td>{units(r[3], 18, 5)}</td>
                        <td>{units(r[4], m.decimals)}</td>
                        <td><span className={r[7] === 1 ? "venue venue-pool" : "venue"}>{r[7] === 1 ? "Pool" : "Curve"}</span></td>
                        <td><a href={`https://sepolia-explorer.giwa.io/tx/${r[6]}`} target="_blank" rel="noreferrer">{ago(blockToTime(r[0], head, headTime))}</a></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {trades.length > limit && <div className="center"><button type="button" className="btn btn-ghost btn-sm" onClick={() => setLimit((l) => l + 50)}>{t("Show older trades")}</button></div>}
            </>
          ) : <Empty title={t("No trades")}>{t("This wallet has not traded on the curve or in a pool.")}</Empty>)}
        </section>
      )}
    </div>
  );
}
