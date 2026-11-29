# Kiln

A token launchpad and exchange for the GIWA Sepolia testnet, built on the [Ammora SDK](https://www.npmjs.com/package/@ammora-protocol/sdk).

**Live:** https://erkancamli.github.io/kiln/

## What it does

- **Launch** a token in one transaction. Kiln derives a fresh, immutable Ammora V4 Config from Ammora's managed concentrated template, scales the curve to the graduation target you pick (0.05, 0.25 or 1 ETH), and calls `registerConfigAndCreateLaunch` on Ammora's reviewed GIWA factory. No creation fee, no team allocation. The image is resized in the browser and stored on chain in the token metadata.
- **Trade on the bonding curve** with `AmmoraV4LaunchCurveClient`: quote, slippage bound, fresh re-quote right before signing, and a step runner that wraps ETH, approves the exact amount and swaps. Sells can unwrap the proceeds back to ETH.
- **Graduate**: the buy that fills the curve is detected with `classifyAmmoraV4ExactInputFill` (unused input is returned and unwrapped), then anyone can send the permissionless `migrate` through `planMigrateAtBlock`.
- **Trade after graduation** in the token's Ammora concentrated or compounding pool through `DammV2Client`, after a provenance check against the reviewed factory catalog.
- **Claim fees**: creators claim their share of trading fees from the Ammora fee vault (`buildClaimFeeVaultFor`) and receive ETH.
- **Explore** every token from Ammora's GIWA launch factory with live market cap, 24h volume and change, a price chart and the full trade history.

## How the data works

There is no backend. `scripts/snapshot.ts` indexes `LaunchCreated` and `Swap` events and curve state from the public GIWA RPC into `public/data/snapshot.json`; a GitHub Action refreshes it hourly. In the browser Kiln loads the snapshot and then catches up to the chain head, polling every few seconds.

## Development

```sh
npm install
npm run dev
npx tsx scripts/snapshot.ts   # refresh the snapshot
npm run build
```

Optional build variables: `VITE_KILN_REFERRER` (referrer credited on swaps), `VITE_KILN_PARTNER` (launchpad partner fee recipient for new launches; when unset, creators receive the partner share too).

## Credits

Config derivation follows `deriveConfigFromTemplate` from [AmmoraLabs/ammora-examples](https://github.com/AmmoraLabs/ammora-examples) (MIT). Testnet only: tokens on Kiln have no value.

## License

MIT, ecamli
