import { t } from "./i18n";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createWalletClient, custom, getAddress, type Address, type EIP1193Provider, type WalletClient } from "viem";
import { giwaSepolia } from "./chain";
import { CHAIN_ID, EXPLORER, RPC_URL } from "./constants";

/** EIP-6963 announced wallet. */
export type WalletInfo = { uuid: string; name: string; icon: string; rdns: string };
type Announced = { info: WalletInfo; provider: EIP1193Provider };

type WalletState = {
  wallets: Announced[];
  account: Address | null;
  chainId: number | null;
  connecting: string | null;
  walletName: string | null;
  error: string | null;
  connect: (w: Announced) => Promise<void>;
  disconnect: () => void;
  switchChain: () => Promise<void>;
  walletClient: () => WalletClient;
  wrongChain: boolean;
  pickerOpen: boolean;
  openPicker: (open: boolean) => void;
};

const Ctx = createContext<WalletState | null>(null);
const LAST = "ondol.wallet";

const hexChain = `0x${CHAIN_ID.toString(16)}`;

export function friendlyWalletError(e: unknown): string {
  const err = e as { code?: number; shortMessage?: string; message?: string; cause?: { code?: number } };
  const code = err?.code ?? err?.cause?.code;
  const msg = `${err?.shortMessage ?? ""} ${err?.message ?? ""}`;
  if (code === 4001 || /user rejected|denied|rejected the request/i.test(msg)) return t("You declined the request in your wallet.");
  if (code === -32002) return t("Your wallet already has a pending request. Open it to continue.");
  if (/insufficient funds/i.test(msg)) return t("Not enough ETH to pay for this transaction and its gas.");
  return err?.shortMessage ?? err?.message?.split("\n")[0] ?? t("Something went wrong in the wallet.");
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [wallets, setWallets] = useState<Announced[]>([]);
  const [active, setActive] = useState<Announced | null>(null);
  const [account, setAccount] = useState<Address | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, openPicker] = useState(false);
  const restored = useRef(false);

  // Discover wallets (EIP-6963), with a legacy window.ethereum fallback.
  useEffect(() => {
    const seen = new Map<string, Announced>();
    const onAnnounce = (ev: Event) => {
      const d = (ev as CustomEvent<Announced>).detail;
      if (!d?.info?.uuid || seen.has(d.info.rdns || d.info.uuid)) return;
      seen.set(d.info.rdns || d.info.uuid, d);
      setWallets([...seen.values()]);
    };
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    const t = setTimeout(() => {
      const legacy = (window as unknown as { ethereum?: EIP1193Provider }).ethereum;
      if (seen.size === 0 && legacy) {
        const d = { info: { uuid: "injected", name: "Browser wallet", icon: "", rdns: "injected" }, provider: legacy };
        seen.set("injected", d);
        setWallets([...seen.values()]);
      }
    }, 400);
    return () => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
      clearTimeout(t);
    };
  }, []);

  const attach = useCallback((w: Announced, accounts: string[]) => {
    setActive(w);
    setAccount(accounts[0] ? getAddress(accounts[0]) : null);
    localStorageSet(LAST, w.info.rdns);
  }, []);

  const connect = useCallback(async (w: Announced) => {
    setConnecting(w.info.name);
    setError(null);
    // Some wallets approve the connection but never answer the original request (or answer only
    // after a page reload). So besides waiting for the answer, also watch for the account to appear:
    // the accountsChanged event and a quiet eth_accounts check every second, for up to two minutes.
    const p = w.provider as EIP1193Provider & { on?: (e: string, f: (x: unknown) => void) => void; removeListener?: (e: string, f: (x: unknown) => void) => void };
    let done = false;
    let poll: ReturnType<typeof setInterval> | undefined;
    let onAcc: ((a: unknown) => void) | undefined;
    const finish = async (accounts: string[]) => {
      if (done || !accounts?.length) return;
      done = true;
      try {
        const cid = (await w.provider.request({ method: "eth_chainId" })) as string;
        setChainId(parseInt(cid, 16));
      } catch { /* chain is read again on chainChanged */ }
      attach(w, accounts);
      setError(null);
      openPicker(false);
    };
    const watched = new Promise<void>((resolve) => {
      onAcc = (a) => { void finish(a as string[]).then(resolve); };
      p.on?.("accountsChanged", onAcc);
      const started = Date.now();
      poll = setInterval(async () => {
        if (done || Date.now() - started > 120_000) { resolve(); return; }
        try { const a = (await w.provider.request({ method: "eth_accounts" })) as string[]; if (a?.length) { await finish(a); resolve(); } } catch { /* keep waiting */ }
      }, 1000);
    });
    const asked = (async () => {
      try {
        const accounts = (await w.provider.request({ method: "eth_requestAccounts" })) as string[];
        await finish(accounts);
      } catch (e) {
        const code = (e as { code?: number })?.code;
        const msg = String((e as Error)?.message ?? "");
        // A request is already open in the wallet: keep waiting for it instead of failing.
        if (code === -32002 || /already (processing|pending)/i.test(msg)) setError(t("Approve the connection in your wallet window. If you closed it, open the wallet from the browser toolbar."));
        else if (!done) { done = true; setError(friendlyWalletError(e)); }
      }
    })();
    await Promise.race([Promise.all([asked, watched]), watched.then(() => undefined)]);
    if (poll) clearInterval(poll);
    if (onAcc) p.removeListener?.("accountsChanged", onAcc);
    if (!done) setError((x) => x ?? t("The wallet did not answer. Open it from the browser toolbar and try again."));
    setConnecting(null);
  }, [attach]);

  // Silent reconnect to the last wallet (no prompt: eth_accounts only).
  useEffect(() => {
    if (restored.current || wallets.length === 0) return;
    const last = localStorageGet(LAST);
    const w = wallets.find((x) => x.info.rdns === last);
    if (!w) return;
    restored.current = true;
    (async () => {
      try {
        const accounts = (await w.provider.request({ method: "eth_accounts" })) as string[];
        if (accounts.length) {
          const cid = (await w.provider.request({ method: "eth_chainId" })) as string;
          setChainId(parseInt(cid, 16));
          attach(w, accounts);
        }
      } catch { /* ignore */ }
    })();
  }, [wallets, attach]);

  // Follow account / chain changes in the active wallet.
  useEffect(() => {
    if (!active) return;
    const p = active.provider as EIP1193Provider & { on?: (e: string, f: (x: unknown) => void) => void; removeListener?: (e: string, f: (x: unknown) => void) => void };
    const onAccounts = (a: unknown) => {
      const list = a as string[];
      if (!list?.length) { setAccount(null); setActive(null); localStorageSet(LAST, ""); }
      else setAccount(getAddress(list[0]!));
    };
    const onChain = (c: unknown) => setChainId(parseInt(String(c), 16));
    p.on?.("accountsChanged", onAccounts);
    p.on?.("chainChanged", onChain);
    return () => {
      p.removeListener?.("accountsChanged", onAccounts);
      p.removeListener?.("chainChanged", onChain);
    };
  }, [active]);

  const disconnect = useCallback(() => {
    setActive(null);
    setAccount(null);
    setChainId(null);
    localStorageSet(LAST, "");
    // Best effort: some wallets support revoking the site permission.
    active?.provider.request({ method: "wallet_revokePermissions" as never, params: [{ eth_accounts: {} }] as never }).catch(() => {});
  }, [active]);

  const switchChain = useCallback(async () => {
    if (!active) return;
    setError(null);
    try {
      await active.provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hexChain }] });
    } catch (e) {
      const code = (e as { code?: number; data?: { originalError?: { code?: number } } })?.code
        ?? (e as { data?: { originalError?: { code?: number } } })?.data?.originalError?.code;
      if (code === 4902 || /unrecognized|not added|unknown chain/i.test(String((e as Error)?.message))) {
        try {
          await active.provider.request({
            method: "wallet_addEthereumChain",
            params: [{
              chainId: hexChain,
              chainName: "GIWA Sepolia",
              nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
              rpcUrls: [RPC_URL],
              blockExplorerUrls: [EXPLORER],
            }],
          });
        } catch (e2) {
          setError(friendlyWalletError(e2));
        }
      } else setError(friendlyWalletError(e));
    }
  }, [active]);

  const walletClient = useCallback(() => {
    if (!active || !account) throw new Error(t("Connect a wallet first."));
    return createWalletClient({ account, chain: giwaSepolia, transport: custom(active.provider) });
  }, [active, account]);

  const value = useMemo<WalletState>(() => ({
    wallets,
    account,
    chainId,
    connecting,
    walletName: active?.info.name ?? null,
    error,
    connect,
    disconnect,
    switchChain,
    walletClient,
    wrongChain: !!account && chainId !== CHAIN_ID,
    pickerOpen,
    openPicker,
  }), [wallets, account, chainId, connecting, active, error, connect, disconnect, switchChain, walletClient, pickerOpen]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet() {
  const v = useContext(Ctx);
  if (!v) throw new Error(t("WalletProvider missing"));
  return v;
}

function localStorageGet(k: string): string | null {
  try { return localStorage.getItem(k); } catch { return null; }
}
function localStorageSet(k: string, v: string) {
  try { localStorage.setItem(k, v); } catch { /* storage unavailable */ }
}
