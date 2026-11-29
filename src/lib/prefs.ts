import { useCallback, useEffect, useState } from "react";

const read = <T,>(k: string, d: T): T => {
  try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; }
};
const write = (k: string, v: unknown) => {
  try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage unavailable */ }
  window.dispatchEvent(new CustomEvent("ondol:pref", { detail: k }));
};

/** A small persisted preference shared across components and tabs. */
export function usePref<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [v, setV] = useState<T>(() => read(key, initial));
  useEffect(() => {
    const on = (e: Event) => {
      const k = (e as CustomEvent<string>).detail ?? (e as StorageEvent).key;
      if (k === key) setV(read(key, initial));
    };
    window.addEventListener("ondol:pref", on);
    window.addEventListener("storage", on);
    return () => { window.removeEventListener("ondol:pref", on); window.removeEventListener("storage", on); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const set = useCallback((x: T | ((p: T) => T)) => {
    const next = typeof x === "function" ? (x as (p: T) => T)(read(key, initial)) : x;
    write(key, next);
    setV(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return [v, set];
}

export function useWatchlist() {
  const [list, setList] = usePref<string[]>("ondol.watch", []);
  const has = useCallback((token: string) => list.includes(token.toLowerCase()), [list]);
  const toggle = useCallback((token: string) => {
    const t = token.toLowerCase();
    setList((l) => (l.includes(t) ? l.filter((x) => x !== t) : [t, ...l].slice(0, 200)));
  }, [setList]);
  return { list, has, toggle };
}

export type Theme = "dark" | "light";
export function useTheme(): [Theme, (t: Theme) => void] {
  const [t, setT] = usePref<Theme>("ondol.theme", "dark");
  useEffect(() => { document.documentElement.dataset.theme = t; }, [t]);
  return [t, setT];
}
