import { DECIMAL, LOCALE, t } from "./i18n";
import { formatUnits } from "viem";
import type { Launch, SwapRow } from "./indexer";
import { BLOCK_TIME_S } from "./constants";

const Q64 = 2 ** 64;

/** ETH per whole token from a Q64.64 sqrt price (quote raw per base raw = (sqrtP / 2^64)^2). */
export function priceFromSqrt(sqrt: string | bigint, baseDecimals: number): number {
  const s = Number(BigInt(sqrt)) / Q64;
  return s * s * 10 ** (baseDecimals - 18);
}

export function launchPrice(l: Launch, swaps?: SwapRow[]): number {
  if (l.status === 1 || l.status === 2) return priceFromSqrt(l.sqrtPrice, l.decimals);
  if (l.poolSqrtPrice && l.poolSqrtPrice !== "0") return priceFromSqrt(l.poolSqrtPrice, l.decimals);
  const last = swaps?.[swaps.length - 1];
  return last ? priceFromSqrt(last[5], l.decimals) : priceFromSqrt(l.sqrtPrice, l.decimals);
}

export function marketCapEth(l: Launch, price: number): number {
  return price * Number(formatUnits(BigInt(l.totalSupply), l.decimals));
}

export function progressOf(l: Launch): number {
  if (l.status >= 2) return 1;
  const t = BigInt(l.migrationQuoteThreshold);
  if (t === 0n) return 0;
  const p = Number((BigInt(l.quoteReserve) * 10_000n) / t) / 10_000;
  return Math.max(0, Math.min(1, p));
}

const nf = (max: number, min = 0) => new Intl.NumberFormat(LOCALE, { maximumFractionDigits: max, minimumFractionDigits: min });
const compactNf = new Intl.NumberFormat(LOCALE, { notation: "compact", maximumFractionDigits: 2 });
const dec = (s: string) => (DECIMAL === "." ? s : s.replace(".", DECIMAL));

/** Compact number for display: 1.2K, 3.4M, small values with significant digits. */
export function compact(n: number, digits = 3): string {
  if (!Number.isFinite(n)) return "–";
  if (n === 0) return "0";
  const a = Math.abs(n);
  if (a >= 1e4 && LOCALE !== "en-US") return compactNf.format(n);
  if (a >= 1e9) return `${nf(2).format(n / 1e9)}B`;
  if (a >= 1e6) return `${nf(2).format(n / 1e6)}M`;
  if (a >= 1e4) return `${nf(1).format(n / 1e3)}K`;
  if (a >= 1) return nf(2).format(n);
  if (a >= 1e-4) return dec(n.toPrecision(digits).replace(/\.?0+$/, ""));
  // Very small prices: 0.0₆42 style subscript zeros, as most trading UIs do.
  const exp = Math.floor(Math.log10(a));
  const zeros = -exp - 1;
  const sig = Math.round((a / 10 ** exp) * 10 ** (digits - 1)).toString().replace(/0+$/, "");
  const sub = String(zeros).split("").map((d) => "₀₁₂₃₄₅₆₇₈₉"[Number(d)]).join("");
  return `${n < 0 ? "-" : ""}0${DECIMAL}0${sub}${sig}`;
}

export function eth(n: number, digits = 4): string {
  if (!Number.isFinite(n)) return "–";
  if (n === 0) return "0 ETH";
  const a = Math.abs(n);
  if (a < 0.0001) return `${compact(n, 3)} ETH`;
  return `${nf(a < 1 ? digits : 3).format(n)} ETH`;
}

export function units(raw: bigint | string, decimals: number, maxFrac = 4): string {
  const v = Number(formatUnits(BigInt(raw), decimals));
  if (v !== 0 && Math.abs(v) < 10 ** -maxFrac) return compact(v, 3);
  if (Math.abs(v) >= 1e4) return compact(v);
  return nf(maxFrac).format(v);
}

export function short(a?: string, n = 4): string {
  if (!a) return "";
  return `${a.slice(0, 2 + n)}…${a.slice(-n)}`;
}

export function blockToTime(block: number, refBlock: number, refTime: number): number {
  return refTime - (refBlock - block) * BLOCK_TIME_S;
}

export function ago(tsSec: number, now = Date.now() / 1000): string {
  const d = Math.max(0, now - tsSec);
  if (d < 60) return t("{0}s ago", Math.floor(d));
  if (d < 3600) return t("{0}m ago", Math.floor(d / 60));
  if (d < 86400) return t("{0}h ago", Math.floor(d / 3600));
  return t("{0}d ago", Math.floor(d / 86400));
}

/** Decimal string → bigint with the token's precision, rejecting malformed input. */
export function parseAmount(s: string, decimals: number): bigint | null {
  const t = s.trim().replace(",", ".");
  if (!/^\d*\.?\d*$/.test(t) || t === "" || t === ".") return null;
  const [w = "0", f = ""] = t.split(".");
  if (f.length > decimals) return null;
  return BigInt(w || "0") * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
}

export function trimDecimal(s: string, maxFrac = 6): string {
  if (!s.includes(".")) return s;
  const [w, f] = s.split(".");
  const t = f!.slice(0, maxFrac).replace(/0+$/, "");
  return t ? `${w}.${t}` : w!;
}

export function pctChange(x: number | null): string {
  if (x == null || !Number.isFinite(x)) return "–";
  const v = x * 100;
  const a = Math.abs(v);
  if (a < 0.01) return "0%";
  const s = a >= 1000 ? compact(a) : a >= 100 ? a.toFixed(0) : a.toFixed(2);
  return `${v > 0 ? "+" : "−"}${s}%`;
}

/** A percentage in the reader's language: 5.7% in English, %5,7 in Turkish. `n` is already in percent. */
export function fmtPct(n: number, digits = 2): string {
  return new Intl.NumberFormat(LOCALE, { style: "percent", maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(n / 100);
}

/** A plain number with the reader's decimal mark. */
export function num(n: number, digits = 2): string {
  return n.toLocaleString(LOCALE, { maximumFractionDigits: digits });
}
