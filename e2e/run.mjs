/*
 * End to end test on a local fork of GIWA Sepolia.
 * Launches a token with a first buy, buys, sells, fills the curve, graduates it, buys in the pool,
 * checks holders, the trust card, the profile and the leaderboard, then claims creator fees.
 * The injected test wallet signs with a funded fork account and can bundle calls (EIP-5792).
 *
 *   cd e2e && npm ci && npx playwright install chromium && node run.mjs
 * Env: E2E_BATCH=0 to test one confirmation per step; E2E_CHROME=/path/to/chrome to use a local browser.
 */
import { spawn, execSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { extname, join } from "node:path";
import { chromium } from "playwright";

const ROOT = new URL("..", import.meta.url).pathname;
const HERE = new URL(".", import.meta.url).pathname;
const RPC = process.env.E2E_RPC || "http://127.0.0.1:8545";
const PORT = 4180;
const BATCH = process.env.E2E_BATCH !== "0";
const ACCOUNT = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";
const SHOTS = join(HERE, "shots");
const TICKER = `E2E${Date.now().toString(36).slice(-4).toUpperCase()}`;
mkdirSync(SHOTS, { recursive: true });

const rpc = async (method, params = []) => {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message);
  return j.result;
};

// 1. Fork node
let node = null;
try { await rpc("eth_chainId"); console.log("using running node on 8545"); } catch {
  const saved = JSON.parse(readFileSync(join(ROOT, "public/data/snapshot.json"), "utf8"));
  node = spawn("npx", ["hardhat", "node", "--port", "8545"], { cwd: HERE, stdio: ["ignore", "ignore", "inherit"], detached: true, env: { ...process.env, FORK_BLOCK: String(saved.lastBlock) } });
  for (let i = 0; i < 120; i++) { try { await rpc("eth_chainId"); break; } catch { await new Promise((r) => setTimeout(r, 1000)); } }
  console.log("fork node up");
}
await rpc("evm_setIntervalMining", [1000]);
const head = parseInt(await rpc("eth_blockNumber"), 16);

// 2. Build the site against the fork, with the saved data clamped below the fork's head
execSync("npx vite build --outDir e2e/dist", { cwd: ROOT, stdio: "inherit", env: { ...process.env, VITE_ONDOL_RPC: RPC, VITE_ONDOL_LITE: "1" } });
const snapPath = join(HERE, "dist/data/snapshot.json");
const snap = JSON.parse(readFileSync(snapPath, "utf8"));
if (snap.lastBlock >= head) { snap.lastBlock = head - 5; }
const snapBody = JSON.stringify(snap);
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".woff": "font/woff", ".webmanifest": "application/manifest+json" };
const server = createServer((req, res) => {
  const path = decodeURIComponent((req.url || "/").split("?")[0]);
  if (path.endsWith("/data/snapshot.json")) { res.writeHead(200, { "content-type": "application/json" }); res.end(snapBody); return; }
  const file = join(HERE, "dist", path === "/" ? "index.html" : path);
  if (!existsSync(file)) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { "content-type": types[extname(file)] || "application/octet-stream" });
  res.end(readFileSync(file));
}).listen(PORT);

// 3. Browser with an injected wallet
const INJECT = `(() => {
  const ACCOUNT = ${JSON.stringify(ACCOUNT)};
  const BATCH = ${BATCH};
  const calls = {};
  let id = 0;
  const rpc = async (method, params) => {
    const r = await fetch(${JSON.stringify(RPC)}, { method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify({ jsonrpc: '2.0', id: ++id, method, params: params || [] }) });
    const j = await r.json();
    if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; e.data = j.error.data; throw e; }
    return j.result;
  };
  const provider = {
    request: async ({ method, params }) => {
      window.__walletCalls = (window.__walletCalls || []).concat([method]);
      if (method === 'eth_requestAccounts' || method === 'eth_accounts') return [ACCOUNT];
      if (method === 'eth_chainId') return '0x164ce';
      if (method === 'wallet_switchEthereumChain' || method === 'wallet_addEthereumChain' || method === 'wallet_revokePermissions') return null;
      if (method === 'wallet_getCapabilities') {
        if (!BATCH) throw Object.assign(new Error('Method not supported'), { code: 4200 });
        return { '0x164ce': { atomic: { status: 'supported' } } };
      }
      if (method === 'wallet_sendCalls') {
        const p = params[0];
        const hashes = [];
        for (const c of p.calls) hashes.push(await rpc('eth_sendTransaction', [{ from: ACCOUNT, to: c.to, data: c.data || '0x', value: c.value || '0x0' }]));
        const cid = '0x' + Math.random().toString(16).slice(2).padEnd(64, '0');
        calls[cid] = hashes;
        window.__bundles = (window.__bundles || 0) + 1;
        return { id: cid };
      }
      if (method === 'wallet_getCallsStatus') {
        const hashes = calls[params[0]] || [];
        const receipts = [];
        for (const h of hashes) { const r = await rpc('eth_getTransactionReceipt', [h]); if (!r) return { version: '2.0.0', id: params[0], chainId: '0x164ce', status: 100, atomic: true }; receipts.push(r); }
        const ok = receipts.every((r) => r.status === '0x1');
        return { version: '2.0.0', id: params[0], chainId: '0x164ce', status: ok ? 200 : 500, atomic: true, receipts: receipts.map((r) => ({ logs: r.logs, status: r.status, blockHash: r.blockHash, blockNumber: r.blockNumber, gasUsed: r.gasUsed, transactionHash: r.transactionHash })) };
      }
      return rpc(method, params);
    },
    on: () => {}, removeListener: () => {},
  };
  const info = { uuid: 'test-wallet', name: 'Test Wallet', icon: '', rdns: 'test.wallet' };
  const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }));
  window.addEventListener('eip6963:requestProvider', announce);
  announce();
})();`;

const browser = await chromium.launch(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME, args: ["--no-sandbox"] } : {});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: "en-US", serviceWorkers: "block" });
await ctx.addInitScript(INJECT);
const pg = await ctx.newPage();
const errors = [];
pg.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
pg.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });

let failed = 0;
const check = (cond, what) => { console.log(`${cond ? "PASS" : "FAIL"} ${what}`); if (!cond) failed++; };
const shot = (name) => pg.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: true });
const text = async (sel) => (await pg.locator(sel).first().innerText()).replace(/\s+/g, " ");

async function run(label) {
  for (let i = 0; i < 600; i++) {
    const done = await pg.locator(".modal .btn-primary", { hasText: "Done" }).count();
    const fail = await pg.locator(".modal .error-text").count();
    if (done || fail) {
      const body = await text(".modal");
      await shot(`run-${label}`);
      check(done && !fail, `${label}: ${body.slice(0, 160)}`);
      if (done) await pg.getByRole("button", { name: "Done" }).click();
      else await pg.locator(".modal .btn-primary", { hasText: "Close" }).click();
      await pg.waitForTimeout(1500);
      return !!done && !fail;
    }
    await pg.waitForTimeout(500);
  }
  check(false, `${label}: timed out`);
  return false;
}

try {
  const base = `http://127.0.0.1:${PORT}/`;
  await pg.goto(base + "#/create", { waitUntil: "load" });
  await pg.waitForTimeout(5000);
  await pg.getByRole("button", { name: "Connect wallet" }).first().click();
  await pg.getByRole("button", { name: "Test Wallet" }).click();
  await pg.waitForTimeout(1000);

  // Launch with a first buy
  await pg.getByRole("textbox", { name: "Name" }).fill(`Ondol test ${TICKER}`);
  await pg.getByRole("textbox", { name: "Ticker" }).fill(TICKER);
  await pg.getByPlaceholder("What is this token for?").fill("End to end test token on a GIWA fork.");
  await pg.getByPlaceholder("https://", { exact: true }).fill("https://example.com");
  await pg.getByLabel("First buy in ETH").fill("0.005");
  await pg.locator(".fb-out").waitFor({ timeout: 90_000 });
  const expected = (await text(".fb-out")).match(/about ([\d.,]+[KMB]?)/)?.[1];
  await pg.getByRole("button", { name: `Launch and buy ${TICKER}` }).click();
  if (!(await run("launch-with-first-buy"))) throw new Error("launch failed");
  await pg.waitForURL(/#\/t\/0x/);
  await pg.waitForTimeout(8000);
  const first = await text(".table tbody tr");
  check(first.includes(expected ?? "?") && first.includes("You"), `first buy row shows the buyer and ${expected} tokens: ${first}`);

  // Holders and trust card
  await pg.getByRole("tab", { name: /Holders/ }).click();
  await pg.waitForTimeout(800);
  const holders = await text(".panel .table-wrap");
  check(/Bonding curve/.test(holders) && /Creator/.test(holders), "holders list labels the curve and the creator");
  check(await pg.locator(".trust .tc").count() >= 5, "trust card shows its checks");
  await pg.getByRole("tab", { name: "Trades" }).click();

  // Buy, sell
  await pg.getByLabel("Amount in ETH").fill("0.01");
  await pg.waitForTimeout(3000);
  await pg.locator(".trade .btn-block").click();
  await run("buy");
  const bundlesAfterBuy = await pg.evaluate("window.__bundles || 0");
  if (BATCH) check(bundlesAfterBuy >= 2, `wrap, approve and buy went out as one confirmation (bundles so far: ${bundlesAfterBuy})`);
  await pg.getByRole("tab", { name: "Sell" }).click();
  await pg.getByRole("button", { name: "50%" }).click();
  await pg.waitForTimeout(3000);
  await pg.locator(".trade .btn-block").click();
  await run("sell");

  // Fill the curve, graduate, buy in the pool
  await pg.getByRole("tab", { name: "Buy" }).click();
  await pg.getByLabel("Amount in ETH").fill("0.06");
  await pg.waitForTimeout(3500);
  check(await pg.locator(".note-gold").count() > 0, "graduation notice shown for a buy that fills the curve");
  await pg.locator(".trade .btn-block").click();
  await run("buy-to-graduation");
  await pg.getByRole("button", { name: `Graduate ${TICKER}` }).click();
  await run("graduate");
  await pg.waitForTimeout(3000);
  await pg.getByLabel("Amount in ETH").fill("0.002");
  await pg.waitForTimeout(4000);
  check((await text(".trade")).includes("Ammora pool"), "quotes now route through the Ammora pool");
  await pg.locator(".trade .btn-block").click();
  await run("pool-buy");
  await pg.waitForTimeout(8000);
  const trades = await text(".table tbody");
  check(/Pool/.test(trades) && /Curve/.test(trades), "trade list shows curve and pool trades");
  await shot("token-after");

  // Profile, leaderboard, portfolio claim
  await pg.goto(base + `#/u/${ACCOUNT}`);
  await pg.waitForTimeout(3000);
  check(/Tokens created/.test(await text(".tp-stats")), "profile page shows stats");
  await pg.goto(base + "#/leaderboard");
  await pg.waitForTimeout(2500);
  check(await pg.locator(".lb-you").count() === 1, "leaderboard shows your rank");
  await pg.goto(base + "#/portfolio");
  const claim = pg.getByRole("button", { name: "Claim as ETH" });
  let enabled = false;
  for (let i = 0; i < 60 && !enabled; i++) { await pg.waitForTimeout(1000); enabled = await claim.isEnabled(); }
  await shot("portfolio");
  if (enabled) { await claim.click(); await run("claim-fees"); } else check(false, "claim button enabled");
} catch (e) {
  failed++;
  console.log("FAIL", e.message);
  await shot("crash").catch(() => {});
} finally {
  check(errors.length === 0, `no page errors${errors.length ? ": " + errors.slice(0, 5).join(" | ") : ""}`);
  await browser.close();
  server.close();
  if (node) { try { process.kill(-node.pid, "SIGTERM"); } catch { node.kill(); } }
}
console.log(failed ? `${failed} checks failed` : "all checks passed");
process.exit(failed ? 1 : 0);
