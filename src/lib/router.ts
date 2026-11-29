import { useEffect, useState } from "react";

export type Route =
  | { name: "explore" }
  | { name: "token"; id: string }
  | { name: "create" }
  | { name: "portfolio" }
  | { name: "about" }
  | { name: "activity" }
  | { name: "watchlist" }
  | { name: "user"; id: string }
  | { name: "leaderboard" };

export function parseHash(h: string): Route {
  const p = h.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (p[0] === "t" && p[1]) return { name: "token", id: p[1] };
  if (p[0] === "create") return { name: "create" };
  if (p[0] === "portfolio") return { name: "portfolio" };
  if (p[0] === "about") return { name: "about" };
  if (p[0] === "activity") return { name: "activity" };
  if (p[0] === "watchlist") return { name: "watchlist" };
  if (p[0] === "u" && p[1] && /^0x[0-9a-fA-F]{40}$/.test(p[1])) return { name: "user", id: p[1] };
  if (p[0] === "leaderboard") return { name: "leaderboard" };
  return { name: "explore" };
}

export const href = {
  explore: "#/",
  token: (t: string) => `#/t/${t}`,
  create: "#/create",
  portfolio: "#/portfolio",
  about: "#/about",
  activity: "#/activity",
  watchlist: "#/watchlist",
  user: (a: string) => `#/u/${a}`,
  leaderboard: "#/leaderboard",
};

export function navigate(to: string) {
  window.location.hash = to.replace(/^#/, "");
}

export function useRoute(): Route {
  const [r, setR] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const on = () => {
      setR(parseHash(window.location.hash));
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return r;
}
