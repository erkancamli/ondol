import { t } from "../lib/i18n";
import { useMemo, useState } from "react";
import { useData } from "../lib/data";
import { useWallet } from "../lib/wallet";
import { walletStats, type WalletStats } from "../lib/stats";
import { eth } from "../lib/format";
import { Empty, Spinner, TokenAvatar, Who } from "../ui";

const WINDOWS = [
  { k: "24h", label: t("24 hours"), blocks: 86_400 },
  { k: "7d", label: t("7 days"), blocks: 7 * 86_400 },
  { k: "all", label: t("All time"), blocks: 0 },
] as const;

export default function Leaderboard() {
  const { ready, markets, swaps, head } = useData();
  const { account } = useWallet();
  const me = account?.toLowerCase() ?? null;
  const [board, setBoard] = useState<"traders" | "creators">("traders");
  const [win, setWin] = useState<(typeof WINDOWS)[number]["k"]>("7d");
  const since = useMemo(() => {
    const w = WINDOWS.find((x) => x.k === win)!;
    return w.blocks ? Math.max(0, head - w.blocks) : 0;
  }, [win, head]);
  const all = useMemo(() => [...walletStats(markets, swaps, since).values()], [markets, swaps, since]);
  const list = useMemo(() => {
    const xs = board === "traders"
      ? all.filter((s) => s.trades > 0).sort((a, b) => b.volume - a.volume)
      : all.filter((s) => s.created > 0).sort((a, b) => b.creatorVolume - a.creatorVolume || b.graduated - a.graduated || b.created - a.created);
    return xs;
  }, [all, board]);
  const myRank = me ? list.findIndex((s) => s.addr === me) : -1;
  const [limit, setLimit] = useState(50);
  const top = list.slice(0, Math.min(limit, 100));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{t("Leaderboard")}</h1>
          <p>{t("The most active wallets on Ammora's GIWA launch factory, counted from every curve and pool trade on chain.")}</p>
        </div>
      </div>
      <div className="tabs-row lb-controls">
        <div className="tabs" role="tablist" aria-label={t("Board")}>
          <button type="button" role="tab" aria-selected={board === "traders"} className={board === "traders" ? "tab active" : "tab"} onClick={() => setBoard("traders")}>{t("Traders")}</button>
          <button type="button" role="tab" aria-selected={board === "creators"} className={board === "creators" ? "tab active" : "tab"} onClick={() => setBoard("creators")}>{t("Creators")}</button>
        </div>
        <div className="seg-view seg-text" role="group" aria-label={t("Time window")}>
          {WINDOWS.map((w) => <button key={w.k} type="button" className={win === w.k ? "on" : ""} aria-pressed={win === w.k} onClick={() => setWin(w.k)}>{w.label}</button>)}
        </div>
      </div>

      {me && myRank >= 0 && <p className="lb-you">{board === "traders" ? t("You are #{0} of {1} traders in this window.", myRank + 1, list.length) : t("You are #{0} of {1} creators in this window.", myRank + 1, list.length)}</p>}

      {!ready ? <div className="center pad"><Spinner /></div> : top.length === 0 ? (
        <Empty title={(board === "traders" ? t("No traders in this window") : t("No creators in this window"))}>{t("Pick a longer window to see more wallets.")}</Empty>
      ) : (
        <section className="panel">
          {top.length >= 3 && <Podium list={top.slice(0, 3)} board={board} me={me} />}
          <div className="table-wrap">
            <table className="table lb-table stack">
              <thead>
                {board === "traders"
                  ? <tr><th>#</th><th>{t("Wallet")}</th><th>{t("Volume")}</th><th>{t("Bought")}</th><th>{t("Sold")}</th><th>{t("Trades")}</th><th>{t("Tokens")}</th></tr>
                  : <tr><th>#</th><th>{t("Creator")}</th><th>{t("Volume on their tokens")}</th><th>{t("Launched")}</th><th>{t("Graduated")}</th></tr>}
              </thead>
              <tbody>
                {top.map((s, i) => (
                  <tr key={s.addr} className={me === s.addr ? "mine" : ""}>
                    <td className="rank">{i + 1}</td>
                    <td><Who a={s.addr} me={me} /></td>
                    {board === "traders" ? (
                      <>
                        <td><b>{eth(s.volume, 4)}</b></td>
                        <td className="up">{eth(s.bought, 4)}</td>
                        <td className="down">{eth(s.sold, 4)}</td>
                        <td>{s.trades}</td>
                        <td>{s.tokensTraded}</td>
                      </>
                    ) : (
                      <>
                        <td><b>{eth(s.creatorVolume, 4)}</b></td>
                        <td>{s.created}</td>
                        <td>{s.graduated}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {top.length < Math.min(list.length, 100) && <div className="center"><button type="button" className="btn btn-ghost btn-sm" onClick={() => setLimit(100)}>{t("Show the top 100")}</button></div>}
          <p className="fine">{t("Testnet ETH has no value; this board shows activity, not profit.")}</p>
        </section>
      )}
    </div>
  );
}

function Podium({ list, board, me }: { list: WalletStats[]; board: "traders" | "creators"; me: string | null }) {
  const order = [list[1]!, list[0]!, list[2]!];
  const place = [2, 1, 3];
  return (
    <div className="podium" aria-hidden="true">
      {order.map((s, i) => (
        <a key={s.addr} href={`#/u/${s.addr}`} className={`pod pod-${place[i]}${me === s.addr ? " mine" : ""}`}>
          <TokenAvatar seed={s.addr} symbol={s.addr.slice(2, 4)} size={place[i] === 1 ? 52 : 42} />
          <span className="pod-place">{place[i]}</span>
          <span className="pod-addr">{me === s.addr ? t("You") : `${s.addr.slice(0, 6)}…${s.addr.slice(-4)}`}</span>
          <b>{eth(board === "traders" ? s.volume : s.creatorVolume, 3)}</b>
          <span className="pod-sub">{board === "traders" ? t("{0} trades", s.trades) : t("{0} launched, {1} graduated", s.created, s.graduated)}</span>
        </a>
      ))}
    </div>
  );
}
