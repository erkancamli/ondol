import { t } from "../lib/i18n";
import { useEffect, useMemo, useState } from "react";
import type { Address } from "viem";
import { useWallet } from "../lib/wallet";
import { useTx, explainError } from "../lib/tx";
import { useData } from "../lib/data";
import { publicClient, FAUCETS } from "../lib/chain";
import { PLATFORM_PARTNER, PROTOCOL_FEE_SHARE_BPS } from "../lib/constants";
import { buildLaunchTx, deriveEconomics, loadTemplate, parseLaunchReceipt, type Economics } from "../lib/create";
import { buildMetadataURI } from "../lib/metadata";
import { compact, eth, fmtPct, num } from "../lib/format";
import { href, navigate } from "../lib/router";
import { ExtLink, Spinner, Tiles, TokenAvatar } from "../ui";
import { approveCallStep, wrapStep, type Step } from "../lib/steps";
import { formatUnits } from "viem";
import { WETH } from "../lib/constants";
import { expectedFirstBuy, FIRST_BUY_EXECUTOR, planFirstBuy, sendPlanned, wethState } from "../lib/firstbuy";
import { parseAmount, trimDecimal } from "../lib/format";

const SIZES = [
  { id: "s", label: t("Small"), target: 5n * 10n ** 16n, note: t("Graduates fast. Good for a test or a small community.") },
  { id: "m", label: t("Medium"), target: 25n * 10n ** 16n, note: t("A balanced curve for most launches.") },
  { id: "l", label: t("Large"), target: 10n ** 18n, note: t("Needs more buyers before it graduates.") },
] as const;
const SALE_TOKENS = 800_000_000n;
const DRAFT = "ondol.draft";

type Form = { name: string; symbol: string; description: string; image: string; website: string; x: string; telegram: string; size: "s" | "m" | "l" };
const blank: Form = { name: "", symbol: "", description: "", image: "", website: "", x: "", telegram: "", size: "s" };
const FIRST_BUY_CHIPS = ["0.001", "0.005", "0.01"];

function loadDraft(): Form {
  try { return { ...blank, ...JSON.parse(localStorage.getItem(DRAFT) ?? "{}") }; } catch { return blank; }
}

const httpsOk = (s: string) => {
  if (!s) return true;
  try { return new URL(s).protocol === "https:"; } catch { return false; }
};

export default function Create() {
  const { account, openPicker, wrongChain, switchChain } = useWallet();
  const { start } = useTx();
  const { addLocalLaunch } = useData();
  const [f, setF] = useState<Form>(loadDraft);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [template, setTemplate] = useState<Awaited<ReturnType<typeof loadTemplate>> | null>(null);
  const [tplErr, setTplErr] = useState<string | null>(null);
  const [imgErr, setImgErr] = useState<string | null>(null);
  const [simErr, setSimErr] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [bal, setBal] = useState<bigint | null>(null);
  const [buy, setBuy] = useState("");

  useEffect(() => { loadTemplate().then(setTemplate).catch((e) => setTplErr(explainError(e))); }, []);
  useEffect(() => { try { localStorage.setItem(DRAFT, JSON.stringify(f)); } catch { /* ignore */ } }, [f]);
  useEffect(() => { if (account) publicClient.getBalance({ address: account }).then(setBal).catch(() => {}); }, [account]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const size = SIZES.find((s) => s.id === f.size)!;

  const econ: Economics | null = useMemo(() => {
    if (!template) return null;
    try {
      return deriveEconomics(template, (account ?? "0x000000000000000000000000000000000000dEaD") as Address, SALE_TOKENS, size.target);
    } catch { return null; }
  }, [template, account, size.target]);

  const errors = {
    name: !f.name.trim() ? "Give your token a name." : f.name.trim().length > 32 ? "Keep the name under 32 characters." : null,
    symbol: !f.symbol.trim() ? t("Pick a ticker.") : !/^[A-Z0-9]{2,10}$/.test(f.symbol) ? t("Use 2 to 10 capital letters or digits.") : null,
    description: f.description.length > 280 ? t("Keep the description under 280 characters.") : null,
    website: httpsOk(f.website) ? null : t("Use a full https:// link."),
    x: httpsOk(f.x) ? null : t("Use a full https:// link."),
    telegram: httpsOk(f.telegram) ? null : t("Use a full https:// link."),
  };
  const buyRaw = buy.trim() ? parseAmount(buy, 18) : 0n;
  const firstBuy = econ && buyRaw && buyRaw > 0n ? expectedFirstBuy(econ, buyRaw) : null;
  const buyErr = buy.trim() && buyRaw === null ? t("Enter an amount like 0.005.")
    : firstBuy?.capped ? t("That is more than the whole curve sells. Pick a smaller amount.")
    : buyRaw && bal !== null && buyRaw + 3n * 10n ** 14n > bal ? t("Not enough ETH for this buy plus gas.")
    : null;
  const valid = Object.values(errors).every((e) => !e) && !!econ && !buyErr;
  const metadataURI = buildMetadataURI({
    name: f.name.trim(), symbol: f.symbol, description: f.description.trim() || undefined, image: f.image || undefined,
    website: f.website || undefined, x: f.x || undefined, telegram: f.telegram || undefined,
  });

  const onImage = async (file: File | undefined) => {
    setImgErr(null);
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.type)) { setImgErr(t("Use a PNG, JPG, WebP or GIF image.")); return; }
    try { set("image", await shrinkImage(file)); } catch { setImgErr(t("Could not read that image. Try another file.")); }
  };

  const launch = async () => {
    setTouched({ name: true, symbol: true, description: true, website: true, x: true, telegram: true });
    if (!valid || !econ) return;
    if (!account) { openPicker(true); return; }
    if (wrongChain) { await switchChain(); return; }
    setSimErr(null);
    setChecking(true);
    const e2 = deriveEconomics(template!, account, SALE_TOKENS, size.target);
    let created: { token: Address; curve: Address } | null = null;
    const steps: Step[] = [];
    if (buyRaw && buyRaw > 0n) {
      const exp = expectedFirstBuy(e2, buyRaw);
      const minOut = (exp.base * 97n) / 100n;
      let planned: Awaited<ReturnType<typeof planFirstBuy>> | null = null;
      let w: Awaited<ReturnType<typeof wethState>>;
      try { w = await wethState(account); } catch (e) { setSimErr(explainError(e)); setChecking(false); return; }
      setChecking(false);
      if (w.bal < buyRaw) steps.push(wrapStep(buyRaw - w.bal));
      if (w.allowance < buyRaw) {
        steps.push(approveCallStep(WETH, FIRST_BUY_EXECUTOR, buyRaw, t("Let Ammora's launch contract use {0} WETH", trimDecimal(formatUnits(buyRaw, 18), 6))));
      }
      steps.push({
        kind: "create",
        label: t("Create {0} and buy the first {1} tokens", f.symbol, compact(Number(exp.base) / 10 ** e2.decimals)),
        prepareLabel: t("Waiting for the network to confirm your approval"),
        prepare: async () => { planned = await planFirstBuy(account, e2, { name: f.name.trim(), symbol: f.symbol, metadataURI }, buyRaw, minOut); },
        send: async (wc, acc) => sendPlanned(wc as never, acc, planned ?? await planFirstBuy(acc, e2, { name: f.name.trim(), symbol: f.symbol, metadataURI }, buyRaw, minOut)),
      });
    } else {
      const tx = buildLaunchTx(e2, f.name.trim(), f.symbol, metadataURI);
      try {
        await publicClient.call({ account, ...tx });
      } catch (e) {
        setSimErr(explainError(e));
        setChecking(false);
        return;
      }
      setChecking(false);
      steps.push({
        kind: "create",
        label: t("Create {0} and its bonding curve", f.symbol),
        send: (w, acc) => w.sendTransaction({ account: acc, chain: w.chain, to: tx.to, data: tx.data, value: tx.value }),
      });
    }
    const ok = await start(t("Launch {0}", f.symbol), steps, {
      onDone: async (receipts) => {
        const receipt = receipts[receipts.length - 1];
        const r = parseLaunchReceipt(receipt!);
        created = { token: r.token, curve: r.curve };
        await addLocalLaunch(r.curve, r.token, account, Number(receipt!.blockNumber), receipt!.transactionHash, r.configId.toString(), metadataURI);
        return (
          <div>
            <p>{t("{0} is live on its bonding curve.", f.name)}{buyRaw ? t(" Your first buy went through in the same transaction.") : ""}</p>
            <p className="muted">{t("Share it so the first buyers can find it.")}</p>
          </div>
        );
      },
    });
    if (ok && created) {
      try { localStorage.removeItem(DRAFT); } catch { /* ignore */ }
      navigate(href.token((created as { token: Address }).token));
    }
  };

  const err = (k: keyof typeof errors) => (touched[k] && errors[k] ? <span className="field-err">{errors[k]}</span> : null);
  const protocolPct = PROTOCOL_FEE_SHARE_BPS / 100;
  const creatorPct = econ ? (100 - protocolPct) * (econ.creatorShareBps / 10_000) : 0;

  return (
    <div className="page create">
      <div className="page-head"><div>
        <h1>{t("Create a token")}</h1>
        <p>{t("One transaction sets up your token, its supply and its bonding curve on GIWA. No creation fee, only gas.")}</p>
      </div></div>
      <div className="create-grid">
        <form className="create-form" onSubmit={(e) => { e.preventDefault(); void launch(); }} noValidate>
          <fieldset className="panel">
            <legend><span className="stepn">1</span>{t("Your token")}</legend>
            <div className="two">
              <label className="input">
                <span>{t("Name")}</span>
                <input value={f.name} maxLength={32} onChange={(e) => set("name", e.target.value)} onBlur={() => setTouched((t) => ({ ...t, name: true }))} placeholder={t("Roof Tile")} />
                {err("name")}
              </label>
              <label className="input">
                <span>{t("Ticker")}</span>
                <input value={f.symbol} maxLength={10} onChange={(e) => set("symbol", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} onBlur={() => setTouched((t) => ({ ...t, symbol: true }))} placeholder="TILE" />
                {err("symbol")}
              </label>
            </div>
            <label className="input">
              <span>{t("Description ")}<em>{t("optional")}</em></span>
              <textarea rows={3} value={f.description} maxLength={280} onChange={(e) => set("description", e.target.value)} onBlur={() => setTouched((t) => ({ ...t, description: true }))} placeholder={t("What is this token for?")} />
              <span className="count">{f.description.length}/280</span>
              {err("description")}
            </label>
            <div className="input">
              <span>{t("Image ")}<em>{t("optional")}</em></span>
              <div className="img-pick">
                <TokenAvatar seed={f.symbol || "ondol"} image={f.image || undefined} symbol={f.symbol} size={56} />
                <label className="btn btn-ghost btn-sm">
                  {t("Upload image")}<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden onChange={(e) => void onImage(e.target.files?.[0])} />
                </label>
                {f.image && <button type="button" className="link-btn" onClick={() => set("image", "")}>{t("Remove")}</button>}
              </div>
              <span className="hint">{t("Ondol shrinks it to 128 pixels and stores it with the token on chain, so it never disappears.")}</span>
              {imgErr && <span className="field-err">{imgErr}</span>}
            </div>
          </fieldset>

          <fieldset className="panel">
            <legend><span className="stepn">2</span>{t("Links ")}<em>{t("optional")}</em></legend>
            <label className="input"><span>{t("Website")}</span><input value={f.website} onChange={(e) => set("website", e.target.value.trim())} onBlur={() => setTouched((t) => ({ ...t, website: true }))} placeholder="https://" />{err("website")}</label>
            <div className="two">
              <label className="input"><span>X</span><input value={f.x} onChange={(e) => set("x", e.target.value.trim())} onBlur={() => setTouched((t) => ({ ...t, x: true }))} placeholder="https://x.com/…" />{err("x")}</label>
              <label className="input"><span>{t("Telegram")}</span><input value={f.telegram} onChange={(e) => set("telegram", e.target.value.trim())} onBlur={() => setTouched((t) => ({ ...t, telegram: true }))} placeholder="https://t.me/…" />{err("telegram")}</label>
            </div>
          </fieldset>

          <fieldset className="panel">
            <legend><span className="stepn">3</span>{t("Graduation target")}</legend>
            <p className="hint">{t("How much ETH buyers put into the curve before your token moves into its Ammora pool.")}</p>
            <div className="sizes" role="radiogroup">
              {SIZES.map((s) => {
                const e = template ? safeEcon(template, account, s.target) : null;
                return (
                  <label key={s.id} className={`size${f.size === s.id ? " on" : ""}`}>
                    <input type="radio" name="size" checked={f.size === s.id} onChange={() => set("size", s.id)} />
                    <span className="size-top"><strong>{s.label}</strong><span>{eth(Number(s.target) / 1e18, 2)}</span></span>
                    <span className="size-note">{s.note}</span>
                    {e && <span className="size-mc">{t("Market cap {0} at launch, {1} at graduation", eth(e.startMcap, 3), eth(e.graduationMcap, 3))}</span>}
                  </label>
                );
              })}
            </div>
          </fieldset>

          <fieldset className="panel">
            <legend><span className="stepn">4</span>{t("Your first buy ")}<em>{t("optional")}</em></legend>
            <p className="hint">{t("Buy your own token in the same transaction that creates it. Nobody can buy before you, so bots cannot jump ahead of the first price.")}</p>
            <div className="fb-row">
              <label className="input amount fb-input">
                <span className="sr-only">{t("ETH to spend on your first buy")}</span>
                <input inputMode="decimal" value={buy} onChange={(e) => setBuy(e.target.value.replace(",", "."))} placeholder="0.0" aria-label={t("First buy in ETH")} />
                <span className="unit">{t("ETH")}</span>
              </label>
              <div className="chips">
                {FIRST_BUY_CHIPS.map((c) => <button key={c} type="button" className={`chip${buy === c ? " on" : ""}`} onClick={() => setBuy(buy === c ? "" : c)}>{c}</button>)}
                {buy && <button type="button" className="link-btn" onClick={() => setBuy("")}>{t("Skip")}</button>}
              </div>
            </div>
            {buyErr ? <span className="field-err">{buyErr}</span> : firstBuy && econ ? (
              <p className="fb-out">{t("You get about {0} {1}, {2}% of the supply.", compact(Number(firstBuy.base) / 10 ** econ.decimals), f.symbol || t("tokens"), num(firstBuy.sharePct, 2))} {t("The {0}% curve fee applies. Your wallet asks for up to three signatures: wrap ETH, allow the launch contract to use it, then launch.", num(econ.tradingFeeBps / 100, 2))}</p>
            ) : <p className="fine">{t("Leave this empty to launch without buying.")}</p>}
          </fieldset>

          {tplErr && <p className="error-text">{t("Could not load the launch template from GIWA: ")}{tplErr}</p>}
          {simErr && <p className="error-text" role="alert">{simErr}</p>}
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={checking || !template}>
            {checking ? <><Spinner small /> {t("Checking")}</> : !account ? t("Connect wallet to launch") : wrongChain ? t("Switch to GIWA Sepolia") : buyRaw ? t("Launch and buy {0}", f.symbol || "token") : t("Launch {0}", f.symbol || "token")}
          </button>
          {account && bal !== null && bal < 3n * 10n ** 14n && (
            <p className="fine">{t("You need a little GIWA Sepolia ETH for gas. Get some from the ")}<ExtLink href={FAUCETS[0]!.url}>{t("Nodit faucet")}</ExtLink> {t("or the ")}<ExtLink href={FAUCETS[1]!.url}>{t("Alchemy faucet")}</ExtLink>.</p>
          )}
        </form>

        <aside className="create-side">
          <div className="panel preview">
            <h2>{t("Preview")}</h2>
            <div className="card token-card static">
              <div className="tc-top">
                <TokenAvatar seed={f.symbol || "ondol"} image={f.image || undefined} symbol={f.symbol} />
                <div className="tc-id">
                  <strong className="tc-name">{f.name || t("Token name")}</strong>
                  <span className="tc-sym">{f.symbol || "TICKER"}</span>
                </div>
                <span className="badge">{t("New")}</span>
              </div>
              {f.description && <p className="tc-desc">{f.description}</p>}
              <dl className="tc-nums">
                <div><dt>{t("Market cap")}</dt><dd>{econ ? eth(econ.startMcap, 4) : "–"}</dd></div>
                <div><dt>{t("Target")}</dt><dd>{eth(Number(size.target) / 1e18, 2)}</dd></div>
              </dl>
              <div className="tc-progress"><Tiles value={0} /><span>0%</span></div>
            </div>
          </div>

          <div className="panel facts">
            <h2>{t("What you are launching")}</h2>
            {econ ? (
              <dl className="details">
                <div><dt>{t("Total supply")}</dt><dd>{compact(Number(econ.totalSupply) / 10 ** econ.decimals)}</dd></div>
                <div><dt>{t("Sold on the curve")}</dt><dd>{compact(Number(econ.saleSupply) / 10 ** econ.decimals)} ({pct(econ.saleSupply, econ.totalSupply)})</dd></div>
                <div><dt>{t("Seeded into the pool")}</dt><dd>{compact(Number(econ.poolSupply) / 10 ** econ.decimals)} ({pct(econ.poolSupply, econ.totalSupply)})</dd></div>
                <div><dt>{t("Team allocation")}</dt><dd>{t("None")}</dd></div>
                <div><dt>{t("Trading fee on the curve")}</dt><dd>{fmtPct(econ.tradingFeeBps / 100, 2)}</dd></div>
                <div><dt>{t("Your share of that fee")}</dt><dd>{fmtPct(creatorPct, 0)}{PLATFORM_PARTNER ? "" : t(" (creator and partner shares)")}</dd></div>
                <div><dt>{t("Pool fee after graduation")}</dt><dd>{fmtPct(econ.postGraduationFeeBps / 100, 2)}</dd></div>
                <div><dt>{t("Creation fee")}</dt><dd>{t("None, gas only")}</dd></div>
              </dl>
            ) : <div className="center"><Spinner /></div>}
            <ol className="flow">
              <li>{t("Your wallet signs one transaction. It registers your launch settings and creates the token and its curve.")}</li>
              <li>{t("Anyone can buy and sell on the curve right away. The price rises as ETH comes in.")}</li>
              <li>{t("At {0} the curve graduates: its ETH and the reserved tokens form an Ammora pool and that liquidity is locked.", eth(Number(size.target) / 1e18, 2))}</li>
            </ol>
            <p className="fine">{t("Fees settle in the Ammora fee vault. Claim yours any time from your portfolio. Ammora keeps {0}% of trading fees.", protocolPct)}</p>
          </div>
        </aside>
      </div>
    </div>
  );
}

function safeEcon(t: Awaited<ReturnType<typeof loadTemplate>>, account: Address | null, target: bigint) {
  try { return deriveEconomics(t, account ?? "0x000000000000000000000000000000000000dEaD", SALE_TOKENS, target); } catch { return null; }
}

function pct(a: bigint, b: bigint) {
  return `${fmtPct((Number(a) / Number(b)) * 100, 0)}`;
}

/** Resize to a 128px square WebP (falls back to PNG) so the image fits in the on-chain metadata. */
async function shrinkImage(file: File): Promise<string> {
  const bmp = await createImageBitmap(file);
  const side = 128;
  const c = document.createElement("canvas");
  c.width = side; c.height = side;
  const ctx = c.getContext("2d")!;
  const s = Math.min(bmp.width, bmp.height);
  ctx.drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, side, side);
  for (const q of [0.82, 0.7, 0.55]) {
    const url = c.toDataURL("image/webp", q);
    if (url.startsWith("data:image/webp") && url.length < 16_000) return url;
  }
  const png = c.toDataURL("image/png");
  if (png.length < 40_000) return png;
  throw new Error("too large");
}
