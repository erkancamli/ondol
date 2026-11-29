/*
 * Price and graduation alerts. They live in this browser and fire while Ondol is open
 * (in any tab or as the installed app): a toast, plus a system notification if allowed.
 * Ondol has no server, so it cannot notify a closed browser.
 */
import { useEffect, useRef } from "react";
import { usePref } from "./prefs";
import { useData, type Market } from "./data";
import { useTx } from "./tx";
import { t } from "./i18n";
import { compact } from "./format";

export type Alert = { id: string; token: string; symbol: string; kind: "above" | "below" | "graduated"; price?: number; created: number };
const KEY = "ondol.alerts";

export function useAlerts() {
  const [alerts, setAlerts] = usePref<Alert[]>(KEY, []);
  const add = async (a: Omit<Alert, "id" | "created">) => {
    await askPermission();
    setAlerts((l) => [...l, { ...a, token: a.token.toLowerCase(), id: Math.random().toString(36).slice(2), created: Date.now() }].slice(-50));
  };
  const remove = (id: string) => setAlerts((l) => l.filter((x) => x.id !== id));
  return { alerts, add, remove };
}

export function notifyState(): "granted" | "denied" | "default" | "unsupported" {
  return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}

async function askPermission() {
  if (typeof Notification === "undefined" || Notification.permission !== "default") return;
  try { await Notification.requestPermission(); } catch { /* ignore */ }
}

function fire(title: string, body: string, url: string) {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    const n = new Notification(title, { body, icon: "./icons/icon-192.png", tag: url });
    n.onclick = () => { window.focus(); window.location.hash = url; n.close(); };
  } catch { /* some browsers only allow notifications from the service worker */ }
}

/** Watches markets and fires matching alerts once. Mount once in the app shell. */
export function AlertWatcher() {
  const { markets, byToken } = useData();
  const { alerts, remove } = useAlerts();
  const { toast } = useTx();
  const [watchGrad] = usePref<boolean>("ondol.alerts.watchGrad", true);
  const [watch] = usePref<string[]>("ondol.watch", []);
  const seenStatus = useRef(new Map<string, number>());

  useEffect(() => {
    for (const a of alerts) {
      const m: Market | undefined = byToken.get(a.token);
      if (!m) continue;
      const hit = a.kind === "graduated" ? m.status >= 2 : a.kind === "above" ? m.price >= (a.price ?? Infinity) : m.price <= (a.price ?? -Infinity);
      if (!hit) continue;
      const text = a.kind === "graduated"
        ? t("{0} filled its curve and is graduating.", m.symbol)
        : a.kind === "above" ? t("{0} is above {1} ETH.", m.symbol, compact(a.price!, 4)) : t("{0} is below {1} ETH.", m.symbol, compact(a.price!, 4));
      toast({ kind: "info", text });
      fire("Ondol", text, `#/t/${m.token}`);
      remove(a.id);
    }
    // Starred tokens: a heads up when one graduates, without setting an alert.
    if (watchGrad) {
      for (const tok of watch) {
        const m = byToken.get(tok);
        if (!m) continue;
        const prev = seenStatus.current.get(tok);
        seenStatus.current.set(tok, m.status);
        if (prev !== undefined && prev < 2 && m.status >= 2) {
          const text = t("{0} from your watchlist filled its curve.", m.symbol);
          toast({ kind: "info", text });
          fire("Ondol", text, `#/t/${m.token}`);
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markets]);
  return null;
}
