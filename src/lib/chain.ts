import { createPublicClient, defineChain, fallback, http, type PublicClient } from "viem";
import { CHAIN_ID, CHAIN_NAME, EXPLORER, MULTICALL3, RPC_URL } from "./constants";

export const giwaSepolia = defineChain({
  id: CHAIN_ID,
  name: CHAIN_NAME,
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
  blockExplorers: { default: { name: "GIWA Explorer", url: EXPLORER } },
  contracts: { multicall3: { address: MULTICALL3 } },
  testnet: true,
});

export const publicClient = createPublicClient({
  chain: giwaSepolia,
  transport: fallback([http(RPC_URL, { retryCount: 2, timeout: 20_000 })]),
  pollingInterval: 2_000,
}) as PublicClient;

export const explorerTx = (h: string) => `${EXPLORER}/tx/${h}`;
export const explorerAddress = (a: string) => `${EXPLORER}/address/${a}`;

export const FAUCETS = [
  // Ordered by reliability: faucet.giwa.io refuses connections from some regions.
  { name: "Nodit faucet", url: "https://faucet.lambda256.io/giwa-sepolia" },
  { name: "Alchemy faucet", url: "https://www.alchemy.com/faucets/giwa-sepolia" },
  { name: "GIWA faucet", url: "https://faucet.giwa.io/" },
];
