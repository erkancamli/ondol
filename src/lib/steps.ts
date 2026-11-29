import { t } from "./i18n";
import { encodeFunctionData, type Address, type Hex, type WalletClient } from "viem";
import { publicClient } from "./chain";
import { WETH } from "./constants";
import { erc20Abi } from "viem";

/** A user facing error with a sentence that can be shown as is. */
export class TradeError extends Error {}

export type StepKind = "wrap" | "approve" | "swap" | "unwrap" | "create" | "migrate" | "claim";
export type Call = { to: Address; data: Hex; value: bigint };
export type Step = {
  kind: StepKind;
  label: string;
  /** The transaction this step sends, when it can be known before earlier steps land.
   *  Steps with a call can be bundled into one wallet confirmation (EIP-5792). */
  call?: (account: Address) => Promise<Call>;
  /** Sends the transaction; return its hash. May re-plan against fresh state first. */
  send: (wallet: WalletClient, account: Address) => Promise<Hex>;
  /** Optional wait before the wallet is asked (shown as "getting ready"), e.g. for the network to confirm an earlier step. */
  prepare?: () => Promise<void>;
  /** Shown while prepare() runs. */
  prepareLabel?: string;
  /** Called after the receipt succeeds. */
  after?: (receiptBlock: bigint) => Promise<void> | void;
};

export const wethAbi = [
  { type: "function", name: "deposit", stateMutability: "payable", inputs: [], outputs: [] },
  { type: "function", name: "withdraw", stateMutability: "nonpayable", inputs: [{ name: "wad", type: "uint256" }], outputs: [] },
] as const;

export function unwrapStep(getAmount: () => Promise<bigint>): Step {
  return {
    kind: "unwrap",
    label: t("Unwrap WETH to ETH"),
    send: async (w, account) => {
      const amount = await getAmount();
      if (amount <= 0n) throw new TradeError(t("Nothing to unwrap."));
      return w.writeContract({ account, chain: w.chain, address: WETH, abi: wethAbi, functionName: "withdraw", args: [amount] });
    },
  };
}

/** A step defined only by its transaction: send() just sends call(). */
export function callStep(kind: StepKind, label: string, call: (account: Address) => Promise<Call>): Step {
  return {
    kind,
    label,
    call,
    send: async (w, account) => {
      const c = await call(account);
      return w.sendTransaction({ account, chain: w.chain, to: c.to, data: c.data, value: c.value });
    },
  };
}

export function wrapStep(amount: bigint): Step {
  return callStep("wrap", t("Wrap ETH to WETH"), async () => ({ to: WETH, value: amount, data: encodeFunctionData({ abi: wethAbi, functionName: "deposit" }) }));
}

export function approveCallStep(token: Address, spender: Address, amount: bigint, label: string): Step {
  return callStep("approve", label, async () => ({ to: token, value: 0n, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, amount] }) }));
}

export async function balanceOf(token: Address, owner: Address) {
  return publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] });
}
