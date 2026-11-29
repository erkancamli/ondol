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
      aria-label={label ?? (graduated ? "Graduated" : `${pct}% of the way to graduation`)}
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

export function Addr({ a, kind = "address", label }: { a: string; kind?: "address" | "tx"; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <span className="addr">
      <a href={kind === "tx" ? explorerTx(a) : explorerAddress(a)} target="_blank" rel="noreferrer">{label ?? short(a)}</a>
      <button
        type="button"
        className="icon-btn"
        aria-label="Copy"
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
          {closable && <button type="button" className="icon-btn close" aria-label="Close" onClick={onClose}><X /></button>}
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

export function Logo() {
  return (
    <svg width="30" height="26" viewBox="0 0 30 26" aria-hidden="true" className="logo-mark">
      <path d="M1 9 Q15 -1 29 9 L29 12 L1 12 Z" fill="currentColor" />
      <path d="M3 14 h6 v4 a3 3 0 0 1 -6 0z M12 14 h6 v4 a3 3 0 0 1 -6 0z M21 14 h6 v4 a3 3 0 0 1 -6 0z" fill="var(--green)" />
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
