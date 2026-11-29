import { useMemo, useRef, useState } from "react";
import type { Market } from "../lib/data";
import type { SwapRow } from "../lib/indexer";
import { blockToTime, compact, pctChange, priceFromSqrt } from "../lib/format";

type Range = "1h" | "24h" | "7d" | "all";
const RANGES: Array<{ id: Range; label: string; secs: number }> = [
  { id: "1h", label: "1H", secs: 3600 },
  { id: "24h", label: "24H", secs: 86_400 },
  { id: "7d", label: "7D", secs: 7 * 86_400 },
  { id: "all", label: "All", secs: Infinity },
];

const W = 720;
const H = 260;
const PAD = { l: 8, r: 64, t: 16, b: 26 };

export default function PriceChart({ m, rows, head, headTime }: { m: Market; rows: SwapRow[]; head: number; headTime: number }) {
  const [range, setRange] = useState<Range>("all");
  const [hover, setHover] = useState<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const series = useMemo(() => {
    const now = headTime || Date.now() / 1000;
    const pts: Array<{ t: number; p: number; buy: boolean }> = [];
    // A token without trades still draws a flat line from its launch.
    if (!rows.length) pts.push({ t: m.createdAt, p: m.price, buy: true });
    for (const r of rows) pts.push({ t: blockToTime(r[0], head, headTime), p: priceFromSqrt(r[5], m.decimals), buy: r[1] === 0 });
    pts.push({ t: now, p: m.price, buy: true });
    const span = RANGES.find((x) => x.id === range)!.secs;
    const from = Number.isFinite(span) ? now - span : -Infinity;
    const inside = pts.filter((x) => x.t >= from);
    const before = [...pts].reverse().find((x) => x.t < from);
    if (before) inside.unshift({ ...before, t: from });
    return inside;
  }, [rows, m, head, headTime, range]);

  const geo = useMemo(() => {
    if (series.length < 2) return null;
    const t0 = series[0]!.t, t1 = series[series.length - 1]!.t || t0 + 1;
    let lo = Math.min(...series.map((s) => s.p)), hi = Math.max(...series.map((s) => s.p));
    if (hi === lo) { hi *= 1.05; lo *= 0.95; }
    const padY = (hi - lo) * 0.12;
    lo = Math.max(0, lo - padY); hi += padY;
    const x = (t: number) => PAD.l + ((t - t0) / Math.max(1, t1 - t0)) * (W - PAD.l - PAD.r);
    const y = (p: number) => PAD.t + (1 - (p - lo) / (hi - lo || 1)) * (H - PAD.t - PAD.b);
    // Step line: price holds until the next trade moves it.
    let d = `M${x(series[0]!.t)},${y(series[0]!.p)}`;
    for (let i = 1; i < series.length; i++) d += ` H${x(series[i]!.t)} V${y(series[i]!.p)}`;
    const area = `${d} V${H - PAD.b} H${x(series[0]!.t)} Z`;
    const ticks = [lo, (lo + hi) / 2, hi];
    return { x, y, d, area, ticks, t0, t1 };
  }, [series]);

  const first = series[0]?.p ?? 0;
  const last = series[series.length - 1]?.p ?? 0;
  const delta = first ? last / first - 1 : 0;
  const hp = hover != null ? series[hover] : null;

  const onMove = (e: React.PointerEvent) => {
    if (!geo || !svg.current) return;
    const r = svg.current.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 0, bd = Infinity;
    series.forEach((s, i) => { const dd = Math.abs(geo.x(s.t) - px); if (dd < bd) { bd = dd; best = i; } });
    setHover(best);
  };

  return (
    <div className="chart">
      <div className="chart-head">
        <div>
          <span className="chart-price">{compact(hp?.p ?? last, 4)} ETH</span>
          <span className={`chart-delta ${delta >= 0 ? "up" : "down"}`}>{pctChange(delta)}</span>
          {hp && <span className="chart-when">{new Date(hp.t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>}
        </div>
        <div className="chips" role="group" aria-label="Chart range">
          {RANGES.map((r) => <button key={r.id} type="button" className={range === r.id ? "chip on" : "chip"} onClick={() => setRange(r.id)}>{r.label}</button>)}
        </div>
      </div>
      {geo ? (
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="chart-svg" onPointerMove={onMove} onPointerLeave={() => setHover(null)} role="img" aria-label={`Price of ${m.symbol} in ETH`}>
          {geo.ticks.map((t, i) => (
            <g key={i}>
              <line x1={PAD.l} x2={W - PAD.r} y1={geo.y(t)} y2={geo.y(t)} className="grid-line" />
              <text x={W - PAD.r + 6} y={geo.y(t) + 4} className="axis">{compact(t, 3)}</text>
            </g>
          ))}
          <path d={geo.area} className={`chart-area ${delta >= 0 ? "up" : "down"}`} />
          <path d={geo.d} className={`chart-line ${delta >= 0 ? "up" : "down"}`} />
          {series.slice(1, -1).length < 120 && series.slice(1, -1).map((s, i) => (
            <circle key={i} cx={geo.x(s.t)} cy={geo.y(s.p)} r={2.2} className={s.buy ? "dot-buy" : "dot-sell"} />
          ))}
          {hp && (
            <g>
              <line x1={geo.x(hp.t)} x2={geo.x(hp.t)} y1={PAD.t} y2={H - PAD.b} className="cross" />
              <circle cx={geo.x(hp.t)} cy={geo.y(hp.p)} r={4} className="cross-dot" />
            </g>
          )}
          <text x={PAD.l} y={H - 6} className="axis">{fmtT(geo.t0)}</text>
          <text x={W - PAD.r} y={H - 6} className="axis" textAnchor="end">{fmtT(geo.t1)}</text>
        </svg>
      ) : (
        <div className="chart-empty">Not enough trades in this range to draw a chart.</div>
      )}
    </div>
  );
}

function fmtT(t: number) {
  return new Date(t * 1000).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
