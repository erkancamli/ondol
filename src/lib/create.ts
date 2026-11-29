/*
 * Quick Create: register a fresh immutable Config and launch the token in one transaction.
 * The economic shape comes from Ammora's managed concentrated template (#6); only the sale
 * size, graduation target and fee recipients change. Derivation follows the official
 * ammora-examples `deriveConfigFromTemplate` (MIT, AmmoraLabs).
 */
import {
  AmmoraV4MigrationMode,
  assertAmmoraV4Config,
  buildRegisterConfigAndCreateAmmoraV4Launch,
  buildSingleSegmentCurve,
  concentratedDepositQuote,
  getAmmoraV4ConfigAtBlock,
  parseAmmoraV4ConfigCreatedReceipt,
  parseAmmoraV4LaunchCreatedReceipt,
  type AmmoraV4Config,
  type AmmoraV4ConfigSnapshot,
  type AmmoraV4Segment,
} from "@ammora-protocol/sdk";
import { zeroAddress, type Address, type TransactionReceipt } from "viem";
import { publicClient } from "./chain";
import { CONFIG_REGISTRY, FACTORY, PLATFORM_PARTNER, TEMPLATE_CONFIG_ID } from "./constants";
import { priceFromSqrt } from "./format";

let templateCache: AmmoraV4ConfigSnapshot | null = null;
export async function loadTemplate() {
  if (templateCache) return templateCache;
  const block = await publicClient.getBlockNumber();
  templateCache = await getAmmoraV4ConfigAtBlock(publicClient, CONFIG_REGISTRY, TEMPLATE_CONFIG_ID, block);
  return templateCache;
}

export type Economics = {
  config: AmmoraV4Config;
  curve: readonly AmmoraV4Segment[];
  totalSupply: bigint;
  saleSupply: bigint;
  poolSupply: bigint;
  startPrice: number; // ETH per token
  graduationPrice: number;
  startMcap: number; // ETH
  graduationMcap: number;
  tradingFeeBps: number;
  creatorShareBps: number; // of non-protocol fees
  postGraduationFeeBps: number;
  decimals: number;
};

export function deriveEconomics(template: AmmoraV4ConfigSnapshot, creator: Address, saleTokens: bigint, threshold: bigint): Economics {
  const t = template.config;
  if (t.migrationMode !== AmmoraV4MigrationMode.Concentrated) throw new Error("Template must graduate into a concentrated pool.");
  const partner = PLATFORM_PARTNER ?? creator;
  const decimals = t.tokenDecimals;
  const saleSupply = saleTokens * 10n ** BigInt(decimals);
  // Scale the start price with the graduation target so every preset keeps the template's
  // curve shape (about 10x from first buy to graduation, ~19% of supply seeded into the pool).
  const k = (threshold * 10n ** 12n) / t.migrationQuoteThreshold;
  const startSqrtPrice = (t.startSqrtPrice * isqrt(k)) / 10n ** 6n;
  const curve = buildSingleSegmentCurve(startSqrtPrice, saleSupply, threshold);
  const seg = curve[0]!;
  const range = { sqrtPriceX64: seg.upperSqrtPrice, sqrtMinPriceX64: seg.lowerSqrtPrice, sqrtMaxPriceX64: seg.upperSqrtPrice * 2n };
  const quoteFee = (threshold * BigInt(t.migrationQuoteFeeBps)) / 10_000n;
  const destination = concentratedDepositQuote(range, { quoteAmount: threshold - quoteFee });
  const v = t.lockedBaseVesting;
  const lockedBase = v.cliffUnlockAmount + v.amountPerPeriod * BigInt(v.numberOfPeriods);
  const config: AmmoraV4Config = {
    ...t,
    startSqrtPrice,
    partnerRecipient: partner,
    leftoverReceiver: partner,
    liquidityDistribution: { ...t.liquidityDistribution, partner },
    totalSupply: saleSupply + destination.baseAmount + lockedBase,
    migrationQuoteThreshold: threshold,
    migrationBaseThreshold: destination.baseAmount,
    postMigrationSqrtMinPrice: range.sqrtMinPriceX64,
    postMigrationSqrtMaxPrice: range.sqrtMaxPriceX64,
    postMigrationLiquidity: destination.liquidity,
  };
  assertAmmoraV4Config(config, curve);
  const supplyTokens = Number(config.totalSupply) / 10 ** decimals;
  const startPrice = priceFromSqrt(seg.lowerSqrtPrice, decimals);
  const graduationPrice = priceFromSqrt(seg.upperSqrtPrice, decimals);
  return {
    config,
    curve,
    totalSupply: config.totalSupply,
    saleSupply,
    poolSupply: destination.baseAmount,
    startPrice,
    graduationPrice,
    startMcap: startPrice * supplyTokens,
    graduationMcap: graduationPrice * supplyTokens,
    tradingFeeBps: t.cliffFeeBps,
    creatorShareBps: PLATFORM_PARTNER ? t.creatorShareOfNonProtocolBps : 10_000,
    postGraduationFeeBps: t.postMigrationFeeBps,
    decimals,
  };
}

export function buildLaunchTx(e: Economics, name: string, symbol: string, metadataURI: string) {
  const tx = buildRegisterConfigAndCreateAmmoraV4Launch(e.config, e.curve, {
    name,
    symbol,
    metadataURI,
    creatorMetadataURI: metadataURI,
    tokenDecimals: e.decimals,
    callback: zeroAddress,
    callbackData: "0x",
  });
  return { to: FACTORY, data: tx.data, value: tx.value };
}

export function parseLaunchReceipt(receipt: TransactionReceipt) {
  const cfg = parseAmmoraV4ConfigCreatedReceipt(receipt, CONFIG_REGISTRY);
  const launch = parseAmmoraV4LaunchCreatedReceipt(receipt, FACTORY);
  if (launch.configId !== cfg.configId) throw new Error("Launch and Config in the receipt do not match.");
  return { configId: cfg.configId, token: launch.token, curve: launch.curve };
}

function isqrt(n: bigint): bigint {
  if (n < 2n) return n;
  let x = n, y = (x + 1n) / 2n;
  while (y < x) { x = y; y = (x + n / x) / 2n; }
  return x;
}
