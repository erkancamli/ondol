import { t } from "./lib/i18n";
import { useEffect, useId, useState, type ReactNode } from "react";
import { explorerAddress, explorerTx } from "./lib/chain";
import { short } from "./lib/format";

/* --------------------------------- tiles ---------------------------------- */

/** The bonding progress drawn as a course of roof tiles (giwa) being laid. */
export function Tiles({ value, count = 12, graduated = false, size = "md", label }: { value: number; count?: number; graduated?: boolean; size?: "sm" | "md" | "lg"; label?: string }) {
  const id = useId();
  const w = size === "lg" ? 26 : size === "sm" ? 12 : 17;
  const h = Math.round(w * 0.82);
  const gap = size === "lg" ? 4 : 2;
  const filled = graduated ? count : value * count;
  const width = count * w + (count - 1) * gap;
  const pct = Math.round((graduated ? 1 : value) * 100);
  return (
    <svg
      className={`tiles tiles-${size}${graduated ? " is-graduated" : ""}`}
      viewBox={`0 0 ${width} ${h}`}
      width={width}
      height={h}
      role="img"
      aria-label={label ?? (graduated ? t("Graduated") : t("{0}% of the way to graduation", pct))}
    >
      <defs>
        <clipPath id={`${id}-c`}>
          {Array.from({ length: count }, (_, i) => (
            <path key={i} d={tilePath(i * (w + gap), w, h)} />
          ))}
        </clipPath>
      </defs>
      {Array.from({ length: count }, (_, i) => (
        <path key={i} d={tilePath(i * (w + gap), w, h)} className="tile-empty" />
      ))}
      <rect clipPath={`url(#${id}-c)`} x={0} y={0} height={h} width={fillWidth(filled, count, w, gap)} className="tile-fill" />
    </svg>
  );
}

function fillWidth(filled: number, count: number, w: number, gap: number) {
  const f = Math.max(0, Math.min(count, filled));
  const whole = Math.floor(f);
  return whole * (w + gap) + (f - whole) * w;
}

/** A convex roof tile end seen from the eaves: flat top, round belly. */
function tilePath(x: number, w: number, h: number) {
  const r = w / 2;
  const top = h - r;
  return `M${x},0 H${x + w} V${top} A${r},${r} 0 0 1 ${x},${top} Z`;
}

/* -------------------------------- avatars --------------------------------- */

const PALETTE = ["#1E5A4C", "#2F6F8F", "#C08A1E", "#8B3A2E", "#4C5A67", "#6A7D3A", "#2A3B47", "#9A6A2F"];

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The generated avatar as data, for drawing it outside React (share card). */
export function avatarSpec(seed: string) {
  const h = hash(seed.toLowerCase());
  const bg = PALETTE[h % PALETTE.length]!;
  const fg = PALETTE[(h >> 3) % PALETTE.length] === bg ? "#F3F1E8" : PALETTE[(h >> 3) % PALETTE.length]!;
  const cells: Array<[number, number]> = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) if ((h >> (r * 3 + c + 6)) & 1) cells.push([c * 12 + 2, r * 12 + 3]);
  return { bg, fg, cells };
}

export function TokenAvatar({ seed, image, symbol, size = 44 }: { seed: string; image?: string; symbol: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  if (image && !broken) {
    return <img className="avatar" src={image} alt="" width={size} height={size} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} style={{ width: size, height: size }} />;
  }
  const h = hash(seed.toLowerCase());
  const bg = PALETTE[h % PALETTE.length]!;
  const fg = PALETTE[(h >> 3) % PALETTE.length] === bg ? "#F3F1E8" : PALETTE[(h >> 3) % PALETTE.length]!;
  const rows = 3;
  const cells = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < 3; c++) {
      const on = (h >> (r * 3 + c + 6)) & 1;
      if (!on) continue;
      const x = c * 12 + 2;
      const y = r * 12 + 3;
      cells.push(<path key={`${r}-${c}`} d={`M${x},${y} h10 v3 a5,5 0 0 1 -10,0 z`} fill={fg} opacity={0.9} />);
    }
  }
  return (
    <svg className="avatar" width={size} height={size} viewBox="0 0 38 38" aria-label={symbol}>
      <rect width="38" height="38" fill={bg} />
      {cells}
    </svg>
  );
}

/* ------------------------------- primitives ------------------------------- */

/** A wallet: links to its Ondol profile, with an explorer shortcut and copy. */
export function Who({ a, me }: { a: string; me?: string | null }) {
  const mine = !!me && a.toLowerCase() === me.toLowerCase();
  return (
    <span className="addr who">
      <a href={`#/u/${a}`} title={t("Open profile")}>{mine ? <span className="badge">{t("You")}</span> : short(a)}</a>
      <a className="icon-btn" href={explorerAddress(a)} target="_blank" rel="noreferrer" aria-label={t("Open in explorer")} title={t("Open in explorer")}><ExtIcon /></a>
    </span>
  );
}

function ExtIcon() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>;
}

export function Addr({ a, kind = "address", label }: { a: string; kind?: "address" | "tx"; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="addr">
      <a href={kind === "tx" ? explorerTx(a) : explorerAddress(a)} target="_blank" rel="noreferrer">{label ?? short(a)}</a>
      <button
        type="button"
        className="icon-btn"
        aria-label={t("Copy")}
        onClick={() => {
          navigator.clipboard?.writeText(a).then(() => {
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }).catch(() => {});
        }}
      >
        {copied ? <Check /> : <CopyIcon />}
      </button>
    </span>
  );
}

export function Modal({ open, onClose, title, children, wide, closable = true }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean; closable?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const on = (e: KeyboardEvent) => { if (e.key === "Escape" && closable) onClose(); };
    window.addEventListener("keydown", on);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", on); document.body.style.overflow = prev; };
  }, [open, onClose, closable]);
  if (!open) return null;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && closable) onClose(); }}>
      <div className={`modal${wide ? " modal-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          {closable && <button type="button" className="icon-btn close" aria-label={t("Close")} onClick={onClose}><X /></button>}
        </div>
        {children}
      </div>
    </div>
  );
}

export function Spinner({ small }: { small?: boolean }) {
  return <span className={`spinner${small ? " spinner-sm" : ""}`} aria-hidden="true" />;
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <Tiles value={0} count={5} size="sm" label="" />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

export function Stat({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="stat">
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {sub && <span className="stat-sub">{sub}</span>}
    </div>
  );
}

/* --------------------------------- icons ---------------------------------- */

export const CopyIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
);
export const Check = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
);
export const X = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
);
export const ExternalIcon = () => (
  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
);
export const SearchIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
);
export const Gear = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z" /></svg>
);

export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" className="logo-mark">
      <rect width="40" height="40" rx="11" fill="var(--accent)" />
      <path d="M6 17.5 C11 18.5 15 14.5 20 10.5 C25 14.5 29 18.5 34 17.5 L34 21 C29 22 25 18.5 20 15 C15 18.5 11 22 6 21 Z" fill="var(--accent-ink)" />
      <rect x="11" y="24.5" width="18" height="6" rx="3" fill="var(--accent-ink)" />
    </svg>
  );
}

/* line icons, 20px grid */
const I = ({ d, size = 18 }: { d: ReactNode; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
export const Icon = {
  explore: () => <I d={<><circle cx="12" cy="12" r="9" /><path d="M15.5 8.5l-2 5-5 2 2-5z" /></>} />,
  activity: () => <I d={<path d="M3 12h4l3-8 4 16 3-8h4" />} />,
  trophy: () => <I d={<><path d="M8 4h8v6a4 4 0 0 1-8 0z" /><path d="M8 6H4.5a3.5 3.5 0 0 0 3.6 4M16 6h3.5a3.5 3.5 0 0 1-3.6 4M12 14v4M8.5 20h7" /></>} />,
  user: () => <I d={<><circle cx="12" cy="8" r="3.6" /><path d="M5 20c1.2-3.6 3.8-5.4 7-5.4s5.8 1.8 7 5.4" /></>} />,
  plus: () => <I d={<path d="M12 5v14M5 12h14" />} />,
  globe: () => <I size={15} d={<><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z" /></>} />,
  download: () => <I size={15} d={<path d="M12 4v11M7 10l5 5 5-5M5 20h14" />} />,
  star: ({ on }: { on?: boolean }) => <svg width="16" height="16" viewBox="0 0 24 24" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" /></svg>,
  starNav: () => <I d={<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" />} />,
  wallet: () => <I d={<><rect x="3" y="6" width="18" height="13" rx="2.5" /><path d="M16 12.5h2M3 9h15" /></>} />,
  book: () => <I d={<><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" /><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20" /></>} />,
  grid: () => <I size={16} d={<><rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" /></>} />,
  list: () => <I size={16} d={<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01" />} />,
  sun: () => <I size={15} d={<><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>} />,
  moon: () => <I size={15} d={<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />} />,
  back: () => <I size={16} d={<path d="M15 18l-6-6 6-6" />} />,
  fire: () => <I size={16} d={<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z" />} />,
  up: () => <I size={12} d={<path d="M6 15l6-6 6 6" />} />,
  down: () => <I size={12} d={<path d="M6 9l6 6 6-6" />} />,
};

export function StarButton({ on, onToggle, label }: { on: boolean; onToggle: () => void; label: string }) {
  return (
    <button
      type="button"
      className={`star${on ? " on" : ""}`}
      aria-pressed={on}
      aria-label={on ? t("Remove {0} from watchlist", label) : t("Add {0} to watchlist", label)}
      title={on ? t("In your watchlist") : t("Add to watchlist")}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); onToggle(); }}
    >
      <Icon.star on={on} />
    </button>
  );
}

/** Tiny price line from the last trades. */
export function Sparkline({ points, width = 240, height = 36 }: { points: number[]; width?: number; height?: number }) {
  if (points.length < 2) return <svg className="spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true"><line x1="0" x2={width} y1={height / 2} y2={height / 2} stroke="var(--line)" strokeDasharray="3 4" /></svg>;
  const lo = Math.min(...points), hi = Math.max(...points);
  const x = (i: number) => (i / (points.length - 1)) * width;
  const y = (v: number) => (hi === lo ? height / 2 : 2 + (1 - (v - lo) / (hi - lo)) * (height - 4));
  const d = points.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const dir = points[points.length - 1]! >= points[0]! ? "up" : "down";
  return (
    <svg className="spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      <path className={`a-${dir}`} d={`${d} L${width},${height} L0,${height} Z`} />
      <path className={`l ${dir}`} d={d} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function ExtLink({ href, children, showHost }: { href: string; children: ReactNode; showHost?: boolean }) {
  let host = "";
  try { host = new URL(href).host; } catch { /* ignore */ }
  return (
    <a className="ext" href={href} target="_blank" rel="noopener noreferrer nofollow" title={href}>
      {children}{showHost && host ? <span className="ext-host">{host}</span> : null} <ExternalIcon />
    </a>
  );
}

export { explorerTx };
