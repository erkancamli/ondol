import { LOCALE, t } from "../lib/i18n";
import { useMemo, useRef, useState } from "react";
import { formatEther } from "viem";
import type { Market } from "../lib/data";
import type { SwapRow } from "../lib/indexer";
import { blockToTime, compact, pctChange, priceFromSqrt } from "../lib/format";
import { usePref } from "../lib/prefs";
import { useWallet } from "../lib/wallet";

const INTERVALS: Array<{ id: string; label: string; secs: number }> = [
  { id: "auto", label: t("Auto"), secs: 0 },
  { id: "1m", label: "1m", secs: 60 },
  { id: "5m", label: "5m", secs: 300 },
  { id: "15m", label: "15m", secs: 900 },
  { id: "1h", label: "1h", secs: 3600 },
  { id: "4h", label: "4h", secs: 14_400 },
];
const MAX_CANDLES = 600;

type Range = "1h" | "24h" | "7d" | "all";
const RANGES: Array<{ id: Range; label: string; secs: number; bucket: number }> = [
  { id: "1h", label: "1H", secs: 3600, bucket: 60 },
  { id: "24h", label: "24H", secs: 86_400, bucket: 900 },
  { id: "7d", label: "7D", secs: 7 * 86_400, bucket: 7200 },
  { id: "all", label: t("All"), secs: Infinity, bucket: 0 },
];

const W = 760;
const H = 300;
const VOL_H = 46;
const PAD = { l: 8, r: 66, t: 14, b: 24 };

type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };

export default function PriceChart({ m, rows, head, headTime }: { m: Market; rows: SwapRow[]; head: number; headTime: number }) {
  const [range, setRange] = useState<Range>("all");
  const [mode, setMode] = usePref<"candles" | "line">("ondol.chart", "candles");
  const [hover, setHover] = useState<number | null>(null);
  const [interval, setIntervalPref] = usePref<string>("ondol.interval", "auto");
  const { account } = useWallet();
  const me = account?.toLowerCase();
  const svg = useRef<SVGSVGElement>(null);

  const { candles, points, gradT, mine, bucket } = useMemo(() => {
    const now = headTime || Date.now() / 1000;
    const pts = rows.map((r) => ({ t: blockToTime(r[0], head, headTime), p: priceFromSqrt(r[5], m.decimals), v: Number(formatEther(BigInt(r[3]))) }));
    const spec = RANGES.find((x) => x.id === range)!;
    const from = Number.isFinite(spec.secs) ? now - spec.secs : (pts[0]?.t ?? m.createdAt) - 1;
    const first = pts[0]?.t ?? m.createdAt;
    const span = Math.max(60, now - Math.max(from, Math.min(first, now - 60)));
    const chosen = INTERVALS.find((x) => x.id === interval)?.secs ?? 0;
    // A chosen interval is used unless it would draw too many candles for this range.
    const auto = spec.bucket || Math.max(60, Math.ceil(span / 70 / 60) * 60);
    const bucket = chosen ? Math.max(chosen, Math.ceil(span / MAX_CANDLES / 60) * 60) : auto;
    const start = Math.floor(Math.max(from, first - bucket) / bucket) * bucket;
    const cs: Candle[] = [];
    let prev = pts.filter((x) => x.t < start).at(-1)?.p ?? pts[0]?.p ?? m.price;
    const inRange = pts.filter((x) => x.t >= start);
    let i = 0;
    for (let t = start; t <= now; t += bucket) {
      const c: Candle = { t, o: prev, h: prev, l: prev, c: prev, v: 0 };
      while (i < inRange.length && inRange[i]!.t < t + bucket) {
        const x = inRange[i]!;
        c.h = Math.max(c.h, x.p); c.l = Math.min(c.l, x.p); c.c = x.p; c.v += x.v; i++;
      }
      prev = c.c;
      cs.push(c);
    }
    // Drop leading empty buckets before the first trade in "all".
    const firstTrade = cs.findIndex((c) => c.v > 0);
    const trimmed = range === "all" && firstTrade > 0 ? cs.slice(Math.max(0, firstTrade - 1)) : cs;
    const line = [...pts.filter((x) => x.t >= from).map((x) => ({ t: x.t, p: x.p })), { t: now, p: m.price }];
    if (line.length === 1) line.unshift({ t: Math.max(from, m.createdAt), p: m.price });
    // Graduation: the moment the first pool trade appears.
    const firstPool = rows.findIndex((r) => r[7] === 1);
    const gradT = firstPool > 0 ? pts[firstPool - 1]!.t : firstPool === 0 ? pts[0]!.t : null;
    const mine = me ? rows.map((r, i) => ({ r, x: pts[i]! })).filter(({ r, x }) => r[2].toLowerCase() === me && x.t >= from).map(({ r, x }) => ({ t: x.t, p: x.p, buy: r[1] === 0 })) : [];
    return { candles: trimmed, points: line, gradT, mine, bucket };
  }, [rows, m, head, headTime, range, interval, me]);

  const geo = useMemo(() => {
    const vals = mode === "candles" ? candles.flatMap((c) => [c.h, c.l]) : points.map((p) => p.p);
    if (!vals.length) return null;
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (hi === lo) { hi *= 1.05; lo *= 0.95; }
    const pad = (hi - lo) * 0.1;
    lo = Math.max(0, lo - pad); hi += pad;
    const plotB = H - PAD.b - VOL_H - 6;
    const y = (p: number) => PAD.t + (1 - (p - lo) / (hi - lo || 1)) * (plotB - PAD.t);
    const t0 = mode === "candles" ? candles[0]?.t ?? 0 : points[0]!.t;
    const t1 = mode === "candles" ? (candles.at(-1)?.t ?? 1) + 1 : points.at(-1)!.t;
    const x = (t: number) => PAD.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - PAD.l - PAD.r);
    const vmax = Math.max(...candles.map((c) => c.v), 1e-18);
    return { y, x, lo, hi, plotB, t0, t1, vmax, ticks: [lo + (hi - lo) * 0.1, (lo + hi) / 2, hi - (hi - lo) * 0.1] };
  }, [candles, points, mode]);

  const last = m.price;
  const firstP = mode === "candles" ? candles[0]?.o ?? last : points[0]?.p ?? last;
  const delta = firstP ? last / firstP - 1 : 0;
  const hc = hover != null && mode === "candles" ? candles[hover] : null;
  const hp = hover != null && mode === "line" ? points[hover] : null;
  const cw = geo && candles.length ? Math.max(1.5, Math.min(12, ((W - PAD.l - PAD.r) / candles.length) * 0.7)) : 4;

  const onMove = (e: React.PointerEvent) => {
    if (!geo || !svg.current) return;
    const r = svg.current.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const xs = mode === "candles" ? candles.map((c) => geo.x(c.t)) : points.map((p) => geo.x(p.t));
    let best = 0, bd = Infinity;
    xs.forEach((v, i) => { const d = Math.abs(v - px); if (d < bd) { bd = d; best = i; } });
    setHover(best);
  };

  return (
    <div className="chart">
      <div className="chart-head">
        <div>
          <span className="chart-price">{compact(hc?.c ?? hp?.p ?? last, 4)} {t("ETH")}</span>
          <span className={`chart-delta ${delta >= 0 ? "up" : "down"}`}>{pctChange(delta)}</span>
          {(hc || hp) && <span className="chart-when">{fmtT((hc?.t ?? hp?.t)!)}</span>}
          {hc && <div className="chart-ohlc"><span>O <b>{compact(hc.o, 3)}</b></span><span>H <b>{compact(hc.h, 3)}</b></span><span>L <b>{compact(hc.l, 3)}</b></span><span>C <b>{compact(hc.c, 3)}</b></span><span>{t("Vol ")}<b>{compact(hc.v, 3)} {t("ETH")}</b></span></div>}
        </div>
        <div className="chart-controls">
          <div className="chips" role="group" aria-label={t("Chart type")}>
            <button type="button" className={mode === "candles" ? "chip on" : "chip"} onClick={() => { setMode("candles"); setHover(null); }}>{t("Candles")}</button>
            <button type="button" className={mode === "line" ? "chip on" : "chip"} onClick={() => { setMode("line"); setHover(null); }}>{t("Line")}</button>
          </div>
          {mode === "candles" && (
            <label className="chip-select">
              <span className="sr-only">{t("Candle size")}</span>
              <select value={interval} onChange={(e) => { setIntervalPref(e.target.value); setHover(null); }} aria-label={t("Candle size")} title={t("Candle size")}>
                {INTERVALS.map((iv) => <option key={iv.id} value={iv.id}>{iv.id === "auto" ? `${iv.label} (${bucketLabel(bucket)})` : iv.label}</option>)}
              </select>
            </label>
          )}
          <div className="chips" role="group" aria-label={t("Chart range")}>
            {RANGES.map((r) => <button key={r.id} type="button" className={range === r.id ? "chip on" : "chip"} onClick={() => { setRange(r.id); setHover(null); }}>{r.label}</button>)}
          </div>
        </div>
      </div>
      {geo && (mode === "line" ? points.length >= 2 : candles.length >= 1) ? (
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="chart-svg" onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label={t("Price of {0} in ETH", m.symbol)}>
          {geo.ticks.map((t, i) => (
            <g key={i}>
              <line x1={PAD.l} x2={W - PAD.r} y1={geo.y(t)} y2={geo.y(t)} className="grid-line" />
              <text x={W - PAD.r + 6} y={geo.y(t) + 4} className="axis">{compact(t, 3)}</text>
            </g>
          ))}
          {candles.map((c, i) => {
            const vh = (c.v / geo.vmax) * VOL_H;
            return c.v > 0 ? <rect key={`v${i}`} x={geo.x(c.t) - cw / 2} width={cw} y={H - PAD.b - vh} height={vh} className={c.c >= c.o ? "vol-up" : "vol-down"} /> : null;
          })}
          {mode === "candles" ? candles.map((c, i) => {
            if (c.v === 0) return null; // quiet buckets carry the price forward but draw nothing
            const up = c.c >= c.o;
            const x = geo.x(c.t);
            const top = geo.y(Math.max(c.o, c.c)), bot = geo.y(Math.min(c.o, c.c));
            return (
              <g key={i} className={up ? "c-up" : "c-down"}>
                <line x1={x} x2={x} y1={geo.y(c.h)} y2={geo.y(c.l)} strokeWidth={1} />
                <rect x={x - cw / 2} width={cw} y={top} height={Math.max(1, bot - top)} rx={cw > 4 ? 1 : 0} />
              </g>
            );
          }) : (() => {
            let d = `M${geo.x(points[0]!.t)},${geo.y(points[0]!.p)}`;
            for (let i = 1; i < points.length; i++) d += ` H${geo.x(points[i]!.t)} V${geo.y(points[i]!.p)}`;
            return (
              <>
                <path d={`${d} V${geo.plotB} H${geo.x(points[0]!.t)} Z`} className={`chart-area ${delta >= 0 ? "up" : "down"}`} />
                <path d={d} className={`chart-line ${delta >= 0 ? "up" : "down"}`} />
              </>
            );
          })()}
          {gradT != null && gradT >= geo.t0 && gradT <= geo.t1 && (
            <g className="grad-mark">
              <line x1={geo.x(gradT)} x2={geo.x(gradT)} y1={PAD.t} y2={geo.plotB} />
              <text x={geo.x(gradT) + 5} y={PAD.t + 11}>{t("Graduated")}</text>
            </g>
          )}
          {mine.filter((x) => x.t >= geo.t0 && x.t <= geo.t1 + 1).map((x, i) => {
            const cx = geo.x(x.t), cy = geo.y(x.p);
            return x.buy
              ? <path key={`m${i}`} className="my-buy" d={`M${cx},${cy + 6} l5,8 h-10 z`}><title>{t("Your buy")}</title></path>
              : <path key={`m${i}`} className="my-sell" d={`M${cx},${cy - 6} l5,-8 h-10 z`}><title>{t("Your sell")}</title></path>;
          })}
          {(hc || hp) && (
            <g>
              <line x1={geo.x((hc?.t ?? hp?.t)!)} x2={geo.x((hc?.t ?? hp?.t)!)} y1={PAD.t} y2={H - PAD.b} className="cross" />
              {hp && <circle cx={geo.x(hp.t)} cy={geo.y(hp.p)} r={4} className="cross-dot" />}
            </g>
          )}
          <text x={PAD.l} y={H - 6} className="axis">{fmtT(geo.t0)}</text>
          <text x={W - PAD.r} y={H - 6} className="axis" textAnchor="end">{fmtT(geo.t1)}</text>
        </svg>
      ) : (
        <div className="chart-empty">{t("No trades in this range yet.")}</div>
      )}
    </div>
  );
}

function bucketLabel(secs: number) {
  return secs >= 3600 ? `${Math.round(secs / 3600)}h` : `${Math.round(secs / 60)}m`;
}

function fmtT(t: number) {
  return new Date(t * 1000).toLocaleString(LOCALE, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
