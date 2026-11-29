/** Fails the build if the hard-coded deployment drifts from the pinned SDK catalog. */
import { giwaSepoliaAutoRouteDeployment as d, AMMORA_PROTOCOL_TRADING_FEE_SHARE_BPS } from "@ammora-protocol/sdk";
import { CHAIN_ID, EXPLORER, LAUNCH, PROTOCOL_FEE_SHARE_BPS, WETH } from "../src/lib/constants";

const eq = (a: unknown, b: unknown, what: string) => {
  if (String(a).toLowerCase() !== String(b).toLowerCase()) throw new Error(`${what}: ${a} != ${b}`);
};
eq(CHAIN_ID, d.chain.id, "chain id");
eq(EXPLORER, d.chain.blockExplorerUrl, "explorer");
eq(WETH, d.contracts.tokens.wrappedNative, "weth");
for (const [k, v] of Object.entries(LAUNCH)) eq(v, (d.contracts.launch as Record<string, unknown>)[k], `launch.${k}`);
eq(PROTOCOL_FEE_SHARE_BPS, AMMORA_PROTOCOL_TRADING_FEE_SHARE_BPS, "protocol fee share");
console.log("constants match the SDK catalog");

import { ammoraLaunchFactoryV4Abi, ammoraLaunchPoolV4Abi, feeVaultAbi } from "@ammora-protocol/sdk";
import { toEventSelector, toFunctionSelector, type AbiEvent, type AbiFunction } from "viem";
import { curveAbi, factoryAbi, feeVaultReadAbi, launchCreatedEvent, swapEvent } from "../src/lib/abi";
const ev = (abi: readonly unknown[], name: string) => (abi as AbiEvent[]).find((x) => x.type === "event" && x.name === name)!;
const fn = (abi: readonly unknown[], name: string) => (abi as AbiFunction[]).find((x) => x.type === "function" && x.name === name)!;
eq(toEventSelector(launchCreatedEvent), toEventSelector(ev(ammoraLaunchFactoryV4Abi, "LaunchCreated")), "LaunchCreated");
eq(toEventSelector(swapEvent), toEventSelector(ev(ammoraLaunchPoolV4Abi, "Swap")), "Swap");
for (const f of curveAbi) eq(toFunctionSelector(f), toFunctionSelector(fn(ammoraLaunchPoolV4Abi, f.name)), f.name);
eq(toFunctionSelector(factoryAbi[0]), toFunctionSelector(fn(ammoraLaunchFactoryV4Abi, "feeVault")), "feeVault");
eq(toFunctionSelector(feeVaultReadAbi[0]), toFunctionSelector(fn(feeVaultAbi, "claimable")), "claimable");
console.log("ABIs match the SDK");

import { ammConcentratedPoolV3Abi, partnerArlPoolAbi } from "@ammora-protocol/sdk";
import { poolSwapCompoundingEvent, poolSwapConcentratedEvent } from "../src/lib/abi";
eq(toEventSelector(poolSwapConcentratedEvent), toEventSelector(ev(ammConcentratedPoolV3Abi, "Swap")), "concentrated Swap");
eq(toEventSelector(poolSwapCompoundingEvent), toEventSelector(ev(partnerArlPoolAbi, "Swap")), "compounding Swap");
console.log("pool events match the SDK");

import { giwaSepoliaAtomicLaunchTargets } from "@ammora-protocol/sdk";
import { FIRST_BUY_EXECUTOR } from "../src/lib/indexer";
eq(FIRST_BUY_EXECUTOR, giwaSepoliaAtomicLaunchTargets.firstBuyExecutor.toLowerCase(), "first buy executor");
console.log("first buy executor matches the SDK");
