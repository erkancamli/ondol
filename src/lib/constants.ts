import type { Address } from "viem";

/* Ammora's reviewed GIWA Sepolia auto-route deployment (SDK 0.3.9, slot v4-auto-route-20260917).
 * Copied here so the first page load does not need the whole SDK; scripts/check-constants.ts
 * asserts these equal the SDK catalog, and the build runs it. */
export const CHAIN_ID = 91342;
export const CHAIN_NAME = "GIWA Sepolia";
export const RPC_URL: string = (import.meta.env?.VITE_ONDOL_RPC as string | undefined) || "https://sepolia-rpc.giwa.io";
export const EXPLORER = "https://sepolia-explorer.giwa.io";
export const LAUNCH = {
  feePolicy: "0x17B44C14F640fD429740FA3220f47a567c62725C",
  factory: "0x35353a2Dab7426EcCAe6f5FB267702a542ab68fA",
  configRegistry: "0x6d043014972b87406C4757a5f2d655A24e0b0aF9",
  graduationAdapter: "0xF1A0f23036Aae88EEcecd1D9205Dd78c388fe263",
  concentratedFactory: "0x9eBD78f3839996014238728b4c9C2f2A4e6759Cb",
  concentratedPositionManager: "0x089163706d9956d7baeCeDF4eAb4aD6CcE7Ca2D6",
  compoundingFactory: "0x303EaA3BcF86283CBfe3f0E01290C11452bF91cf",
} as const satisfies Record<string, Address>;
export const FACTORY = LAUNCH.factory as Address;
export const CONFIG_REGISTRY = LAUNCH.configRegistry as Address;
export const WETH = "0x4200000000000000000000000000000000000006" as Address;
export const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as Address;
export const FACTORY_START_BLOCK = 36_220_000n;
export const LOG_SPAN = 10_000n; // the public GIWA RPC rejects wider eth_getLogs ranges
export const BLOCK_TIME_S = 1;
/** Ammora's managed concentrated template (#6). Only its economic shape is reused;
 *  every launch registers its own immutable Config owned by the creator. */
export const TEMPLATE_CONFIG_ID = 6n;
export const CORE = {
  configRegistry: LAUNCH.configRegistry as Address,
  launchFactory: LAUNCH.factory as Address,
  graduationAdapter: LAUNCH.graduationAdapter as Address,
  feePolicy: LAUNCH.feePolicy as Address,
};
/** Ammora keeps this share of curve trading fees (AMMORA_PROTOCOL_TRADING_FEE_SHARE_BPS). */
export const PROTOCOL_FEE_SHARE_BPS = 2000;

const envAddress = (v: unknown): Address | undefined =>
  typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v) ? (v as Address) : undefined;
/** Optional: address credited as referrer on swaps (protocol-defined referral share). */
export const REFERRER = envAddress(import.meta.env?.VITE_ONDOL_REFERRER);
/** Optional: launchpad partner that receives the partner share of trading fees on new launches.
 *  When unset, the creator receives both the creator and partner shares. */
export const PLATFORM_PARTNER = envAddress(import.meta.env?.VITE_ONDOL_PARTNER);
