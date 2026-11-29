/** Fails the build when a translated string is missing or its {0} placeholders do not match. */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import tr from "../src/lib/locales/tr";
import ko from "../src/lib/locales/ko";

const keys = new Set<string>();
const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (f !== "locales") walk(p); } else if (/\.tsx?$/.test(f) && f !== "i18n.ts") for (const m of readFileSync(p, "utf8").matchAll(/\bt\(("(?:[^"\\]|\\.)*")/g)) keys.add(JSON.parse(m[1]!)); } };
walk(new URL("../src", import.meta.url).pathname);
const same = new Set(["Ammora", "GitHub", "Ctrl", "Enter", "Esc", "ETH", "WETH", "Ammora SDK", "Ammora Config", "@ammora-protocol/sdk 0.3.9", "TxProvider missing", "WalletProvider missing"]);
const ph = (s: string) => [...s.matchAll(/\{\d\}/g)].map((m) => m[0]).sort().join();
let bad = 0;
for (const [name, d] of [["tr", tr], ["ko", ko]] as const) {
  for (const k of keys) {
    const v = d[k];
    if (v === undefined) { if (!same.has(k)) { console.error(`${name}: missing "${k}"`); bad++; } continue; }
    if (ph(v) !== ph(k)) { console.error(`${name}: placeholders differ for "${k}"`); bad++; }
  }
}
if (bad) { console.error(`${bad} translation problems`); process.exit(1); }
console.log(`translations complete for ${keys.size} strings`);
