import { t } from "../lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { erc20Abi, formatUnits } from "viem";
import { feeVault, claimableFees } from "../lib/fees";
import { useWallet } from "../lib/wallet";
import { useData, type Market } from "../lib/data";
import { useTx } from "../lib/tx";
import { publicClient } from "../lib/chain";
import { MULTICALL3, WETH } from "../lib/constants";
import { compact, eth } from "../lib/format";
import { unwrapStep, type Step } from "../lib/steps";
import { href } from "../lib/router";
import { Empty, Spinner, Tiles, TokenAvatar } from "../ui";
import { TokenCard } from "./Explore";


export default function Portfolio() {
  const { account, openPicker } = useWallet();
  const { markets, ready, head, swaps } = useData();
  const { start } = useTx();
  const [bals, setBals] = useState<Map<string, bigint> | null>(null);
  const [weth, setWeth] = useState<bigint | null>(null);
  const [fees, setFees] = useState<bigint | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!account || !ready) return;
    let live = true;
    (async () => {
      const list = markets;
      const res = await publicClient.multicall({
        multicallAddress: MULTICALL3,
        allowFailure: true,
        contracts: list.map((m) => ({ address: m.token, abi: erc20Abi, functionName: "balanceOf", args: [account] }) as const),
      });
      const map = new Map<string, bigint>();
      res.forEach((r, i) => { if (r.status === "success" && (r.result as bigint) > 0n) map.set(list[i]!.key, r.result as bigint); });
      const [w, owed] = await Promise.all([
        publicClient.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
        claimableFees(account),
      ]);
      if (!live) return;
      setBals(map); setWeth(w); setFees(owed);
    })().catch(() => { if (live) setBals(new Map()); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account, ready, markets.length, head, tick]);

  // Average cost per token from this wallet's own curve and pool trades.
  const pnl = useMemo(() => {
    const out = new Map<string, { qty: number; cost: number; realized: number; spent: number }>();
    if (!account) return out;
    const me = account.toLowerCase();
    for (const m of markets) {
      const rows = swaps[m.key];
      if (!rows) continue;
      let qty = 0, cost = 0, realized = 0, spent = 0;
      for (const r of rows) {
        if (r[2].toLowerCase() !== me) continue;
        const e = Number(formatUnits(BigInt(r[3]), 18));
        const q = Number(formatUnits(BigInt(r[4]), m.decimals));
        if (r[1] === 0) { qty += q; cost += e; spent += e; }
        else if (qty > 0) { const sold = Math.min(q, qty); const avg = cost / qty; cost -= avg * sold; realized += e - avg * sold; qty -= sold; }
      }
      if (spent > 0) out.set(m.key, { qty, cost, realized, spent });
    }
    return out;
  }, [account, markets, swaps]);

  const holdings = useMemo(() => {
    if (!bals) return [];
    return markets
      .filter((m) => bals.has(m.key))
      .map((m) => {
        const amount = bals.get(m.key)!;
        const held = Number(formatUnits(amount, m.decimals));
        const value = held * m.price;
        const p = pnl.get(m.key);
        const costHeld = p && p.qty > 0 ? (p.cost / p.qty) * Math.min(held, p.qty) : null;
        const unreal = costHeld != null ? held * m.price - costHeld : null;
        return { m, amount, value, costHeld, unreal, realized: p?.realized ?? 0 };
      })
      .sort((a, b) => b.value - a.value);
  }, [bals, markets, pnl]);
  const totalPnl = useMemo(() => {
    let r = 0, u = 0;
    for (const v of pnl.values()) r += v.realized;
    for (const h of holdings) u += h.unreal ?? 0;
    return r + u;
  }, [pnl, holdings]);
  const mine = useMemo(() => (account ? markets.filter((m) => m.creator.toLowerCase() === account.toLowerCase()) : []), [markets, account]);
  const total = holdings.reduce((s, h) => s + h.value, 0);

  if (!account) {
    return (
      <div className="page">
        <Empty title={t("Connect a wallet to see your portfolio")} action={<button type="button" className="btn btn-primary" onClick={() => openPicker(true)}>{t("Connect wallet")}</button>}>
          {t("Your Ondol tokens, the tokens you created and the trading fees you can claim show up here.")}</Empty>
      </div>
    );
  }

  const claim = async () => {
    const vault = await feeVault();
    const { buildClaimFeeVaultFor } = await import("@ammora-protocol/sdk");
    const tx = buildClaimFeeVaultFor(WETH, account, account);
    const steps: Step[] = [
      { kind: "claim", label: t("Claim trading fees"), send: (w, acc) => w.sendTransaction({ account: acc, chain: w.chain, to: vault, data: tx.data }) },
    ];
    let before = 0n;
    steps[0]!.after = async () => { /* noop: balance read below */ };
    before = await publicClient.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [account] });
    steps.push(unwrapStep(async () => {
      const now = await publicClient.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [account] });
      return now > before ? now - before : 0n;
    }));
    await start(t("Claim trading fees"), steps, { onDone: () => { setTick((t) => t + 1); return <p>{t("Your fees are in your wallet as ETH.")}</p>; } });
  };

  const unwrapAll = () => start(t("Unwrap WETH"), [unwrapStep(async () => publicClient.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [account] }))], { onDone: () => { setTick((t) => t + 1); } });

  return (
    <div className="page portfolio">
      <div className="page-head"><div><h1>{t("Portfolio")}</h1><p>{t("Your Ondol tokens, what they cost you, the fees your launches earned and wrapped ETH waiting to come back.")}</p></div><div className="ph-actions"><a className="btn btn-ghost btn-sm" href={href.watchlist}>{t("Watchlist")}</a><a className="btn btn-ghost btn-sm" href={href.user(account)}>{t("Public profile")}</a></div></div>
      <div className="pf-top">
        <div className="panel pf-card">
          <span className="stat-label">{t("Ondol tokens, estimated value")}</span>
          <span className="pf-big">{bals ? eth(total, 5) : <Spinner small />}</span>
          {bals && <span className="muted">{holdings.length === 1 ? t("1 token held") : t("{0} tokens held", holdings.length)}</span>}
        </div>
        <div className="panel pf-card">
          <span className="stat-label">{t("Profit and loss on Ondol trades")}</span>
          <span className={`pf-big ${totalPnl > 0 ? "up" : totalPnl < 0 ? "down" : ""}`}>{bals ? `${totalPnl > 0 ? "+" : ""}${eth(totalPnl, 5)}` : <Spinner small />}</span>
          <span className="muted">{t("Realized and open, from your curve and pool trades")}</span>
        </div>
        <div className="panel pf-card">
          <span className="stat-label">{t("Trading fees to claim")}</span>
          <span className="pf-big">{fees === null ? <Spinner small /> : eth(Number(fees) / 1e18, 6)}</span>
          <button type="button" className="btn btn-primary btn-sm" disabled={!fees} onClick={() => void claim()}>{t("Claim as ETH")}</button>
        </div>
        <div className="panel pf-card">
          <span className="stat-label">{t("Wrapped ETH")}</span>
          <span className="pf-big">{weth === null ? <Spinner small /> : eth(Number(weth) / 1e18, 6)}</span>
          <button type="button" className="btn btn-ghost btn-sm" disabled={!weth} onClick={() => void unwrapAll()}>{t("Unwrap to ETH")}</button>
        </div>
      </div>

      <section>
        <h2 className="section-title">{t("Holdings")}</h2>
        {!bals ? <div className="center pad"><Spinner /></div> : holdings.length === 0 ? (
          <Empty title={t("You do not hold any Ondol tokens yet")} action={<a className="btn btn-primary" href={href.explore}>{t("Explore tokens")}</a>} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th>{t("Token")}</th><th>{t("Amount")}</th><th>{t("Value")}</th><th>{t("Cost")}</th><th>{t("Open P&L")}</th><th>{t("Progress")}</th></tr></thead>
              <tbody>
                {holdings.map(({ m, amount, value, costHeld, unreal }) => (
                  <tr key={m.key}>
                    <td><a className="cell-token" href={href.token(m.token)}><TokenAvatar seed={m.token} image={m.meta.image} symbol={m.symbol} size={28} /> <span>{m.name}</span> <span className="muted">{m.symbol}</span></a></td>
                    <td>{compact(Number(formatUnits(amount, m.decimals)))}</td>
                    <td>{eth(value, 5)}</td>
                    <td>{costHeld == null ? <span className="muted">{t("Received")}</span> : eth(costHeld, 5)}</td>
                    <td className={unreal == null ? "muted" : unreal >= 0 ? "up" : "down"}>{unreal == null ? "–" : `${unreal >= 0 ? "+" : ""}${eth(unreal, 5)}${costHeld ? ` (${((unreal / costHeld) * 100).toFixed(1)}%)` : ""}`}</td>
                    <td><Tiles value={m.progress} graduated={m.status >= 2} size="sm" count={10} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2 className="section-title">{t("Created by you")}</h2>
        {mine.length === 0 ? (
          <Empty title={t("You have not launched a token yet")} action={<a className="btn btn-primary" href={href.create}>{t("Create a token")}</a>} />
        ) : (
          <div className="grid">{mine.map((m: Market) => <TokenCard key={m.key} m={m} />)}</div>
        )}
      </section>
    </div>
  );
}
