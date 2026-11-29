import { t } from "./i18n";
import { encodeFunctionData, type Address, type Hex, type WalletClient } from "viem";
import { publicClient } from "./chain";
import { WETH } from "./constants";
import { erc20Abi } from "viem";

/** A user facing error with a sentence that can be shown as is. */
export class TradeError extends Error {}

export type StepKind = "wrap" | "approve" | "swap" | "unwrap" | "create" | "migrate" | "claim";
export type Step = {
  kind: StepKind;
  label: string;
  /** Sends the transaction; return its hash. May re-plan against fresh state first. */
  send: (wallet: WalletClient, account: Address) => Promise<Hex>;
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

export function wrapStep(amount: bigint): Step {
  return {
    kind: "wrap",
    label: t("Wrap ETH to WETH"),
    send: (w, account) => w.sendTransaction({ account, chain: w.chain, to: WETH, value: amount, data: encodeFunctionData({ abi: wethAbi, functionName: "deposit" }) }),
  };
}

export async function balanceOf(token: Address, owner: Address) {
  return publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] });
}
