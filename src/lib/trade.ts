import {
  AmmoraV4LaunchCurveClient,
  DammV2Client,
  classifyAmmoraV4ExactInputFill,
  createAmmoraDeploymentSource,
  giwaSepoliaAutoRoutePoolProfiles,
} from "@ammora-protocol/sdk";
import { encodeFunctionData, erc20Abi, maxUint256, type Address, type Hex, type WalletClient } from "viem";
import { publicClient } from "./chain";
import { CORE, DEPLOYMENT, LAUNCH, REFERRER, WETH } from "./constants";
import type { Market } from "./data";

export const wethAbi = [
  { type: "function", name: "deposit", stateMutability: "payable", inputs: [], outputs: [] },
  { type: "function", name: "withdraw", stateMutability: "nonpayable", inputs: [{ name: "wad", type: "uint256" }], outputs: [] },
] as const;

const Q64 = 2n ** 64n;
const deploymentSource = createAmmoraDeploymentSource([DEPLOYMENT]);

export type StepKind = "wrap" | "approve" | "swap" | "unwrap" | "create" | "migrate" | "claim";
export type Step = {
  kind: StepKind;
  label: string;
  /** Sends the transaction; return its hash. May re-plan against fresh state first. */
  send: (wallet: WalletClient, account: Address) => Promise<Hex>;
  /** Called after the receipt succeeds. */
  after?: (receiptBlock: bigint) => Promise<void> | void;
};

export type Quote = {
  side: "buy" | "sell";
  venue: "curve" | "pool";
  amountIn: bigint;
  consumedIn: bigint;
  refund: bigint; // unused input returned by a graduation-boundary buy
  expectedOut: bigint;
  minimumOut: bigint;
  fee: bigint;
  feeInQuote: boolean; // fee denominated in WETH/ETH rather than the token
  priceImpactBps: number | null;
  graduates: boolean; // this buy fills the curve
  blockNumber: bigint;
  warning: string | null;
};

export type Plan = { quote: Quote; steps: Step[] };

export class TradeError extends Error {}

const deadline = async () => {
  const b = await publicClient.getBlock();
  return b.timestamp + 20n * 60n;
};

async function allowance(token: Address, owner: Address, spender: Address) {
  return publicClient.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [owner, spender] });
}
async function balanceOf(token: Address, owner: Address) {
  return publicClient.readContract({ address: token, abi: erc20Abi, functionName: "balanceOf", args: [owner] });
}

function wrapStep(amount: bigint): Step {
  return {
    kind: "wrap",
    label: `Wrap ETH to WETH`,
    send: (w, account) => w.sendTransaction({ account, chain: w.chain, to: WETH, value: amount, data: encodeFunctionData({ abi: wethAbi, functionName: "deposit" }) }),
  };
}

function approveStep(token: Address, spender: Address, amount: bigint, symbol: string, unlimited: boolean): Step {
  return {
    kind: "approve",
    label: `Allow ${symbol} spending`,
    send: (w, account) => w.writeContract({ account, chain: w.chain, address: token, abi: erc20Abi, functionName: "approve", args: [spender, unlimited ? maxUint256 : amount] }),
  };
}

export function unwrapStep(getAmount: () => Promise<bigint>): Step {
  return {
    kind: "unwrap",
    label: "Unwrap WETH to ETH",
    send: async (w, account) => {
      const amount = await getAmount();
      if (amount <= 0n) throw new TradeError("Nothing to unwrap.");
      return w.writeContract({ account, chain: w.chain, address: WETH, abi: wethAbi, functionName: "withdraw", args: [amount] });
    },
  };
}

/* ---------------------------------- curve ---------------------------------- */

function curveClient(m: Market) {
  return new AmmoraV4LaunchCurveClient(publicClient, m.curve, { launchFactory: CORE.launchFactory, feePolicy: CORE.feePolicy });
}

/** Spot price in quote raw per base raw as a rational (num/den) from Q64 sqrt price. */
function spotImpactBps(sqrt: bigint, quoteIn: bigint, baseOut: bigint, buy: boolean): number | null {
  if (baseOut === 0n || quoteIn === 0n) return null;
  // exec = quote/base; spot = sqrt^2 / 2^128. impact = exec/spot - 1 (buy), 1 - exec/spot (sell)
  const spotNum = sqrt * sqrt;
  const execOverSpot = Number((quoteIn * Q64 * Q64 * 1_000_000n) / (baseOut * spotNum)) / 1_000_000;
  const v = buy ? execOverSpot - 1 : 1 - execOverSpot;
  return Math.max(0, Math.round(v * 10_000));
}

export async function planCurveTrade(params: {
  market: Market;
  side: "buy" | "sell";
  amountIn: bigint;
  account: Address | null;
  slippageBps: number;
  receiveEth: boolean;
  unlimitedApproval: boolean;
}): Promise<Plan> {
  const { market: m, side, amountIn, account, slippageBps } = params;
  if (amountIn <= 0n) throw new TradeError("Enter an amount.");
  const client = curveClient(m);
  const blockNumber = await publicClient.getBlockNumber();
  const baseForQuote = side === "sell";
  const [state, q] = await Promise.all([
    client.getStateAtBlock(blockNumber),
    client.quoteExactInputAtBlock(amountIn, baseForQuote, blockNumber),
  ]);
  if (state.status !== 1) throw new TradeError(state.status === 2 ? "The curve is full and waiting to graduate." : "This token has graduated. It now trades in its Ammora pool.");
  const fill = classifyAmmoraV4ExactInputFill(q, baseForQuote);
  if (fill.kind === "terminal-dust") throw new TradeError("This amount is too small to fill the last step of the curve.");
  if (fill.kind === "partial") throw new TradeError("The curve cannot fill this whole sell. Try a smaller amount.");
  if (q.amountOut === 0n) throw new TradeError("This amount is too small to receive anything.");
  const minimumOut = (q.amountOut * BigInt(10_000 - slippageBps)) / 10_000n;
  const consumed = q.amountIn - q.amountLeft;
  const quoteSide = side === "buy" ? consumed - q.fee : q.amountOut;
  const baseSide = side === "buy" ? q.amountOut : consumed;
  const quote: Quote = {
    side,
    venue: "curve",
    amountIn,
    consumedIn: consumed,
    refund: q.amountLeft,
    expectedOut: q.amountOut,
    minimumOut,
    fee: q.fee,
    feeInQuote: true,
    priceImpactBps: spotImpactBps(state.sqrtPrice, quoteSide, baseSide, side === "buy"),
    graduates: fill.kind === "graduation-boundary",
    blockNumber,
    warning: null,
  };

  const steps: Step[] = [];
  if (account) {
    const tokenIn = side === "buy" ? WETH : m.token;
    const [bal, allow, ethBal] = await Promise.all([
      balanceOf(tokenIn, account),
      allowance(tokenIn, account, m.curve),
      publicClient.getBalance({ address: account }),
    ]);
    if (side === "buy") {
      const shortfall = amountIn > bal ? amountIn - bal : 0n;
      if (shortfall > 0n) {
        if (shortfall > ethBal) throw new TradeError("Not enough ETH for this buy.");
        steps.push(wrapStep(shortfall));
      }
    } else if (bal < amountIn) throw new TradeError(`You hold less ${m.symbol} than that.`);
    if (allow < amountIn) steps.push(approveStep(tokenIn, m.curve, amountIn, side === "buy" ? "WETH" : m.symbol, params.unlimitedApproval));

    let wethBefore = 0n;
    steps.push({
      kind: "swap",
      label: side === "buy" ? `Buy ${m.symbol}` : `Sell ${m.symbol}`,
      send: async (w, acc) => {
        wethBefore = await balanceOf(WETH, acc);
        // Re-quote right before signing so the minimum output reflects the latest curve state.
        const fresh = await client.quoteExactInput(amountIn, baseForQuote);
        const f = classifyAmmoraV4ExactInputFill(fresh, baseForQuote);
        if (f.kind === "terminal-dust" || f.kind === "partial") throw new TradeError("The curve moved and can no longer fill this order. Review the new quote.");
        const minOut = (fresh.amountOut * BigInt(10_000 - slippageBps)) / 10_000n;
        if (minOut < minimumOut) throw new TradeError("The price moved past your slippage limit. Review the new quote.");
        const plan = await client.planSwapExactInput({
          includedAmountIn: amountIn,
          baseForQuote,
          allowPartialFill: f.allowPartialFill,
          slippageBps,
          recipient: acc,
          deadline: await deadline(),
          ...(REFERRER ? { referrer: REFERRER } : {}),
        });
        return w.sendTransaction({ account: acc, chain: w.chain, to: plan.transaction.to, data: plan.transaction.data, value: plan.transaction.value ?? 0n });
      },
    });
    if (side === "sell" && params.receiveEth) {
      steps.push(unwrapStep(async () => {
        const now = await balanceOf(WETH, account);
        return now > wethBefore ? now - wethBefore : 0n;
      }));
    }
    if (side === "buy" && quote.graduates && quote.refund > 0n) {
      // The final fill returns the unused input as WETH; hand it back as ETH.
      const refundStep = unwrapStep(async () => {
        const now = await balanceOf(WETH, account);
        return now < quote.refund ? now : quote.refund;
      });
      refundStep.label = "Unwrap the unused WETH";
      steps.push(refundStep);
    }
  }
  return { quote, steps };
}

/** Permissionless graduation of a full curve into its Ammora pool. */
export function migrateStep(m: Market): Step {
  return {
    kind: "migrate",
    label: `Graduate ${m.symbol}`,
    send: async (w, account) => {
      const client = new AmmoraV4LaunchCurveClient(publicClient, m.curve, CORE);
      const block = await publicClient.getBlockNumber();
      const plan = await client.planMigrateAtBlock(block);
      await publicClient.call({ account, to: plan.transaction.to, data: plan.transaction.data });
      return w.sendTransaction({ account, chain: w.chain, to: plan.transaction.to, data: plan.transaction.data, value: plan.transaction.value ?? 0n });
    },
  };
}

/* ----------------------------------- pool ---------------------------------- */

const poolKinds = new Map<string, "concentrated" | "compounding">();

async function poolClient(pool: Address) {
  const make = (kind: "concentrated" | "compounding") => new DammV2Client(
    publicClient,
    pool,
    kind,
    kind === "concentrated" ? LAUNCH.concentratedFactory as Address : LAUNCH.compoundingFactory as Address,
    kind === "concentrated" ? LAUNCH.concentratedPositionManager as Address : undefined,
    { deploymentSource, factoryProfiles: giwaSepoliaAutoRoutePoolProfiles } as never,
  );
  const known = poolKinds.get(pool.toLowerCase());
  if (known) return make(known);
  for (const kind of ["concentrated", "compounding"] as const) {
    try {
      const c = make(kind);
      await c.getPoolProvenance();
      poolKinds.set(pool.toLowerCase(), kind);
      return c;
    } catch { /* try the other factory */ }
  }
  throw new TradeError("This pool is not from a reviewed Ammora factory, so Ondol will not trade it.");
}

function poolErrorMessage(e: unknown): string {
  const msg = String((e as Error)?.message ?? e);
  if (/PriceRangeViolation/i.test(msg)) return "The pool has no liquidity left on this side of its price range.";
  if (/InsufficientLiquidity|ZeroLiquidity/i.test(msg)) return "The pool does not have enough liquidity for this amount.";
  return (e as { shortMessage?: string })?.shortMessage ?? msg.split("\n")[0]!;
}

export async function planPoolTrade(params: {
  market: Market;
  side: "buy" | "sell";
  amountIn: bigint;
  account: Address | null;
  slippageBps: number;
  receiveEth: boolean;
  unlimitedApproval: boolean;
}): Promise<Plan> {
  const { market: m, side, amountIn, account, slippageBps } = params;
  if (amountIn <= 0n) throw new TradeError("Enter an amount.");
  const pool = m.canonicalPool;
  const client = await poolClient(pool);
  const tokenIn = side === "buy" ? WETH : m.token;
  const recipient = account ?? "0x000000000000000000000000000000000000dEaD";
  const blockNumber = await publicClient.getBlockNumber();
  let plan;
  try {
    plan = await client.planSwapExactInput({ tokenIn, amountIn, slippageBps, recipient, deadline: await deadline(), ...(REFERRER ? { referral: REFERRER } : {}) });
  } catch (e) {
    throw new TradeError(poolErrorMessage(e));
  }
  const quote: Quote = {
    side,
    venue: "pool",
    amountIn,
    consumedIn: amountIn,
    refund: 0n,
    expectedOut: plan.quote.amountOut,
    minimumOut: plan.quote.minimumAmountOut,
    fee: plan.quote.totalFee,
    feeInQuote: plan.quote.feeToken.toLowerCase() === WETH.toLowerCase(),
    priceImpactBps: Number(plan.quote.priceImpactBps),
    graduates: false,
    blockNumber,
    warning: null,
  };
  const steps: Step[] = [];
  if (account) {
    const spender = plan.approvalRequirements[0]?.spender ?? pool;
    const [bal, allow, ethBal] = await Promise.all([balanceOf(tokenIn, account), allowance(tokenIn, account, spender), publicClient.getBalance({ address: account })]);
    if (side === "buy") {
      const shortfall = amountIn > bal ? amountIn - bal : 0n;
      if (shortfall > 0n) {
        if (shortfall > ethBal) throw new TradeError("Not enough ETH for this buy.");
        steps.push(wrapStep(shortfall));
      }
    } else if (bal < amountIn) throw new TradeError(`You hold less ${m.symbol} than that.`);
    if (allow < amountIn) steps.push(approveStep(tokenIn, spender, amountIn, side === "buy" ? "WETH" : m.symbol, params.unlimitedApproval));
    let wethBefore = 0n;
    const minimumOut = quote.minimumOut;
    steps.push({
      kind: "swap",
      label: side === "buy" ? `Buy ${m.symbol}` : `Sell ${m.symbol}`,
      send: async (w, acc) => {
        wethBefore = await balanceOf(WETH, acc);
        let fresh;
        try {
          fresh = await client.planSwapExactInput({ tokenIn, amountIn, slippageBps, recipient: acc, deadline: await deadline(), ...(REFERRER ? { referral: REFERRER } : {}) });
        } catch (e) {
          throw new TradeError(poolErrorMessage(e));
        }
        if (fresh.quote.minimumAmountOut < minimumOut) throw new TradeError("The price moved past your slippage limit. Review the new quote.");
        return w.sendTransaction({ account: acc, chain: w.chain, to: fresh.transaction.to, data: fresh.transaction.data, value: 0n });
      },
    });
    if (side === "sell" && params.receiveEth) {
      steps.push(unwrapStep(async () => {
        const now = await balanceOf(WETH, account);
        return now > wethBefore ? now - wethBefore : 0n;
      }));
    }
  }
  return { quote, steps };
}
