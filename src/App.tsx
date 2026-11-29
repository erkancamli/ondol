import { useEffect, useState } from "react";
import { DataProvider, useData } from "./lib/data";
import { WalletProvider, useWallet } from "./lib/wallet";
import { TxProvider, useTx } from "./lib/tx";
import { href, useRoute } from "./lib/router";
import { eth, short } from "./lib/format";
import { explorerTx, FAUCETS, publicClient } from "./lib/chain";
import { Addr, Check, ExtLink, Logo, Modal, Spinner, X } from "./ui";
import Explore from "./pages/Explore";
import TokenPage from "./pages/Token";
import Create from "./pages/Create";
import Portfolio from "./pages/Portfolio";
import About from "./pages/About";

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
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <Header active={route.name} />
      <NetworkBanner />
      <main id="main" className="main">
        {route.name === "explore" && <Explore />}
        {route.name === "token" && <TokenPage id={route.id} />}
        {route.name === "create" && <Create />}
        {route.name === "portfolio" && <Portfolio />}
        {route.name === "about" && <About />}
      </main>
      <Footer />
      <WalletPicker />
      <RunModal />
      <Toasts />
    </>
  );
}

function Header({ active }: { active: string }) {
  const { account, openPicker, wrongChain, switchChain } = useWallet();
  const [bal, setBal] = useState<bigint | null>(null);
  const [menu, setMenu] = useState(false);
  const { head } = useData();
  useEffect(() => {
    if (!account) { setBal(null); return; }
    publicClient.getBalance({ address: account }).then(setBal).catch(() => {});
  }, [account, head]);
  const links = [
    { to: href.explore, name: "explore", text: "Explore" },
    { to: href.create, name: "create", text: "Create a token" },
    { to: href.portfolio, name: "portfolio", text: "Portfolio" },
    { to: href.about, name: "about", text: "How it works" },
  ];
  return (
    <header className="header">
      <div className="header-in">
        <a className="brand" href={href.explore} aria-label="Ondol home">
          <Logo />
          <span>Ondol</span>
        </a>
        <nav className={`nav${menu ? " open" : ""}`} aria-label="Main">
          {links.map((l) => (
            <a key={l.name} href={l.to} className={active === l.name ? "active" : ""} aria-current={active === l.name ? "page" : undefined} onClick={() => setMenu(false)}>{l.text}</a>
          ))}
        </nav>
        <div className="header-right">
          <span className="net-pill" title="Ondol runs on the GIWA Sepolia testnet">
            <i aria-hidden="true" />GIWA Sepolia
          </span>
          {account ? (
            wrongChain ? (
              <button type="button" className="btn btn-warn" onClick={() => void switchChain()}>Switch network</button>
            ) : (
              <button type="button" className="btn btn-ghost acct" onClick={() => openPicker(true)}>
                {bal !== null && <span className="acct-bal">{eth(Number(bal) / 1e18, 4)}</span>}
                <span>{short(account)}</span>
              </button>
            )
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => openPicker(true)}>Connect wallet</button>
          )}
          <button type="button" className="menu-btn" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
            <span /><span /><span />
          </button>
        </div>
      </div>
    </header>
  );
}

function NetworkBanner() {
  const { wrongChain, switchChain, error } = useWallet();
  const { error: dataError } = useData();
  if (wrongChain) {
    return (
      <div className="banner banner-warn" role="status">
        <span>Your wallet is on another network. Ondol works on GIWA Sepolia.</span>
        <button type="button" className="btn btn-sm btn-dark" onClick={() => void switchChain()}>Switch to GIWA Sepolia</button>
        {error && <span className="banner-err">{error}</span>}
      </div>
    );
  }
  if (dataError) {
    return <div className="banner banner-err-bar" role="status">Live updates paused: {dataError}. Showing the last saved data; Ondol retries automatically.</div>;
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
    <Modal open={pickerOpen} onClose={() => openPicker(false)} title={account ? "Your wallet" : "Connect a wallet"}>
      {account ? (
        <div className="wallet-info">
          <p className="muted">Connected with {walletName}</p>
          <Addr a={account} label={short(account, 6)} />
          <p className="wallet-bal">{bal === null ? <Spinner small /> : eth(Number(bal) / 1e18, 5)}</p>
          {bal !== null && bal < 10n ** 15n && (
            <div className="note">
              <p>You need GIWA Sepolia ETH for gas and trades. These faucets give it out for free:</p>
              <ul className="links">{FAUCETS.map((f) => <li key={f.url}><ExtLink href={f.url}>{f.name}</ExtLink></li>)}</ul>
            </div>
          )}
          <div className="row gap">
            <a className="btn btn-ghost" href={href.portfolio} onClick={() => openPicker(false)}>Open portfolio</a>
            <button type="button" className="btn btn-ghost" onClick={() => { disconnect(); openPicker(false); }}>Disconnect</button>
          </div>
        </div>
      ) : (
        <>
          {wallets.length === 0 ? (
            <div className="note">
              <p>No browser wallet found. Install one, such as MetaMask, Rabby or Coinbase Wallet, then reload this page.</p>
              <p className="muted">On a phone, open this page inside your wallet app's browser.</p>
            </div>
          ) : (
            <ul className="wallet-list">
              {wallets.map((w) => (
                <li key={w.info.uuid}>
                  <button type="button" className="wallet-item" onClick={() => void connect(w)} disabled={!!connecting}>
                    {w.info.icon ? <img src={w.info.icon} alt="" width={28} height={28} /> : <span className="wallet-dot" />}
                    <span>{w.info.name}</span>
                    {connecting === w.info.name && <Spinner small />}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {error && <p className="error-text" role="alert">{error}</p>}
          <p className="fine">Ondol never holds your funds. Every trade is a transaction you approve in your wallet, on the GIWA Sepolia testnet.</p>
        </>
      )}
    </Modal>
  );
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
              {s.state === "done" ? <Check /> : s.state === "failed" ? <X /> : s.state === "wallet" || s.state === "pending" ? <Spinner small /> : i + 1}
            </span>
            <span className="step-body">
              <span className="step-label">{s.label}</span>
              <span className="step-state">
                {s.state === "wallet" && "Confirm in your wallet"}
                {s.state === "pending" && "Waiting for the network"}
                {s.state === "done" && "Done"}
                {s.state === "failed" && "Stopped"}
                {s.state === "skipped" && "Not sent"}
                {s.state === "idle" && "Next"}
                {s.hash && <> <a className="step-link" href={explorerTx(s.hash)} target="_blank" rel="noreferrer">view transaction</a></>}
              </span>
            </span>
          </li>
        ))}
      </ol>
      {run.error && <p className="error-text" role="alert">{run.error}</p>}
      {ok && run.successNote && <div className="success-note">{run.successNote}</div>}
      {run.finished && (
        <div className="row end">
          <button type="button" className="btn btn-primary" onClick={close}>{ok ? "Done" : "Close"}</button>
        </div>
      )}
      {busy && <p className="fine">Keep this tab open until every step is done.</p>}
    </Modal>
  );
}

function Toasts() {
  const { toasts, dismiss } = useTx();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`}>
          <span>{t.text}</span>
          {t.hash && <a href={explorerTx(t.hash)} target="_blank" rel="noreferrer">View</a>}
          <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => dismiss(t.id)}><X /></button>
        </div>
      ))}
    </div>
  );
}

function Footer() {
  const { head, syncing } = useData();
  return (
    <footer className="footer">
      <div className="footer-in">
        <div>
          <div className="brand brand-sm"><Logo /><span>Ondol</span></div>
          <p className="muted">A token launchpad and exchange for GIWA, built on the Ammora SDK. Testnet only: tokens here have no value.</p>
        </div>
        <div className="footer-cols">
          <div>
            <h4>Ondol</h4>
            <a href={href.explore}>Explore</a>
            <a href={href.create}>Create a token</a>
            <a href={href.about}>How it works</a>
            <ExtLink href="https://github.com/erkancamli/ondol">Source code</ExtLink>
          </div>
          <div>
            <h4>Network</h4>
            <ExtLink href="https://ammora.org">Ammora</ExtLink>
            <ExtLink href="https://www.npmjs.com/package/@ammora-protocol/sdk">Ammora SDK</ExtLink>
            <ExtLink href="https://sepolia-explorer.giwa.io">GIWA explorer</ExtLink>
            <ExtLink href="https://faucet.giwa.io/">GIWA faucet</ExtLink>
          </div>
        </div>
      </div>
      <div className="footer-base">
        <span>Built by ecamli</span>
        <span className="sync">{syncing ? <><Spinner small /> Catching up</> : head ? <>Synced to block {head.toLocaleString("en-US")}</> : "Connecting"}</span>
      </div>
    </footer>
  );
}
