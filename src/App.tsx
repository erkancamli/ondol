import { LOCALE, t } from "./lib/i18n";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { DataProvider, useData } from "./lib/data";
import { WalletProvider, useWallet } from "./lib/wallet";
import { useInstall } from "./lib/install";
import { AlertWatcher } from "./lib/alerts";
import { lang, LANGS, setLang, type Lang } from "./lib/i18n";
import { TxProvider, useTx } from "./lib/tx";
import { href, useRoute, type Route } from "./lib/router";
import { eth, pctChange, short } from "./lib/format";
import { explorerTx, FAUCETS, publicClient } from "./lib/chain";
import { useTheme, useWatchlist } from "./lib/prefs";
import { Addr, Check, ExtLink, Icon, Logo, Modal, SearchIcon, Spinner, TokenAvatar, X } from "./ui";
import Explore from "./pages/Explore";
import CommandPalette from "./components/CommandPalette";

const TokenPage = lazy(() => import("./pages/Token"));
const Create = lazy(() => import("./pages/Create"));
const Portfolio = lazy(() => import("./pages/Portfolio"));
const About = lazy(() => import("./pages/About"));
const Activity = lazy(() => import("./pages/Activity"));
const Watchlist = lazy(() => import("./pages/Watchlist"));
const Profile = lazy(() => import("./pages/Profile"));
const Leaderboard = lazy(() => import("./pages/Leaderboard"));

export default function App() {
  return (
    <WalletProvider>
      <DataProvider>
        <TxProvider>
          <Shell />
        </TxProvider>
      </DataProvider>
    </WalletProvider>
  );
}

function Shell() {
  const route = useRoute();
  useTheme();
  const [palette, setPalette] = useState(false);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setPalette((p) => !p); }
      else if (e.key === "/" && !/input|textarea/i.test((e.target as HTMLElement)?.tagName ?? "")) { e.preventDefault(); setPalette(true); }
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
  useEffect(() => { setPalette(false); }, [route]);
  return (
    <>
      <a className="skip" href="#main">{t("Skip to content")}</a>
      <div className="app">
        <Sidebar route={route} />
        <div className="main-col">
          <Topbar onSearch={() => setPalette(true)} />
          <NetworkBanner />
          <main id="main" className="main">
            <Suspense fallback={<div className="page center pad"><Spinner /></div>}>
              {route.name === "explore" && <Explore />}
              {route.name === "token" && <TokenPage id={route.id} />}
              {route.name === "create" && <Create />}
              {route.name === "portfolio" && <Portfolio />}
              {route.name === "about" && <About />}
              {route.name === "activity" && <Activity />}
              {route.name === "watchlist" && <Watchlist />}
              {route.name === "user" && <Profile key={route.id} id={route.id} />}
              {route.name === "leaderboard" && <Leaderboard />}
            </Suspense>
          </main>
        </div>
      </div>
      <MobileTabs route={route} />
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      <WalletPicker />
      <RunModal />
      <Toasts />
      <AlertWatcher />
    </>
  );
}

function Sidebar({ route }: { route: Route }) {
  const { markets, head, syncing } = useData();
  const { list } = useWatchlist();
  const [theme, setTheme] = useTheme();
  const trending = useMemo(
    () => [...markets].filter((m) => m.vol24h > 0).sort((a, b) => b.vol24h - a.vol24h).slice(0, 5),
    [markets],
  );
  const nav = [
    { to: href.explore, name: "explore", text: t("Explore"), icon: <Icon.explore /> },
    { to: href.activity, name: "activity", text: t("Live trades"), icon: <Icon.activity /> },
    { to: href.watchlist, name: "watchlist", text: t("Watchlist"), icon: <Icon.starNav />, count: list.length || undefined },
    { to: href.portfolio, name: "portfolio", text: t("Portfolio"), icon: <Icon.wallet /> },
    { to: href.leaderboard, name: "leaderboard", text: t("Leaderboard"), icon: <Icon.trophy /> },
    { to: href.about, name: "about", text: t("How it works"), icon: <Icon.book /> },
  ];
  const { account } = useWallet();
  const install = useInstall();
  const active = route.name === "token" ? "" : route.name === "user" && account && route.id.toLowerCase() === account.toLowerCase() ? "profile" : route.name;
  if (account) nav.splice(4, 0, { to: href.user(account), name: "profile", text: t("Your profile"), icon: <Icon.user /> });
  return (
    <aside className="side" aria-label={t("Main")}>
      <a className="brand" href={href.explore} aria-label={t("Ondol home")}><Logo /><span>ondol</span></a>
      <a className="btn btn-primary side-cta" href={href.create}><Icon.plus /> {t("Create a token")}</a>
      <nav className="side-nav">
        {nav.map((n) => (
          <a key={n.name} href={n.to} className={active === n.name ? "active" : ""} aria-current={active === n.name ? "page" : undefined}>
            {n.icon}<span>{n.text}</span>{n.count ? <span className="count">{n.count}</span> : null}
          </a>
        ))}
      </nav>
      {trending.length > 0 && (
        <>
          <span className="side-label">{t("Trending today")}</span>
          <div className="side-list">
            {trending.map((m) => (
              <a key={m.key} href={href.token(m.token)}>
                <TokenAvatar seed={m.token} image={m.meta.image} symbol={m.symbol} size={22} />
                <span className="nm">{m.symbol}</span>
                <span className={`pc ${m.change24h == null ? "muted" : m.change24h >= 0 ? "up" : "down"}`}>{pctChange(m.change24h)}</span>
              </a>
            ))}
          </div>
        </>
      )}
      <div className="side-foot">
        {install && <button type="button" className="btn btn-ghost btn-sm install-btn" onClick={() => void install()}><Icon.download /> {t("Install Ondol app")}</button>}
        <LangPicker />
        <div className="theme-toggle" role="group" aria-label={t("Theme")}>
          <button type="button" className={theme === "dark" ? "on" : ""} onClick={() => setTheme("dark")}><Icon.moon /> {t("Dark")}</button>
          <button type="button" className={theme === "light" ? "on" : ""} onClick={() => setTheme("light")}><Icon.sun /> {t("Light")}</button>
        </div>
        <span className="net"><i aria-hidden="true" />{syncing ? t("Catching up") : head ? t("GIWA Sepolia, block {0}", head.toLocaleString(LOCALE)) : t("Connecting to GIWA")}</span>
        <div className="side-links">
          <a href="https://ammora.org" target="_blank" rel="noopener noreferrer">{t("Ammora")}</a>
          <a href="https://github.com/erkancamli/ondol" target="_blank" rel="noopener noreferrer">{t("GitHub")}</a>
          <a href="https://faucet.lambda256.io/giwa-sepolia" target="_blank" rel="noopener noreferrer">{t("Faucet")}</a>
        </div>
      </div>
    </aside>
  );
}

function Topbar({ onSearch }: { onSearch: () => void }) {
  const { account, openPicker, wrongChain, switchChain } = useWallet();
  const { head } = useData();
  const [bal, setBal] = useState<bigint | null>(null);
  useEffect(() => {
    if (!account) { setBal(null); return; }
    publicClient.getBalance({ address: account }).then(setBal).catch(() => {});
  }, [account, head]);
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  return (
    <header className="topbar">
      <a className="brand" href={href.explore} aria-label={t("Ondol home")}><Logo size={28} /><span>ondol</span></a>
      <button type="button" className="search-trigger" onClick={onSearch} aria-label={t("Search tokens")}>
        <SearchIcon /><span>{t("Search tokens, tickers, addresses")}</span><kbd>{mac ? "⌘" : t("Ctrl")} K</kbd>
      </button>
      <div className="top-right">
        <LangPicker compact />
        {account ? (
          wrongChain ? (
            <button type="button" className="btn btn-warn" onClick={() => void switchChain()}>{t("Switch network")}</button>
          ) : (
            <button type="button" className="btn btn-ghost acct" onClick={() => openPicker(true)}>
              <span className="acct-dot" aria-hidden="true" />
              {bal !== null && <span className="acct-bal">{eth(Number(bal) / 1e18, 4)}</span>}
              <span>{short(account)}</span>
            </button>
          )
        ) : (
          <button type="button" className="btn btn-primary" onClick={() => openPicker(true)}>{t("Connect wallet")}</button>
        )}
      </div>
    </header>
  );
}

function MobileTabs({ route }: { route: Route }) {
  const items = [
    { to: href.explore, name: "explore", text: t("Explore"), icon: <Icon.explore /> },
    { to: href.activity, name: "activity", text: t("Live"), icon: <Icon.activity /> },
    { to: href.create, name: "create", text: t("Create"), icon: <Icon.plus />, plus: true },
    { to: href.leaderboard, name: "leaderboard", text: t("Leaders"), icon: <Icon.trophy /> },
    { to: href.portfolio, name: "portfolio", text: t("Portfolio"), icon: <Icon.wallet /> },
  ];
  return (
    <nav className="mobile-tabs" aria-label={t("Main")}>
      {items.map((i) => (
        <a key={i.name} href={i.to} className={`${route.name === i.name ? "active" : ""}${i.plus ? " plus" : ""}`}>
          <span className="ico">{i.icon}</span>{i.text}
        </a>
      ))}
    </nav>
  );
}

function NetworkBanner() {
  const { wrongChain, switchChain, error } = useWallet();
  const { error: dataError } = useData();
  if (wrongChain) {
    return (
      <div className="banner banner-warn" role="status">
        <span>{t("Your wallet is on another network. Ondol works on GIWA Sepolia.")}</span>
        <button type="button" className="btn btn-sm btn-dark" onClick={() => void switchChain()}>{t("Switch to GIWA Sepolia")}</button>
        {error && <span className="banner-err">{error}</span>}
      </div>
    );
  }
  if (dataError) {
    return <div className="banner banner-err-bar" role="status">{t("Live updates paused: {0}. Showing the last saved data; Ondol retries automatically.", dataError.replace(/\.+$/, ""))}</div>;
  }
  return null;
}

function WalletPicker() {
  const { wallets, pickerOpen, openPicker, connect, connecting, account, disconnect, walletName, error } = useWallet();
  const { head } = useData();
  const [bal, setBal] = useState<bigint | null>(null);
  useEffect(() => {
    if (account && pickerOpen) publicClient.getBalance({ address: account }).then(setBal).catch(() => {});
  }, [account, pickerOpen, head]);
  return (
    <Modal open={pickerOpen} onClose={() => openPicker(false)} title={account ? t("Your wallet") : t("Connect a wallet")}>
      {account ? (
        <div className="wallet-info">
          <p className="muted">{t("Connected with ")}{walletName}</p>
          <Addr a={account} label={short(account, 6)} />
          <p className="wallet-bal">{bal === null ? <Spinner small /> : eth(Number(bal) / 1e18, 5)}</p>
          {bal !== null && bal < 10n ** 15n && (
            <div className="note">
              <p>{t("You need GIWA Sepolia ETH for gas and trades. These faucets give it out for free:")}</p>
              <ul className="links">{FAUCETS.map((f) => <li key={f.url}><ExtLink href={f.url}>{t(f.name)}</ExtLink></li>)}</ul>
            </div>
          )}
          <div className="row gap">
            <a className="btn btn-ghost" href={href.portfolio} onClick={() => openPicker(false)}>{t("Open portfolio")}</a>
            <button type="button" className="btn btn-ghost" onClick={() => { disconnect(); openPicker(false); }}>{t("Disconnect")}</button>
          </div>
        </div>
      ) : (
        <>
          {wallets.length === 0 ? (
            <div className="note">
              <p>{t("No browser wallet found. Install one, such as MetaMask, Rabby or Coinbase Wallet, then reload this page.")}</p>
              <p className="muted">{t("On a phone, open this page inside your wallet app's browser.")}</p>
            </div>
          ) : (
            <ul className="wallet-list">
              {wallets.map((w) => (
                <li key={w.info.uuid}>
                  <button type="button" className="wallet-item" onClick={() => void connect(w)} disabled={connecting === w.info.name}>
                    {w.info.icon ? <img src={w.info.icon} alt="" width={28} height={28} /> : <span className="wallet-dot" />}
                    <span>{w.info.name}</span>
                    {connecting === w.info.name && <Spinner small />}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {error && <p className="error-text" role="alert">{error}</p>}
          <p className="fine">{t("Ondol never holds your funds. Every trade is a transaction you approve in your wallet, on the GIWA Sepolia testnet.")}</p>
        </>
      )}
    </Modal>
  );
}

function Elapsed({ since, label }: { since: number; label: string }) {
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(id); }, []);
  const secs = Math.floor((Date.now() - since) / 1000);
  return <>{t("{0}, {1}s so far. This usually takes 10 to 60 seconds.", label, secs)}</>;
}

function RunModal() {
  const { run, close } = useTx();
  if (!run) return null;
  const busy = !run.finished;
  const ok = run.finished && !run.error;
  return (
    <Modal open onClose={close} title={run.title} closable={!busy}>
      <ol className="steps">
        {run.steps.map((s, i) => (
          <li key={i} className={`step step-${s.state}`}>
            <span className="step-mark" aria-hidden="true">
              {s.state === "done" ? <Check /> : s.state === "failed" ? <X /> : s.state === "wallet" || s.state === "pending" || s.state === "preparing" ? <Spinner small /> : i + 1}
            </span>
            <span className="step-body">
              <span className="step-label">{s.label}</span>
              <span className="step-state">
                {s.state === "preparing" && <Elapsed since={s.since ?? Date.now()} label={s.prepareLabel ?? t("Getting ready")} />}
                {s.state === "wallet" && t("Confirm in your wallet")}
                {s.state === "pending" && t("Waiting for the network")}
                {s.state === "done" && t("Done")}
                {s.state === "failed" && t("Stopped")}
                {s.state === "skipped" && t("Not sent")}
                {s.state === "idle" && t("Next")}
                {s.hash && <a className="step-link" href={explorerTx(s.hash)} target="_blank" rel="noopener noreferrer">{t("view transaction")}</a>}
              </span>
            </span>
          </li>
        ))}
      </ol>
      {run.error && <p className="error-text" role="alert">{run.error}</p>}
      {ok && run.successNote && <div className="success-note">{run.successNote}</div>}
      {run.finished && (
        <div className="row end">
          <button type="button" className="btn btn-primary" onClick={close}>{ok ? t("Done") : t("Close")}</button>
        </div>
      )}
      {run.bundled ? <p className="fine bundle-note">{t("Your wallet confirms the first {0} steps together, in one signature.", run.bundled)}</p> : null}
      {busy && <p className="fine">{t("Keep this tab open until every step is done.")}</p>}
    </Modal>
  );
}

function Toasts() {
  const { toasts, dismiss } = useTx();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((x) => (
        <div key={x.id} className={`toast toast-${x.kind}`}>
          <span>{x.text}</span>
          {x.hash && <a href={explorerTx(x.hash)} target="_blank" rel="noopener noreferrer">{t("View")}</a>}
          <button type="button" className="icon-btn" aria-label={t("Dismiss")} onClick={() => dismiss(x.id)}><X /></button>
        </div>
      ))}
    </div>
  );
}

function LangPicker({ compact }: { compact?: boolean }) {
  return (
    <label className={`lang-pick${compact ? " lang-compact" : ""}`}>
      <span className="sr-only">{t("Language")}</span>
      <Icon.globe />
      <select value={lang} onChange={(e) => setLang(e.target.value as Lang)} aria-label={t("Language")}>
        {LANGS.map((l) => <option key={l.id} value={l.id}>{compact ? l.short : l.label}</option>)}
      </select>
    </label>
  );
}
