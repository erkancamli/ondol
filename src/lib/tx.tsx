import { t } from "./i18n";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { BaseError, ContractFunctionRevertedError, type Hex, type TransactionReceipt } from "viem";
import { publicClient } from "./chain";
import { friendlyWalletError, useWallet } from "./wallet";
import { TradeError, type Step } from "./steps";
import { CHAIN_ID } from "./constants";

export type StepState = "idle" | "preparing" | "wallet" | "pending" | "done" | "failed" | "skipped";
export type RunState = {
  title: string;
  /** How many leading steps the wallet confirms together (EIP-5792 batch). */
  bundled?: number;
  steps: Array<{ label: string; kind: Step["kind"]; state: StepState; hash?: Hex; prepareLabel?: string; since?: number }>;
  current: number;
  error: string | null;
  finished: boolean;
  successNote?: ReactNode;
};

export type Toast = { id: number; kind: "ok" | "err" | "info"; text: string; hash?: Hex };

type TxState = {
  run: RunState | null;
  toasts: Toast[];
  start: (title: string, steps: Step[], opts?: { onDone?: (receipts: TransactionReceipt[]) => Promise<ReactNode | void> | ReactNode | void }) => Promise<boolean>;
  close: () => void;
  toast: (t: Omit<Toast, "id">) => void;
  dismiss: (id: number) => void;
};

const Ctx = createContext<TxState | null>(null);

/** Turn wallet, RPC and contract errors into one sentence a person can act on. */
export function explainError(e: unknown): string {
  if (e instanceof TradeError) return e.message;
  if (e instanceof BaseError) {
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    const name = revert?.data?.errorName;
    if (name) return revertText(name);
  }
  const named = String((e as Error)?.message ?? "").match(/Error: ([A-Z][A-Za-z0-9]+)\(\)/);
  if (named) return revertText(named[1]!);
  return friendlyWalletError(e);
}

/** Same as explainError, but also decodes raw Ammora custom errors (loads the SDK ABI on demand). */
export async function explainErrorDeep(e: unknown): Promise<string> {
  if (e instanceof BaseError) {
    const raw = (e.walk((x) => typeof (x as { data?: unknown }).data === "string") as { data?: Hex } | null)?.data;
    if (raw && raw.length >= 10) {
      try {
        const [{ ammoraContractErrorAbi }, { decodeErrorResult }] = await Promise.all([import("@ammora-protocol/sdk"), import("viem")]);
        return revertText(decodeErrorResult({ abi: ammoraContractErrorAbi, data: raw }).errorName);
      } catch { /* fall through */ }
    }
  }
  return explainError(e);
}

function revertText(name: string): string {
  const map: Record<string, string> = {
    ExceededSlippage: t("The price moved past your slippage limit. Try again or raise slippage."),
    SlippageExceeded: t("The price moved past your slippage limit. Try again or raise slippage."),
    InsufficientOutput: t("The price moved past your slippage limit. Try again or raise slippage."),
    DeadlineExceeded: t("The transaction waited too long and expired. Try again."),
    PriceRangeViolation: t("The pool has no liquidity left on this side of its range."),
    PoolNotActive: t("Trading on this curve is closed."),
    NotReadyToMigrate: t("This curve has not reached its graduation target yet."),
    AlreadyMigrated: t("This token has already graduated."),
  };
  return map[name] ?? t("The contract rejected the transaction ({0}).", name);
}

const atomicCache = new WeakMap<object, boolean>();
/** True when the wallet says it can run a batch of calls atomically on GIWA Sepolia (EIP-5792). */
async function supportsAtomic(wallet: ReturnType<ReturnType<typeof useWallet>["walletClient"]>, account: `0x${string}`): Promise<boolean> {
  const key = wallet.transport as object;
  if (atomicCache.has(key)) return atomicCache.get(key)!;
  let ok = false;
  try {
    const caps = (await Promise.race([
      wallet.getCapabilities({ account, chainId: CHAIN_ID }),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 2500)),
    ])) as Record<string, unknown>;
    const atomic = caps.atomic as { status?: string } | undefined;
    const legacy = caps.atomicBatch as { supported?: boolean } | undefined;
    ok = atomic?.status === "supported" || atomic?.status === "ready" || legacy?.supported === true;
  } catch { ok = false; }
  atomicCache.set(key, ok);
  return ok;
}

export function TxProvider({ children }: { children: ReactNode }) {
  const { walletClient, account, wrongChain, switchChain } = useWallet();
  const [run, setRun] = useState<RunState | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const toast = useCallback((t: Omit<Toast, "id">) => {
    const id = ++seq.current;
    setToasts((x) => [...x.slice(-3), { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), t.kind === "err" ? 9000 : 6000);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((x) => x.filter((y) => y.id !== id)), []);

  const start: TxState["start"] = useCallback(async (title, steps, opts) => {
    if (!account) return false;
    if (wrongChain) {
      await switchChain();
      return false;
    }
    const state: RunState = { title, steps: steps.map((s) => ({ label: s.label, kind: s.kind, state: "idle" })), current: 0, error: null, finished: false };
    const push = () => setRun({ ...state, steps: state.steps.map((s) => ({ ...s })) });
    push();
    const receipts: TransactionReceipt[] = [];
    const wallet = walletClient();
    let i = 0;
    // Bundle the leading steps whose transactions are known up front into one confirmation,
    // when the wallet can run them atomically on GIWA. Otherwise send them one by one.
    let lead = 0;
    while (lead < steps.length && steps[lead]!.call && !steps[lead]!.after) lead++;
    if (lead >= 2 && (await supportsAtomic(wallet, account))) {
      state.bundled = lead;
      for (let j = 0; j < lead; j++) state.steps[j]!.state = "wallet";
      push();
      try {
        const calls = [];
        for (let j = 0; j < lead; j++) calls.push(await steps[j]!.call!(account));
        const { id } = await wallet.sendCalls({ account, chain: wallet.chain, calls, forceAtomic: true });
        for (let j = 0; j < lead; j++) state.steps[j]!.state = "pending";
        push();
        const res = await wallet.waitForCallsStatus({ id, timeout: 180_000, pollingInterval: 1_000 });
        if (res.status !== "success") throw new TradeError(t("The transaction was mined but reverted. Nothing changed."));
        const hashes = [...new Set((res.receipts ?? []).map((r) => r.transactionHash))];
        for (const h of hashes) receipts.push(await publicClient.getTransactionReceipt({ hash: h }));
        const last = hashes[hashes.length - 1];
        for (let j = 0; j < lead; j++) { state.steps[j]!.state = "done"; state.steps[j]!.hash = hashes.length === lead ? hashes[j] : last; }
        push();
        i = lead;
      } catch (e) {
        for (let j = 0; j < lead; j++) state.steps[j]!.state = "failed";
        for (let j = lead; j < steps.length; j++) state.steps[j]!.state = "skipped";
        state.error = await explainErrorDeep(e);
        state.finished = true;
        push();
        return false;
      }
    }
    for (; i < steps.length; i++) {
      state.current = i;
      try {
        if (steps[i]!.prepare) {
          state.steps[i]!.state = "preparing";
          state.steps[i]!.prepareLabel = steps[i]!.prepareLabel;
          state.steps[i]!.since = Date.now();
          push();
          await steps[i]!.prepare!();
        }
        state.steps[i]!.state = "wallet";
        push();
        const hash = await steps[i]!.send(wallet, account);
        state.steps[i]!.hash = hash;
        state.steps[i]!.state = "pending";
        push();
        const receipt = await publicClient.waitForTransactionReceipt({ hash, timeout: 180_000, pollingInterval: 1_000 });
        if (receipt.status !== "success") throw new TradeError(t("The transaction was mined but reverted. Nothing changed."));
        receipts.push(receipt);
        await steps[i]!.after?.(receipt.blockNumber);
        state.steps[i]!.state = "done";
        push();
      } catch (e) {
        state.steps[i]!.state = "failed";
        for (let j = i + 1; j < steps.length; j++) state.steps[j]!.state = "skipped";
        state.error = await explainErrorDeep(e);
        state.finished = true;
        push();
        return false;
      }
    }
    try {
      const note = await opts?.onDone?.(receipts);
      if (note) state.successNote = note;
    } catch (e) {
      state.error = explainError(e);
    }
    state.finished = true;
    push();
    toast({ kind: "ok", text: t("{0}: done", title), hash: receipts[receipts.length - 1]?.transactionHash });
    return true;
  }, [account, wrongChain, switchChain, walletClient, toast]);

  const close = useCallback(() => setRun((r) => (r && !r.finished ? r : null)), []);

  const value = useMemo(() => ({ run, toasts, start, close, toast, dismiss }), [run, toasts, start, close, toast, dismiss]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTx() {
  const v = useContext(Ctx);
  if (!v) throw new Error(t("TxProvider missing"));
  return v;
}
