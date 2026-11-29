/*
 * Tiny translation layer. English text is the key; Turkish and Korean dictionaries map it.
 * The dictionary loads before the app modules, so text built at import time is translated too.
 * Switching language reloads the page.
 */
export type Lang = "en" | "tr" | "ko";
export const LANGS: Array<{ id: Lang; label: string; short: string }> = [
  { id: "en", label: "English", short: "EN" },
  { id: "tr", label: "Türkçe", short: "TR" },
  { id: "ko", label: "한국어", short: "KO" },
];
const KEY = "ondol.lang";

function detect(): Lang {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "en" || saved === "tr" || saved === "ko") return saved;
  } catch { /* private mode */ }
  const nav = (typeof navigator !== "undefined" ? navigator.languages?.[0] ?? navigator.language : "en").toLowerCase();
  if (nav.startsWith("tr")) return "tr";
  if (nav.startsWith("ko")) return "ko";
  return "en";
}

export const lang: Lang = detect();
/** Number and date formatting follows the language. */
export const LOCALE = lang === "tr" ? "tr-TR" : lang === "ko" ? "ko-KR" : "en-US";
export const DECIMAL = (1.5).toLocaleString(LOCALE).charAt(1);
let dict: Record<string, string> = {};

export async function loadLang() {
  if (typeof document !== "undefined") document.documentElement.lang = lang;
  if (lang === "tr") dict = (await import("./locales/tr")).default;
  else if (lang === "ko") dict = (await import("./locales/ko")).default;
}

export function setLang(l: Lang) {
  try { localStorage.setItem(KEY, l); } catch { /* ignore */ }
  window.location.reload();
}

/** Translate `s`; `{0}`, `{1}`… are filled from args. Unknown text falls back to English. */
export function t(s: string, ...args: Array<string | number | bigint | null | undefined>): string {
  let out = dict[s] ?? s;
  if (args.length) out = out.replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? ""));
  // English plurals: "1 tokens" reads wrong; the other languages do not inflect for number.
  if (lang === "en") out = out.replace(/(^|[^\d.,])1 (token|trade|trader|wallet|holder|creator|link)s\b/g, "$11 $2");
  return out;
}
