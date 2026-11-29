import { LOCALE, t } from "../lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { erc20Abi, formatEther, formatUnits, type Address } from "viem";
import { setFocusToken, useData, type Market } from "../lib/data";
import { useWallet } from "../lib/wallet";
import { useTx, explainError } from "../lib/tx";
import { publicClient, FAUCETS } from "../lib/chain";
import { WETH } from "../lib/constants";
import { ago, blockToTime, compact, eth, pctChange, parseAmount, priceFromSqrt, trimDecimal, units, fmtPct } from "../lib/format";
import { migrateStep, planCurveTrade, planPoolTrade, type Plan } from "../lib/trade";
import { href } from "../lib/router";
import { Addr, Empty, ExtLink, Gear, Icon, Spinner, Stat, StarButton, Tiles, TokenAvatar, Who } from "../ui";
import { useWatchlist } from "../lib/prefs";
import PriceChart from "../components/PriceChart";
import ShareCard from "../components/ShareCard";
import { notifyState, useAlerts } from "../lib/alerts";
import { trustChecks, trustSummary, type Level } from "../lib/trust";

export default function TokenPage({ id }: { id: string }) {
  const { ready, byToken, swaps, head, headTime } = useData();
  const m = byToken.get(id.toLowerCase());
  if (!ready) return <div className="page center pad"><Spinner /></div>;
  if (!m) {
    return (
      <div className="page">
        <Empty title={t("Token not found")} action={<a className="btn btn-primary" href={href.explore}>{t("Back to all tokens")}</a>}>
          {t("Ondol lists tokens created by Ammora's GIWA launch factory. A token made in the last few seconds can take a moment to appear.")}</Empty>
      </div>
    );
  }
  const rows = swaps[m.key] ?? [];
  return <TokenView m={m} rows={rows} head={head} headTime={headTime} />;
}

function TokenView({ m, rows, head, headTime }: { m: Market; rows: ReturnType<typeof useData>["swaps"][string]; head: number; headTime: number }) {
  const [tab, setTab] = useState<"trades" | "holders" | "traders" | "about">("trades");
  const graduated = m.status >= 2;
  const { has, toggle } = useWatchlist();
  const [sharing, setSharing] = useState(false);
  useEffect(() => { setFocusToken(m.token); return () => setFocusToken(null); }, [m.token]);

  return (
    <div className="page token-page">
      <a className="back" href={href.explore}><Icon.back /> {t("All tokens")}</a>
      <div className="tp-head">
        <TokenAvatar seed={m.token} image={m.meta.image} symbol={m.symbol} size={64} />
        <div className="tp-title">
          <h1>{m.name} <span className="tp-sym">{m.symbol}</span><StarButton on={has(m.token)} onToggle={() => toggle(m.token)} label={m.symbol} /></h1>
          <div className="tp-meta">
            {m.status === 1 && <span className="badge">{t("On the curve")}</span>}
            {m.status === 2 && <span className="badge badge-gold">{t("Ready to graduate")}</span>}
            {m.status === 3 && <span className="badge badge-gold">{t("Graduated")}</span>}
            <span>{t("Token ")}<Addr a={m.token} /></span>
            <span>{t("Creator ")}<Who a={m.creator} /></span>
            <span>{ago(m.createdAt)}</span>
          </div>
        </div>
        <div className="tp-links">
          {m.meta.website && <ExtLink href={m.meta.website} showHost>{t("Website")}</ExtLink>}
          {m.meta.x && <ExtLink href={m.meta.x} showHost>X</ExtLink>}
          {m.meta.telegram && <ExtLink href={m.meta.telegram} showHost>{t("Telegram")}</ExtLink>}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSharing(true)}>{t("Share")}</button>
        </div>
      </div>

      <ShareCard m={m} open={sharing} onClose={() => setSharing(false)} />
      <p className="trust-note">
        {t("Anyone can create a token on Ammora, and the creator picks its name, image and links. A familiar name does not mean the project is real. Check the token address ")}<Addr a={m.token} /> {t("before you buy. Ondol only trades tokens made by Ammora's GIWA launch factory, so every token here runs the same standard contract.")}</p>

      <div className="tp-stats">
        <Stat label={t("Price")} value={eth(m.price, 4)} sub={m.change24h == null ? t("No trades in 24h") : <span className={m.change24h >= 0 ? "up" : "down"}>{pctChange(m.change24h)} {t("in 24h")}</span>} />
        <Stat label={t("Market cap")} value={eth(m.mcap, 4)} sub={t("{0} supply", compact(Number(formatUnits(BigInt(m.totalSupply), m.decimals))))} />
        <Stat label={t("24h volume")} value={m.vol24h ? eth(m.vol24h, 4) : "–"} sub={t("{0} trades", m.trades24h)} />
        <Stat label={t("Holders")} value={m.holders} sub={t("{0} traders, {1} trades", m.traders, m.trades)} />
        <Stat label={m.status >= 2 ? t("Graduated") : t("Bonding curve")} value={m.status >= 2 ? t("In pool") : `${Math.floor(m.progress * 100)}%`} sub={m.status === 3 ? t("Starting liquidity locked") : m.status === 2 ? t("Waiting for the graduation step") : t("{0} raised", eth(Number(formatEther(BigInt(m.quoteReserve))), 3))} />
      </div>

      <div className="tp-grid">
        <div className="tp-main">
          <section className="panel">
            <PriceChart m={m} rows={rows} head={head} headTime={headTime} />
          </section>

          <section className="panel">
            <div className="tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === "trades"} className={tab === "trades" ? "tab active" : "tab"} onClick={() => setTab("trades")}>{t("Trades")}</button>
              <button type="button" role="tab" aria-selected={tab === "holders"} className={tab === "holders" ? "tab active" : "tab"} onClick={() => setTab("holders")}>{t("Holders ")}<span className="count">{m.holders}</span></button>
              <button type="button" role="tab" aria-selected={tab === "traders"} className={tab === "traders" ? "tab active" : "tab"} onClick={() => setTab("traders")}>{t("Top traders")}</button>
              <button type="button" role="tab" aria-selected={tab === "about"} className={tab === "about" ? "tab active" : "tab"} onClick={() => setTab("about")}>{t("About")}</button>
            </div>
            {tab === "trades" ? <Trades m={m} rows={rows} head={head} headTime={headTime} /> : tab === "holders" ? <HolderList m={m} /> : tab === "traders" ? <TopTraders m={m} rows={rows} /> : <About m={m} />}
          </section>
        </div>

        <aside className="tp-side">
          <TradePanel m={m} />
          <TrustCard m={m} rows={rows} />
          <AlertBox m={m} />
          <Graduation m={m} graduated={graduated} />
          <Position m={m} />
        </aside>
      </div>
    </div>
  );
}

/* ------------------------------- trade panel ------------------------------- */

const BUY_CHIPS = ["0.001", "0.005", "0.01", "0.05"];

function useBalances(token: Address) {
  const { account } = useWallet();
  const { head } = useData();
  const [b, setB] = useState<{ eth: bigint; weth: bigint; token: bigint } | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!account) { setB(null); return; }
    let live = true;
    Promise.all([
      publicClient.getBalance({ address: account }),
      publicClient.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
      publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
    ]).then(([e, w, t]) => { if (live) setB({ eth: e, weth: w, token: t }); }).catch(() => {});
    return () => { live = false; };
  }, [account, token, head, tick]);
  return { b, reload: () => setTick((x) => x + 1) };
}

function TradePanel({ m }: { m: Market }) {
  const { account, openPicker, wrongChain, switchChain } = useWallet();
  const { refreshOne } = useData();
  const { start } = useTx();
  const { b, reload } = useBalances(m.token);
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [slippage, setSlippage] = useState(100);
  const [receiveEth, setReceiveEth] = useState(true);
  const [unlimited, setUnlimited] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [qErr, setQErr] = useState<string | null>(null);
  const seq = useRef(0);

  const venue = m.status === 3 ? "pool" : "curve";
  const decimalsIn = side === "buy" ? 18 : m.decimals;
  const amountIn = parseAmount(amount, decimalsIn);
  const symIn = side === "buy" ? "ETH" : m.symbol;
  const symOut = side === "buy" ? m.symbol : receiveEth ? "ETH" : "WETH";
  const spendable = side === "buy" ? (b ? b.eth + b.weth : null) : b?.token ?? null;
  const gasReserve = 2n * 10n ** 14n;
  const insufficient = amountIn != null && spendable != null && amountIn > spendable;

  useEffect(() => {
    setPlan(null);
    setQErr(null);
    if (m.status === 2) return;
    if (!amountIn || amountIn <= 0n) return;
    const my = ++seq.current;
    setQuoting(true);
    const t = setTimeout(async () => {
      try {
        const fn = venue === "pool" ? planPoolTrade : planCurveTrade;
        const p = await fn({ market: m, side, amountIn, account, slippageBps: slippage, receiveEth, unlimitedApproval: unlimited });
        if (my === seq.current) setPlan(p);
      } catch (e) {
        if (my === seq.current) setQErr(explainError(e));
      } finally {
        if (my === seq.current) setQuoting(false);
      }
    }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, side, slippage, receiveEth, unlimited, account, venue, m.key, m.status, m.quoteReserve]);

  const setMax = () => {
    if (!b) return;
    if (side === "buy") {
      const total = b.eth + b.weth;
      const v = total > gasReserve ? total - gasReserve : 0n;
      setAmount(trimDecimal(formatEther(v), 6));
    } else setAmount(trimDecimal(formatUnits(b.token, m.decimals), 6));
  };

  const setPct = (p: number) => {
    if (!b) return;
    setAmount(trimDecimal(formatUnits((b.token * BigInt(p)) / 100n, m.decimals), 6));
  };

  const go = async () => {
    if (!plan) return;
    const outText = `${units(plan.quote.expectedOut, side === "buy" ? m.decimals : 18)} ${symOut}`;
    const ok = await start(side === "buy" ? t("Buy {0}", m.symbol) : t("Sell {0}", m.symbol), plan.steps, {
      onDone: async () => {
        await refreshOne(m.curve);
        reload();
        return <p>{t("You received about {0}.", outText)}{plan.quote.graduates && t(" Your buy filled the curve, so this token is ready to graduate.")}</p>;
      },
    });
    if (ok) setAmount("");
  };

  let cta: { text: string; action?: () => void; disabled?: boolean };
  if (m.status === 2) cta = { text: t("Trading pauses until graduation"), disabled: true };
  else if (!account) cta = { text: t("Connect wallet"), action: () => openPicker(true) };
  else if (wrongChain) cta = { text: t("Switch to GIWA Sepolia"), action: () => void switchChain() };
  else if (!amount) cta = { text: t("Enter an amount"), disabled: true };
  else if (amountIn == null) cta = { text: t("Check the amount"), disabled: true };
  else if (insufficient) cta = { text: t("Not enough {0}", side === "buy" ? "ETH" : m.symbol), disabled: true };
  else if (quoting && !plan) cta = { text: t("Getting a quote"), disabled: true };
  else if (qErr) cta = { text: side === "buy" ? t("Buy {0}", m.symbol) : t("Sell {0}", m.symbol), disabled: true };
  else if (plan) cta = { text: plan.steps.length > 1 ? `${side === "buy" ? t("Buy") : t("Sell")} ${m.symbol} (${plan.steps.length} steps)` : side === "buy" ? t("Buy {0}", m.symbol) : t("Sell {0}", m.symbol), action: () => void go() };
  else cta = { text: t("Getting a quote"), disabled: true };

  const q = plan?.quote;
  return (
    <section className="panel trade" aria-label={t("Trade")}>
      <div className="seg" role="tablist">
        <button type="button" role="tab" aria-selected={side === "buy"} className={side === "buy" ? "on buy" : ""} onClick={() => { setSide("buy"); setAmount(""); }}>{t("Buy")}</button>
        <button type="button" role="tab" aria-selected={side === "sell"} className={side === "sell" ? "on sell" : ""} onClick={() => { setSide("sell"); setAmount(""); }}>{t("Sell")}</button>
        <button type="button" className="icon-btn settings" aria-label={t("Trade settings")} aria-expanded={showSettings} onClick={() => setShowSettings((s) => !s)}><Gear /></button>
      </div>

      {showSettings && (
        <div className="settings-box">
          <div className="set-row">
            <span>{t("Slippage limit")}</span>
            <div className="chips">
              {[50, 100, 300].map((s) => (
                <button key={s} type="button" className={slippage === s ? "chip on" : "chip"} onClick={() => setSlippage(s)}>{s / 100}%</button>
              ))}
              <label className="chip chip-input">
                <input inputMode="decimal" aria-label={t("Custom slippage percent")} placeholder={t("Custom")} onChange={(e) => {
                  const v = Number(e.target.value);
                  if (Number.isFinite(v) && v > 0 && v <= 20) setSlippage(Math.round(v * 100));
                }} />%
              </label>
            </div>
          </div>
          <label className="set-row toggle">
            <span>{t("Approve only the exact amount each time")}</span>
            <input type="checkbox" checked={!unlimited} onChange={(e) => setUnlimited(!e.target.checked)} />
          </label>
          {side === "sell" && (
            <label className="set-row toggle">
              <span>{t("Receive ETH instead of WETH")}</span>
              <input type="checkbox" checked={receiveEth} onChange={(e) => setReceiveEth(e.target.checked)} />
            </label>
          )}
        </div>
      )}

      <div className="field">
        <div className="field-top">
          <span>{t("You pay")}</span>
          {b && (
            <button type="button" className="link-btn" onClick={setMax}>
              {t("Balance ")}{side === "buy" ? eth(Number(b.eth + b.weth) / 1e18, 5) : `${units(b.token, m.decimals)} ${m.symbol}`}
            </button>
          )}
        </div>
        <div className="field-in">
          <input inputMode="decimal" autoComplete="off" placeholder="0.0" value={amount} aria-label={t("Amount in {0}", symIn)}
            onChange={(e) => setAmount(e.target.value.replace(",", ".").replace(/[^0-9.]/g, ""))} />
          <span className="unit">{symIn}</span>
        </div>
        <div className="chips">
          {side === "buy"
            ? BUY_CHIPS.map((c) => <button key={c} type="button" className="chip" onClick={() => setAmount(c)}>{c}</button>)
            : [25, 50, 75, 100].map((p) => <button key={p} type="button" className="chip" onClick={() => setPct(p)} disabled={!b || b.token === 0n}>{p}%</button>)}
        </div>
      </div>

      <div className="receive">
        <span>{t("You receive")}</span>
        <strong>{quoting ? <Spinner small /> : q ? `${units(q.expectedOut, side === "buy" ? m.decimals : 18)} ${symOut}` : "–"}</strong>
      </div>

      {q && (
        <dl className="details">
          <div><dt>{t("Minimum after slippage")}</dt><dd>{units(q.minimumOut, side === "buy" ? m.decimals : 18)} {symOut}</dd></div>
          <div><dt>{t("Price impact")}</dt><dd className={q.priceImpactBps != null && q.priceImpactBps > 500 ? "down" : ""}>{q.priceImpactBps == null ? "–" : `${fmtPct(q.priceImpactBps / 100, 2)}`}</dd></div>
          <div><dt>{t("Fee")}</dt><dd>{units(q.fee, q.feeInQuote ? 18 : m.decimals, 6)} {q.feeInQuote ? "ETH" : m.symbol}</dd></div>
          <div><dt>{t("Route")}</dt><dd>{venue === "pool" ? t("Ammora pool") : t("Ammora bonding curve")}</dd></div>
        </dl>
      )}
      {q?.graduates && (
        <p className="note note-gold">{t("This buy fills the curve. ")}{q.refund > 0n && <>{t("The curve only needs part of your amount; {0} comes back to you.", eth(Number(q.refund) / 1e18, 6))} </>}{t("After it, anyone can graduate the token into its pool.")}</p>
      )}
      {slippage > 500 && <p className="note note-red">{t("Your slippage limit is {0}%. A trade can fill at a price that much worse than the quote.", slippage / 100)}</p>}
      {q && q.priceImpactBps != null && q.priceImpactBps > 1500 && <p className="note note-red">{t("This trade moves the price by {0}%.", (q.priceImpactBps / 100).toFixed(0))} {venue === "curve" ? t("Curves start thin, so early buys move the price a lot.") : t("Consider a smaller amount.")}</p>}
      {qErr && <p className="error-text" role="alert">{qErr}</p>}

      <button type="button" className={`btn btn-block btn-lg ${side === "sell" ? "btn-sell" : "btn-primary"}`} disabled={cta.disabled} onClick={cta.action}>{cta.text}</button>
      {plan && plan.steps.length > 1 && <p className="fine">{plan.steps.map((s) => s.label).join(t(", then "))}.</p>}
      {account && b && b.eth < 2n * 10n ** 14n && side === "buy" && (
        <p className="fine">{t("Low on test ETH? Get some from the ")}<ExtLink href={FAUCETS[0]!.url}>{t("Nodit faucet")}</ExtLink> {t("or the ")}<ExtLink href={FAUCETS[1]!.url}>{t("Alchemy faucet")}</ExtLink>.</p>
      )}
    </section>
  );
}

/* -------------------------------- graduation ------------------------------- */

function Graduation({ m, graduated }: { m: Market; graduated: boolean }) {
  const { account, openPicker } = useWallet();
  const { start } = useTx();
  const { refreshOne } = useData();
  const raised = Number(formatEther(BigInt(m.quoteReserve)));
  const target = Number(formatEther(BigInt(m.migrationQuoteThreshold)));
  return (
    <section className="panel grad">
      <h2>{m.status === 3 ? t("Graduated") : m.status === 2 ? t("Ready to graduate") : t("Bonding curve")}</h2>
      <Tiles value={m.progress} graduated={graduated} count={12} size="lg" />
      {m.status === 1 && (
        <p>
          {t("{0} raised of {1}.", eth(raised, 4), eth(target, 3))}{t(" When the curve reaches its target, its ETH and the reserved tokens move into an Ammora pool and that liquidity is locked.")}</p>
      )}
      {m.status === 2 && (
        <>
          <p>{t("The curve is full. Graduation is a public step: anyone can send it, and it creates the token's Ammora pool.")}</p>
          <button type="button" className="btn btn-gold btn-block" onClick={() => account ? void start(t("Graduate {0}", m.symbol), [migrateStep(m)], { onDone: async () => { await refreshOne(m.curve); return <p>{t("{0} now trades in its Ammora pool.", m.symbol)}</p>; } }) : openPicker(true)}>
            {t("Graduate {0}", m.symbol)}
          </button>
        </>
      )}
      {m.status === 3 && (
        <p>{t("This token trades in its Ammora pool ")}<Addr a={m.canonicalPool} />{t(". The pool's starting liquidity is locked.")}</p>
      )}
    </section>
  );
}

function Position({ m }: { m: Market }) {
  const { account } = useWallet();
  const { b } = useBalances(m.token);
  if (!account || !b || b.token === 0n) return null;
  const tokens = Number(formatUnits(b.token, m.decimals));
  const share = Number(b.token) / Number(BigInt(m.totalSupply) || 1n);
  return (
    <section className="panel pos">
      <h2>{t("Your position")}</h2>
      <dl className="details">
        <div><dt>{t("Holding")}</dt><dd>{compact(tokens)} {m.symbol}</dd></div>
        <div><dt>{t("Worth about")}</dt><dd>{eth(tokens * m.price, 5)}</dd></div>
        <div><dt>{t("Share of supply")}</dt><dd>{fmtPct(share * 100, share < 0.001 ? 4 : 2)}</dd></div>
      </dl>
    </section>
  );
}

/* ---------------------------------- trades --------------------------------- */

function Trades({ m, rows, head, headTime }: { m: Market; rows: ReturnType<typeof useData>["swaps"][string]; head: number; headTime: number }) {
  const [limit, setLimit] = useState(25);
  const { account } = useWallet();
  const [mine, setMine] = useState(false);
  const me = account?.toLowerCase();
  const list = useMemo(() => [...rows].reverse().filter((r) => !mine || r[2].toLowerCase() === me), [rows, mine, me]);
  const firstHead = useRef(head);
  if (list.length === 0 && !mine) {
    return <Empty title={t("No trades yet")}>{t("The first buy sets the opening price on the curve.")}</Empty>;
  }
  return (
    <>
      {account && <div className="tabs-row" style={{ marginTop: 8 }}><span /><label className="toggle-line"><input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> {t("Only my trades")}</label></div>}
      {list.length === 0 ? <Empty title={t("You have not traded this token yet")} /> : null}
      <div className="table-wrap">
        <table className="table stack">
          <thead><tr><th>{t("Type")}</th><th>{t("ETH")}</th><th>{m.symbol}</th><th>{t("Price")}</th><th>{t("Where")}</th><th>{t("Trader")}</th><th>{t("When")}</th></tr></thead>
          <tbody>
            {list.slice(0, limit).map((r, i) => (
              <tr key={`${r[6]}-${r[8] ?? i}`} className={`${me && r[2].toLowerCase() === me ? "mine" : ""}${r[0] > firstHead.current ? " fresh" : ""}`}>
                <td className={r[1] === 0 ? "up" : "down"}>{r[1] === 0 ? t("Buy") : t("Sell")}</td>
                <td>{units(r[3], 18, 5)}</td>
                <td>{units(r[4], m.decimals)}</td>
                <td>{compact(priceFromSqrt(r[5], m.decimals), 3)}</td>
                <td><span className={r[7] === 1 ? "venue venue-pool" : "venue"}>{r[7] === 1 ? t("Pool") : t("Curve")}</span></td>
                <td><Who a={r[2]} me={me} /></td>
                <td><a href={`https://sepolia-explorer.giwa.io/tx/${r[6]}`} target="_blank" rel="noreferrer">{ago(blockToTime(r[0], head, headTime))}</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {list.length > limit && <div className="center"><button type="button" className="btn btn-ghost btn-sm" onClick={() => setLimit((l) => l + 50)}>{t("Show older trades")}</button></div>}
    </>
  );
}

function TopTraders({ m, rows }: { m: Market; rows: ReturnType<typeof useData>["swaps"][string] }) {
  const { account } = useWallet();
  const me = account?.toLowerCase();
  const list = useMemo(() => {
    const by = new Map<string, { addr: string; bought: number; sold: number; tokens: bigint; trades: number }>();
    for (const r of rows) {
      const k = r[2].toLowerCase();
      const e = by.get(k) ?? { addr: r[2], bought: 0, sold: 0, tokens: 0n, trades: 0 };
      const ethAmt = Number(formatEther(BigInt(r[3])));
      if (r[1] === 0) { e.bought += ethAmt; e.tokens += BigInt(r[4]); } else { e.sold += ethAmt; e.tokens -= BigInt(r[4]); }
      e.trades++;
      by.set(k, e);
    }
    return [...by.values()].sort((a, b) => b.bought + b.sold - (a.bought + a.sold)).slice(0, 25);
  }, [rows]);
  const maxVol = Math.max(...list.map((x) => x.bought + x.sold), 1e-18);
  if (!list.length) return <Empty title={t("No traders yet")}>{t("The first buyer shows up here.")}</Empty>;
  return (
    <div className="table-wrap">
      <table className="table stack">
        <thead><tr><th>{t("Wallet")}</th><th>{t("Bought")}</th><th>{t("Sold")}</th><th>{t("Net {0} traded", m.symbol)}</th><th>{t("Trades")}</th><th>{t("Share of volume")}</th></tr></thead>
        <tbody>
          {list.map((x) => (
            <tr key={x.addr} className={me && x.addr.toLowerCase() === me ? "mine" : ""}>
              <td><Who a={x.addr} me={me} /></td>
              <td className="up">{eth(x.bought, 5)}</td>
              <td className="down">{eth(x.sold, 5)}</td>
              <td>{x.tokens > 0n ? units(x.tokens, m.decimals) : "0"}</td>
              <td>{x.trades}</td>
              <td><div className="bar-share" title={t("{0}% of the top wallet", (((x.bought + x.sold) / maxVol) * 100).toFixed(0))}><i style={{ width: `${((x.bought + x.sold) / maxVol) * 100}%` }} /></div></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="fine">{t("Counted from curve and pool trades. Tokens sent between wallets are not trades, so they show in Holders instead.")}</p>
    </div>
  );
}

const LEVEL_ICON: Record<Level, string> = { good: "✓", warn: "!", bad: "!", info: "i" };

function AlertBox({ m }: { m: Market }) {
  const { alerts, add, remove } = useAlerts();
  const [dir, setDir] = useState<"above" | "below">("above");
  const [price, setPrice] = useState("");
  const mine = alerts.filter((a) => a.token === m.token.toLowerCase());
  const p = Number(price.replace(",", "."));
  const valid = Number.isFinite(p) && p > 0;
  const perm = notifyState();
  return (
    <section className="panel alert-box">
      <h2>{t("Alerts")}</h2>
      <form className="alert-form" onSubmit={(e) => { e.preventDefault(); if (valid) { void add({ token: m.token, symbol: m.symbol, kind: dir, price: p }); setPrice(""); } }}>
        <select value={dir} onChange={(e) => setDir(e.target.value as "above" | "below")} aria-label={t("Alert direction")}>
          <option value="above">{t("Price goes above")}</option>
          <option value="below">{t("Price goes below")}</option>
        </select>
        <input inputMode="decimal" placeholder={new Intl.NumberFormat(LOCALE, { maximumSignificantDigits: 3 }).format(m.price)} value={price} onChange={(e) => setPrice(e.target.value)} aria-label={t("Alert price in ETH")} />
        <button type="submit" className="btn btn-ghost btn-sm" disabled={!valid}>{t("Add")}</button>
      </form>
      {m.status < 2 && !mine.some((a) => a.kind === "graduated") && (
        <button type="button" className="link-btn" onClick={() => void add({ token: m.token, symbol: m.symbol, kind: "graduated" })}>{t("Tell me when it graduates")}</button>
      )}
      {mine.length > 0 && (
        <ul className="alert-list">
          {mine.map((a) => (
            <li key={a.id}>
              <span>{a.kind === "graduated" ? t("When it graduates") : a.kind === "above" ? t("Above {0} ETH", compact(a.price!, 4)) : t("Below {0} ETH", compact(a.price!, 4))}</span>
              <button type="button" className="icon-btn" aria-label={t("Remove alert")} onClick={() => remove(a.id)}>×</button>
            </li>
          ))}
        </ul>
      )}
      <p className="fine">{perm === "granted" ? t("Alerts fire while Ondol is open in a tab or as the installed app.") : perm === "denied" ? t("Notifications are blocked in this browser, so alerts show inside Ondol only.") : t("Alerts fire while Ondol is open. Your browser may ask to allow notifications.")}</p>
    </section>
  );
}

function TrustCard({ m, rows }: { m: Market; rows: ReturnType<typeof useData>["swaps"][string] }) {
  const { holders, markets } = useData();
  const checks = useMemo(() => trustChecks(m, rows, holders, markets), [m, rows, holders, markets]);
  const sum = trustSummary(checks);
  return (
    <section className={`panel trust trust-${sum.level}`} aria-labelledby="trust-h">
      <div className="trust-head">
        <h2 id="trust-h">{t("Before you buy")}</h2>
        <span className={`badge trust-badge-${sum.level}`}>
          {sum.bad ? t("{0} red flags", sum.bad) : sum.warn ? t("{0} things to watch", sum.warn) : t("No red flags")}
        </span>
      </div>
      <ul className="trust-list">
        {checks.map((c) => (
          <li key={c.id} className={`tc tc-${c.level}`}>
            <span className="tc-ico" aria-hidden="true">{LEVEL_ICON[c.level]}</span>
            <span><b>{c.title}</b><span>{c.detail}</span></span>
          </li>
        ))}
      </ul>
      <p className="fine">{t("Read from the chain. These checks show how the token behaves so far; they do not make any token safe.")}</p>
    </section>
  );
}

function HolderList({ m }: { m: Market }) {
  const { holders } = useData();
  const { account } = useWallet();
  const me = account?.toLowerCase();
  const [limit, setLimit] = useState(25);
  const supply = BigInt(m.totalSupply) || 1n;
  const list = useMemo(() => {
    const bal = holders[m.token.toLowerCase()] ?? {};
    return Object.entries(bal).map(([a, v]) => ({ a, v: BigInt(v) })).filter((x) => x.v > 0n).sort((x, y) => (y.v > x.v ? 1 : y.v < x.v ? -1 : 0));
  }, [holders, m.token]);
  const curve = m.curve.toLowerCase();
  const pool = m.canonicalPool.toLowerCase();
  const creator = m.creator.toLowerCase();
  const pct = (v: bigint) => Number((v * 1_000_000n) / supply) / 10_000;
  const people = list.filter((x) => x.a !== curve && x.a !== pool);
  const top10 = people.slice(0, 10).reduce((s, x) => s + pct(x.v), 0);
  if (!list.length) return <Empty title={t("No holders yet")}>{t("Holders appear after the first buy.")}</Empty>;
  return (
    <>
      <div className="holder-sum">
        <div><b>{people.length}</b><span>{t("wallets hold {0}", m.symbol)}</span></div>
        <div><b>{fmtPct(top10, 1)}</b><span>{t("held by the top 10 wallets")}</span></div>
        {top10 > 50 && <p className="warn-line">{t("The top 10 wallets hold more than half of the supply outside the curve and pool. A few sellers can move the price a lot.")}</p>}
      </div>
      <div className="table-wrap">
        <table className="table stack">
          <thead><tr><th>#</th><th>{t("Wallet")}</th><th>{m.symbol}</th><th>{t("Share of supply")}</th></tr></thead>
          <tbody>
            {list.slice(0, limit).map((x, i) => {
              const label = x.a === curve ? t("Bonding curve") : x.a === pool ? t("Ammora pool") : x.a === creator ? t("Creator") : null;
              const p = pct(x.v);
              return (
                <tr key={x.a} className={me === x.a ? "mine" : ""}>
                  <td className="muted">{i + 1}</td>
                  <td>{x.a === curve || x.a === pool ? <span className="addr"><span className="badge badge-soft">{label}</span> <Addr a={x.a} /></span> : <><Who a={x.a} me={me} />{label && <span className="badge badge-soft">{label}</span>}</>}</td>
                  <td>{units(x.v, m.decimals)}</td>
                  <td><div className="share-cell"><span>{p < 0.01 ? `<${fmtPct(0.01)}` : fmtPct(p, 2)}</span><div className="bar-share"><i style={{ width: `${Math.min(100, p)}%` }} /></div></div></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {list.length > limit && <div className="center"><button type="button" className="btn btn-ghost btn-sm" onClick={() => setLimit((l) => l + 50)}>{t("Show more holders")}</button></div>}
      <p className="fine">{t("Read from every token transfer on GIWA. Tokens still for sale sit in the bonding curve; after graduation they sit in the Ammora pool.")}</p>
    </>
  );
}

function About({ m }: { m: Market }) {
  return (
    <div className="about-token">
      {m.meta.description ? <p className="desc">{m.meta.description}</p> : <p className="muted">{t("The creator did not add a description.")}</p>}
      <dl className="details">
        <div><dt>{t("Token")}</dt><dd><Addr a={m.token} /></dd></div>
        <div><dt>{t("Bonding curve")}</dt><dd><Addr a={m.curve} /></dd></div>
        {m.status === 3 && <div><dt>{t("Ammora pool")}</dt><dd><Addr a={m.canonicalPool} /></dd></div>}
        <div><dt>{t("Created in")}</dt><dd><Addr a={m.tx} kind="tx" /></dd></div>
        <div><dt>{t("Ammora Config")}</dt><dd>#{m.configId}</dd></div>
        <div><dt>{t("Curve trading fee")}</dt><dd>{fmtPct(m.feeBps / 100, 2)}</dd></div>
        <div><dt>{t("Decimals")}</dt><dd>{m.decimals}</dd></div>
        <div><dt>{t("Total supply")}</dt><dd>{units(m.totalSupply, m.decimals)}</dd></div>
        <div><dt>{t("Creator")}</dt><dd><Who a={m.creator} /></dd></div>
      </dl>
    </div>
  );
}
