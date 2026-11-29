import { giwaSepoliaAutoRouteDeployment } from "@ammora-protocol/sdk";
import type { Address } from "viem";

const d = giwaSepoliaAutoRouteDeployment;

export const CHAIN_ID = d.chain.id; // 91342
export const CHAIN_NAME = d.chain.name;
export const RPC_URL: string = (import.meta.env?.VITE_ONDOL_RPC as string | undefined) || d.chain.rpcUrls[0]!;
export const EXPLORER = d.chain.blockExplorerUrl ?? "https://sepolia-explorer.giwa.io";
export const LAUNCH = d.contracts.launch;
export const FACTORY = d.contracts.launch.factory as Address;
export const CONFIG_REGISTRY = d.contracts.launch.configRegistry as Address;
export const WETH = d.contracts.tokens.wrappedNative as Address;
export const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as Address;
export const FACTORY_START_BLOCK = 36_220_000n;
export const LOG_SPAN = 10_000n; // the public GIWA RPC rejects wider eth_getLogs ranges
export const BLOCK_TIME_S = 1;
/** Ammora's managed concentrated template (#6). Only its economic shape is reused;
 *  every launch registers its own immutable Config owned by the creator. */
export const TEMPLATE_CONFIG_ID = 6n;
export const CORE = {
  configRegistry: d.contracts.launch.configRegistry as Address,
  launchFactory: d.contracts.launch.factory as Address,
  graduationAdapter: d.contracts.launch.graduationAdapter as Address,
  feePolicy: d.contracts.launch.feePolicy as Address,
};
export const DEPLOYMENT = d;

const envAddress = (v: unknown): Address | undefined =>
  typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v) ? (v as Address) : undefined;
/** Optional: address credited as referrer on swaps (protocol-defined referral share). */
export const REFERRER = envAddress(import.meta.env?.VITE_ONDOL_REFERRER);
/** Optional: launchpad partner that receives the partner share of trading fees on new launches.
 *  When unset, the creator receives both the creator and partner shares. */
export const PLATFORM_PARTNER = envAddress(import.meta.env?.VITE_ONDOL_PARTNER);
