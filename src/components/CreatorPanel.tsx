import { useMemo, useState } from "react";
import { formatEther } from "viem";
import { useData, type Market } from "../lib/data";
import { t } from "../lib/i18n";
import { eth } from "../lib/format";
import { href } from "../lib/router";
import { PROTOCOL_FEE_SHARE_BPS } from "../lib/constants";
import { Tiles, TokenAvatar } from "../ui";
import ShareCard from "./ShareCard";

/** One row per token the wallet launched: reach, volume, fees it earned and the way to graduation. */
export default function CreatorPanel({ mine }: { mine: Market[] }) {
  const { swaps } = useData();
  const [sharing, setSharing] = useState<Market | null>(null);
  const rows = useMemo(() => mine.map((m) => {
    const list = swaps[m.key] ?? [];
    let curveVol = 0, poolVol = 0;
    for (const r of list) { const v = Number(formatEther(BigInt(r[3]))); if (r[7] === 1) poolVol += v; else curveVol += v; }
    // Curve fee goes to the creator after Ammora's share. Pool fees are shared with liquidity, so they are not estimated here.
    const earned = curveVol * (m.feeBps / 10_000) * (1 - PROTOCOL_FEE_SHARE_BPS / 10_000);
    const target = Number(formatEther(BigInt(m.migrationQuoteThreshold)));
    const raised = Number(formatEther(BigInt(m.quoteReserve)));
    return { m, curveVol, poolVol, earned, left: Math.max(0, target - raised) };
  }), [mine, swaps]);
  const total = rows.reduce((s, r) => s + r.earned, 0);
  return (
    <>
      <p className="muted creator-sum">{t("Your launches earned about {0} in curve fees so far.", eth(total, 5))}</p>
      <div className="creator-list">
        {rows.map(({ m, curveVol, poolVol, earned, left }) => (
          <article key={m.key} className="panel creator-row">
            <a className="tok-cell" href={href.token(m.token)}>
              <TokenAvatar seed={m.token} image={m.meta.image} symbol={m.symbol} size={40} />
              <span className="cr-name"><b>{m.name}</b><span className="muted">{m.symbol}</span></span>
            </a>
            <div className="cr-progress">
              <Tiles value={m.progress} graduated={m.status >= 2} size="sm" />
              <span className="fine">{m.status === 3 ? t("Graduated, trading in its pool") : m.status === 2 ? t("Full: anyone can graduate it now") : t("{0} more to graduate", eth(left, 4))}</span>
            </div>
            <dl className="cr-nums">
              <div><dt>{t("Holders")}</dt><dd>{m.holders}</dd></div>
              <div><dt>{t("Traders")}</dt><dd>{m.traders}</dd></div>
              <div><dt>{t("Volume")}</dt><dd>{eth(curveVol + poolVol, 4)}</dd></div>
              <div><dt>{t("Curve fees earned")}</dt><dd>{eth(earned, 5)}</dd></div>
            </dl>
            <div className="cr-actions">
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSharing(m)}>{t("Share")}</button>
              <a className="btn btn-ghost btn-sm" href={href.token(m.token)}>{t("Open")}</a>
            </div>
          </article>
        ))}
      </div>
      <p className="fine">{t("Fee figures are estimates from trade volume. The amount you can claim is shown above and comes from the Ammora fee vault.")}</p>
      {sharing && <ShareCard m={sharing} open onClose={() => setSharing(null)} />}
    </>
  );
}
