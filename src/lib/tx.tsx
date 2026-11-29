import { t } from "./i18n";
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from "react";
import { BaseError, ContractFunctionRevertedError, type Hex, type TransactionReceipt } from "viem";
import { publicClient } from "./chain";
import { friendlyWalletError, useWallet } from "./wallet";
import { TradeError, type Step } from "./steps";

export type StepState = "idle" | "wallet" | "pending" | "done" | "failed" | "skipped";
export type RunState = {
  title: string;
  steps: Array<{ label: string; kind: Step["kind"]; state: StepState; hash?: Hex }>;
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
    for (let i = 0; i < steps.length; i++) {
      state.current = i;
      state.steps[i]!.state = "wallet";
      push();
      try {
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
