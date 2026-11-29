import { t } from "../lib/i18n";
import { useEffect, useRef, useState } from "react";
import { formatEther } from "viem";
import type { Market } from "../lib/data";
import { compact, eth, pctChange } from "../lib/format";
import { avatarSpec, Modal, Spinner } from "../ui";

const W = 1200;
const H = 630;
const C = { bg: "#121a21", panel: "#18222a", line: "#2a3843", text: "#e7ecea", muted: "#8395a0", accent: "#6fcbb0", ink: "#0f2a23", gold: "#e3b04b", red: "#f0745c", tile: "#2b3944" };
const DISPLAY = '"Bricolage Grotesque Variable", "Bricolage Grotesque", system-ui, sans-serif';
const BODY = '"IBM Plex Sans", system-ui, sans-serif';

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    const img = new Image();
    if (!src.startsWith("data:")) img.crossOrigin = "anonymous";
    img.referrerPolicy = "no-referrer";
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = src;
    setTimeout(() => res(null), 5000);
  });
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

function drawAvatar(ctx: CanvasRenderingContext2D, seed: string, x: number, y: number, size: number) {
  const a = avatarSpec(seed);
  ctx.save();
  rr(ctx, x, y, size, size, size * 0.22);
  ctx.clip();
  ctx.fillStyle = a.bg;
  ctx.fillRect(x, y, size, size);
  const k = size / 38;
  ctx.fillStyle = a.fg;
  ctx.globalAlpha = 0.9;
  for (const [cx, cy] of a.cells) {
    ctx.beginPath();
    ctx.moveTo(x + cx * k, y + cy * k);
    ctx.lineTo(x + (cx + 10) * k, y + cy * k);
    ctx.lineTo(x + (cx + 10) * k, y + (cy + 3) * k);
    ctx.arc(x + (cx + 5) * k, y + (cy + 3) * k, 5 * k, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawLogo(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  const k = s / 40;
  ctx.fillStyle = C.accent;
  rr(ctx, x, y, s, s, 11 * k);
  ctx.fill();
  ctx.fillStyle = C.ink;
  ctx.beginPath();
  ctx.moveTo(x + 6 * k, y + 17.5 * k);
  ctx.bezierCurveTo(x + 11 * k, y + 18.5 * k, x + 15 * k, y + 14.5 * k, x + 20 * k, y + 10.5 * k);
  ctx.bezierCurveTo(x + 25 * k, y + 14.5 * k, x + 29 * k, y + 18.5 * k, x + 34 * k, y + 17.5 * k);
  ctx.lineTo(x + 34 * k, y + 21 * k);
  ctx.bezierCurveTo(x + 29 * k, y + 22 * k, x + 25 * k, y + 18.5 * k, x + 20 * k, y + 15 * k);
  ctx.bezierCurveTo(x + 15 * k, y + 18.5 * k, x + 11 * k, y + 22 * k, x + 6 * k, y + 21 * k);
  ctx.closePath();
  ctx.fill();
  rr(ctx, x + 11 * k, y + 24.5 * k, 18 * k, 6 * k, 3 * k);
  ctx.fill();
}

/** Draws the card; returns false when a remote image made the canvas unexportable (then redraw without it). */
async function draw(canvas: HTMLCanvasElement, m: Market, useImage: boolean): Promise<boolean> {
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  await document.fonts?.ready;
  try { await Promise.all([document.fonts.load(`700 40px ${DISPLAY}`), document.fonts.load(`500 20px ${BODY}`)]); } catch { /* system font */ }
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  // soft glow
  const g = ctx.createRadialGradient(W - 140, 80, 20, W - 140, 80, 520);
  g.addColorStop(0, "rgba(111,203,176,0.18)");
  g.addColorStop(1, "rgba(111,203,176,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  const img = useImage && m.meta.image ? await loadImage(m.meta.image) : null;
  const ax = 72, ay = 92, as = 132;
  if (img) {
    ctx.save();
    rr(ctx, ax, ay, as, as, 30);
    ctx.clip();
    ctx.drawImage(img, ax, ay, as, as);
    ctx.restore();
  } else drawAvatar(ctx, m.token, ax, ay, as);

  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = C.text;
  ctx.font = `700 68px ${DISPLAY}`;
  ctx.fillText(fit(ctx, m.name, 880), 236, 160);
  ctx.fillStyle = C.muted;
  ctx.font = `500 30px ${BODY}`;
  const status = m.status === 3 ? t("Graduated") : m.status === 2 ? t("Ready to graduate") : t("On the bonding curve");
  ctx.fillText(`$${m.symbol}`, 238, 208);
  const symW = ctx.measureText(`$${m.symbol}`).width;
  ctx.font = `600 20px ${BODY}`;
  const bw = ctx.measureText(status).width + 28;
  ctx.fillStyle = m.status >= 2 ? "rgba(227,176,75,0.16)" : "rgba(111,203,176,0.16)";
  rr(ctx, 238 + symW + 18, 182, bw, 34, 17);
  ctx.fill();
  ctx.fillStyle = m.status >= 2 ? C.gold : C.accent;
  ctx.fillText(status, 238 + symW + 32, 206);

  // stats
  const stats: Array<[string, string, string?]> = [
    [t("Price"), eth(m.price, 4)],
    [t("Market cap"), m.mcap >= 1000 ? `${compact(m.mcap)} ETH` : eth(m.mcap, 3)],
    ["24h change", pctChange(m.change24h), m.change24h == null ? C.text : m.change24h >= 0 ? C.accent : C.red],
    [t("Holders"), compact(m.holders)],
  ];
  const sx = 72, sy = 290, sw = 252, sh = 128, gap = 16;
  stats.forEach(([label, value, color], i) => {
    const x = sx + i * (sw + gap);
    ctx.fillStyle = C.panel;
    rr(ctx, x, sy, sw, sh, 18);
    ctx.fill();
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = C.muted;
    ctx.font = `500 20px ${BODY}`;
    ctx.fillText(label, x + 24, sy + 44);
    ctx.fillStyle = color ?? C.text;
    ctx.font = `700 34px ${DISPLAY}`;
    ctx.fillText(fit(ctx, value.replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080)), sw - 40), x + 24, sy + 96);
  });

  // tiles
  const n = 12, ty = 466, tw = 44, tg = 8;
  const filled = m.status >= 2 ? n : Math.floor(m.progress * n);
  for (let i = 0; i < n; i++) {
    const x = sx + i * (tw + tg);
    ctx.fillStyle = i < filled ? (m.status >= 2 ? C.gold : C.accent) : C.tile;
    ctx.beginPath();
    ctx.moveTo(x, ty);
    ctx.lineTo(x + tw, ty);
    ctx.lineTo(x + tw, ty + 12);
    ctx.arc(x + tw / 2, ty + 12, tw / 2, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
  }
  ctx.fillStyle = C.text;
  ctx.font = `600 24px ${BODY}`;
  const raised = Number(formatEther(BigInt(m.quoteReserve)));
  ctx.fillText(m.status >= 2 ? "Graduated into its Ammora pool" : `${Math.floor(m.progress * 100)}% to graduation, ${eth(raised, 3)} raised`, sx + n * (tw + tg) + 14, ty + 30);

  // footer
  drawLogo(ctx, 72, 556, 40);
  ctx.fillStyle = C.text;
  ctx.font = `700 30px ${DISPLAY}`;
  ctx.fillText("ondol.fun", 126, 587);
  ctx.fillStyle = C.muted;
  ctx.font = `500 20px ${BODY}`;
  const right = t("Launch and trade on GIWA with Ammora");
  ctx.fillText(right, W - 72 - ctx.measureText(right).width, 585);

  try { canvas.toDataURL(); return true; } catch { return false; }
}

export default function ShareCard({ m, open, onClose }: { m: Market; open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const link = `https://ondol.fun/#/t/${m.token}`;

  useEffect(() => {
    if (!open) return;
    let live = true;
    setUrl(null);
    (async () => {
      const c = ref.current ?? document.createElement("canvas");
      let ok = await draw(c, m, true);
      if (!ok) ok = await draw(c, m, false);
      if (live && ok) setUrl(c.toDataURL("image/png"));
    })();
    return () => { live = false; };
  }, [open, m.token, m.price, m.holders, m.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const flash = (s: string) => { setCopied(s); setTimeout(() => setCopied(null), 1400); };
  const copyImage = async () => {
    if (!url) return;
    try {
      const blob = await (await fetch(url)).blob();
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      flash("image");
    } catch { flash("fail"); }
  };
  const text = encodeURIComponent(t("{0} (${1}) on Ondol, the GIWA launchpad built on @AmmoraHQ", m.name, m.symbol));

  return (
    <Modal open={open} onClose={onClose} title={t("Share {0}", m.symbol)} wide>
      <canvas ref={ref} hidden />
      <div className="share-preview">{url ? <img src={url} alt={t("Share card for {0}", m.name)} /> : <div className="center pad"><Spinner /></div>}</div>
      <div className="share-actions">
        <a className={`btn btn-primary${url ? "" : " disabled"}`} href={url ?? undefined} download={`ondol-${m.symbol.toLowerCase()}.png`} aria-disabled={!url}>{t("Download image")}</a>
        {"ClipboardItem" in window && <button type="button" className="btn btn-ghost" onClick={() => void copyImage()} disabled={!url}>{copied === "image" ? t("Image copied") : copied === "fail" ? t("Copy not allowed here") : t("Copy image")}</button>}
        <button type="button" className="btn btn-ghost" onClick={() => { navigator.clipboard?.writeText(link).then(() => flash("link")).catch(() => {}); }}>{copied === "link" ? t("Link copied") : t("Copy link")}</button>
        <a className="btn btn-ghost" href={`https://x.com/intent/post?text=${text}&url=${encodeURIComponent(link)}`} target="_blank" rel="noopener noreferrer">{t("Post on X")}</a>
      </div>
      <p className="fine">{t("Download or copy the image first, then attach it to your post. X shows the link preview on its own.")}</p>
    </Modal>
  );
}
