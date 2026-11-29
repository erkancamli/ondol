import { t } from "./i18n";
/*
 * Launch and buy in one transaction through Ammora's FirstBuyExecutor. The buy runs inside the
 * launch transaction, so nobody can trade on the curve before the creator's own first buy.
 * The executor pulls WETH, so the creator wraps and approves first; the SDK planner then reads a
 * confirmed block, which can lag a few seconds behind the approval.
 */
import { createConfigAndPoolWithFirstBuy, giwaSepoliaAtomicLaunchTargets } from "@ammora-protocol/sdk";
import { erc20Abi, type Address, type Hex } from "viem";
import { publicClient } from "./chain";
import { REFERRER, WETH } from "./constants";
import type { Economics } from "./create";
import { TradeError } from "./steps";

export const FIRST_BUY_EXECUTOR = giwaSepoliaAtomicLaunchTargets.firstBuyExecutor as Address;
const Q64 = 1n << 64n;

/**
 * Tokens out for `quoteIn` on a fresh single segment curve (price starts at the lower bound).
 * Constant liquidity: sqrt' = sqrt + quote * 2^128 / L, base = L * (sqrt' - sqrt) / (sqrt * sqrt').
 */
export function expectedFirstBuy(e: Economics, quoteIn: bigint) {
  const seg = e.curve[0]!;
  const fee = (quoteIn * BigInt(e.tradingFeeBps) + 9_999n) / 10_000n;
  const net = quoteIn - fee;
  const a = seg.lowerSqrtPrice;
  let b = a + (net * Q64 * Q64) / seg.liquidity;
  const capped = b > seg.upperSqrtPrice;
  if (capped) b = seg.upperSqrtPrice;
  const base = (seg.liquidity * (b - a)) / (a * b);
  return { fee, base, capped, sharePct: Number((base * 1_000_000n) / e.totalSupply) / 10_000 };
}

export async function wethState(account: Address) {
  const [bal, allowance] = await Promise.all([
    publicClient.readContract({ address: WETH, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
    publicClient.readContract({ address: WETH, abi: erc20Abi, functionName: "allowance", args: [account, FIRST_BUY_EXECUTOR] }),
  ]);
  return { bal, allowance };
}

export type FirstBuyLaunch = { name: string; symbol: string; metadataURI: string };

/** Plans the atomic launch + buy, waiting for the planner's confirmed block to see the approval. */
export async function planFirstBuy(account: Address, e: Economics, launch: FirstBuyLaunch, quoteIn: bigint, minOut: bigint, timeoutMs = 90_000) {
  const fees = await publicClient.estimateFeesPerGas();
  const t0 = Date.now();
  for (;;) {
    const blockNumber = await publicClient.getBlockNumber();
    const plan = await createConfigAndPoolWithFirstBuy(publicClient as never, {
      account,
      config: e.config,
      segments: e.curve,
      launch: { name: launch.name, symbol: launch.symbol, metadataURI: launch.metadataURI, creatorMetadataURI: launch.metadataURI, tokenDecimals: e.decimals },
      firstBuys: [{ includedQuoteAmountRaw: quoteIn, minimumBaseAmountOutRaw: minOut, allowPartialFill: false, recipient: account, ...(REFERRER ? { referrer: REFERRER } : {}) }],
      deadline: BigInt(Math.floor(Date.now() / 1000) + 600),
      allowancePolicy: "prepare-approval",
      gas: { maxFeePerGasNativeRaw: (fees.maxFeePerGas ?? 2_000_000n) * 2n, safetyMarginBps: 2000n },
      blockNumber,
    });
    if (plan.status === "READY") return plan;
    if (Date.now() - t0 > timeoutMs) throw new TradeError(t("The network has not confirmed your approval yet. Wait a few seconds and try again."));
    await new Promise((r) => setTimeout(r, 2_000));
  }
}

export async function sendPlanned(w: { sendTransaction: (x: never) => Promise<Hex>; chain?: unknown }, account: Address, plan: Awaited<ReturnType<typeof planFirstBuy>>) {
  const tx = plan.transaction as { to: Address; data: Hex; value?: bigint };
  return w.sendTransaction({ account, chain: w.chain, to: tx.to, data: tx.data, value: tx.value ?? 0n, gas: (plan.estimatedGasUnits * 12n) / 10n } as never);
}
