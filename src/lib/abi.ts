import { parseAbi, parseAbiItem } from "viem";

/* The few Ammora V4 signatures the indexer and read paths need, so the explore pages load
 * without the full SDK. scripts/check-constants.ts compares them with the SDK ABIs. */
export const launchCreatedEvent = parseAbiItem(
  "event LaunchCreated(address indexed token, address indexed curve, address indexed creator, uint256 configId, bytes32 configHash, uint16 protocolVersion, string metadataURI)",
);
export const swapEvent = parseAbiItem(
  "event Swap(address indexed trader, bool indexed baseForQuote, bool exactInput, uint256 amountIn, uint256 amountOut, uint256 fee, uint256 amountLeft, uint128 nextSqrtPrice, address recipient)",
);
export const curveAbi = parseAbi([
  "function status() view returns (uint8)",
  "function sqrtPrice() view returns (uint128)",
  "function baseReserve() view returns (uint256)",
  "function quoteReserve() view returns (uint256)",
  "function migrationQuoteThreshold() view returns (uint256)",
  "function canonicalPool() view returns (address)",
  "function currentFeeBps() view returns (uint16)",
]);
export const factoryAbi = parseAbi(["function feeVault() view returns (address)"]);
export const feeVaultReadAbi = parseAbi(["function claimable(address token, address beneficiary) view returns (uint256)"]);

/** Graduated pool swaps: concentrated and compounding pools emit different Swap layouts. */
export const poolSwapConcentratedEvent = parseAbiItem(
  "event Swap(address indexed sender, address indexed tokenIn, uint256 amountIn, uint256 amountOut, uint256 protocolFee, uint256 protocolFee2, uint256 referralFee, uint256 creatorFee, uint256 lpFee, uint128 sqrtPrice, address indexed recipient)",
);
export const poolSwapCompoundingEvent = parseAbiItem(
  "event Swap(address indexed sender, address indexed tokenIn, uint256 amountIn, uint256 amountOut, uint256 protocolFee, uint256 protocolFee2, uint256 creatorFee, uint256 referralFee, uint256 claimingFee, uint256 compoundingFee, uint128 sqrtPrice, address indexed recipient)",
);
export const transferEvent = parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)");
export const poolAbi = parseAbi(["function sqrtPrice() view returns (uint128)"]);
