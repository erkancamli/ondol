import { useEffect, useState } from "react";

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
let deferred: PromptEvent | null = null;
const subs = new Set<() => void>();
const ping = () => subs.forEach((f) => f());

export function registerApp() {
  if (!import.meta.env.PROD || import.meta.env.VITE_ONDOL_LITE === "1" || !("serviceWorker" in navigator)) return;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e as PromptEvent; ping(); });
  window.addEventListener("appinstalled", () => { deferred = null; ping(); });
  window.addEventListener("load", () => { navigator.serviceWorker.register("./sw.js", { scope: "./" }).catch(() => {}); });
}

/** The browser's install offer, when it has one; null otherwise (already installed, iOS, or unsupported). */
export function useInstall() {
  const [, set] = useState(0);
  useEffect(() => {
    const f = () => set((x) => x + 1);
    subs.add(f);
    return () => { subs.delete(f); };
  }, []);
  if (!deferred) return null;
  return async () => {
    const d = deferred;
    if (!d) return;
    await d.prompt();
    await d.userChoice.catch(() => null);
    deferred = null;
    ping();
  };
}
