import type { Address } from "viem";
import { factoryAbi, feeVaultReadAbi } from "./abi";
import { publicClient } from "./chain";
import { FACTORY, WETH } from "./constants";

let vaultCache: Address | null = null;
export async function feeVault() {
  vaultCache ??= (await publicClient.readContract({ address: FACTORY, abi: factoryAbi, functionName: "feeVault" })) as Address;
  return vaultCache;
}

/** WETH fees the fee vault holds for this wallet (creator and referral shares). */
export async function claimableFees(account: Address) {
  const vault = await feeVault();
  return (await publicClient.readContract({ address: vault, abi: feeVaultReadAbi, functionName: "claimable", args: [WETH, account] })) as bigint;
}
