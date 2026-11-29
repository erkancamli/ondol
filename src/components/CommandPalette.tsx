import { t } from "../lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { useData } from "../lib/data";
import { eth, pctChange } from "../lib/format";
import { href, navigate } from "../lib/router";
import { Icon, SearchIcon, TokenAvatar } from "../ui";

type Item = { key: string; to: string; kind: "token" | "page"; label: string; sub?: string; right?: string; image?: string; seed?: string };

const PAGES: Item[] = [
  { key: "p-create", to: href.create, kind: "page", label: t("Create a token") },
  { key: "p-live", to: href.activity, kind: "page", label: t("Live trades") },
  { key: "p-watch", to: href.watchlist, kind: "page", label: t("Watchlist") },
  { key: "p-portfolio", to: href.portfolio, kind: "page", label: t("Portfolio") },
  { key: "p-leaders", to: href.leaderboard, kind: "page", label: t("Leaderboard") },
  { key: "p-about", to: href.about, kind: "page", label: t("How it works") },
];

export default function CommandPalette({ onClose }: { onClose: () => void }) {
  const { markets } = useData();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => { input.current?.focus(); }, []);

  const items = useMemo(() => {
    const n = q.trim().toLowerCase();
    const score = (name: string, sym: string, token: string) => {
      if (!n) return 1;
      if (token.toLowerCase() === n) return 100;
      if (sym.toLowerCase() === n) return 90;
      if (sym.toLowerCase().startsWith(n)) return 70;
      if (name.toLowerCase().startsWith(n)) return 60;
      if (name.toLowerCase().includes(n) || sym.toLowerCase().includes(n)) return 40;
      if (n.length > 6 && token.toLowerCase().includes(n)) return 30;
      return 0;
    };
    const tokens = markets
      .map((m) => ({ m, s: score(m.name, m.symbol, m.token) + (n ? 0 : m.vol24h * 1000) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s || b.m.vol24h - a.m.vol24h || b.m.block - a.m.block)
      .slice(0, 8)
      .map(({ m }): Item => ({ key: m.key, to: href.token(m.token), kind: "token", label: m.name, sub: m.symbol, right: `${eth(m.mcap, 3)}   ${pctChange(m.change24h)}`, image: m.meta.image, seed: m.token }));
    const pages = PAGES.filter((p) => !n || p.label.toLowerCase().includes(n));
    const wallet: Item[] = /^0x[0-9a-f]{40}$/.test(n) && !tokens.some((t) => t.seed?.toLowerCase() === n)
      ? [{ key: `u-${n}`, to: href.user(n), kind: "page", label: t("Open wallet profile"), sub: `${n.slice(0, 6)}…${n.slice(-4)}` }]
      : [];
    return [...wallet, ...tokens, ...pages];
  }, [q, markets]);

  useEffect(() => { setSel(0); }, [q]);
  useEffect(() => {
    listRef.current?.querySelector(".palette-item.sel")?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const go = (it?: Item) => { if (!it) return; navigate(it.to); onClose(); };

  return (
    <div className="palette-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label={t("Search")}>
        <div className="palette-in">
          <SearchIcon />
          <input
            ref={input}
            value={q}
            placeholder={t("Search tokens, tickers, addresses or pages")}
            aria-label={t("Search")}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
              else if (e.key === "Enter") { e.preventDefault(); go(items[sel]); }
              else if (e.key === "Escape") onClose();
            }}
          />
        </div>
        <div className="palette-list" ref={listRef} role="listbox">
          {items.length === 0 && <div className="palette-group">{t("Nothing matches “{0}”.", q)}</div>}
          {items.map((it, i) => (
            <div key={it.key}>
              {(i === 0 || items[i - 1]!.kind !== it.kind) && <div className="palette-group">{it.kind === "token" ? (q ? t("Tokens") : t("Most traded today")) : t("Pages")}</div>}
              <a
                href={it.to}
                role="option"
                aria-selected={i === sel}
                className={`palette-item${i === sel ? " sel" : ""}`}
                onMouseEnter={() => setSel(i)}
                onClick={(e) => { e.preventDefault(); go(it); }}
              >
                {it.kind === "token" ? <TokenAvatar seed={it.seed!} image={it.image} symbol={it.sub ?? ""} size={28} /> : <span className="icon-btn"><Icon.explore /></span>}
                <span className="nm">{it.label}{it.sub && <span>{it.sub}</span>}</span>
                {it.right && <span className="rt">{it.right}</span>}
              </a>
            </div>
          ))}
        </div>
        <div className="palette-foot"><span><kbd>↑</kbd> <kbd>↓</kbd> {t("to move")}</span><span><kbd>{t("Enter")}</kbd> {t("to open")}</span><span><kbd>{t("Esc")}</kbd> {t("to close")}</span></div>
      </div>
    </div>
  );
}
