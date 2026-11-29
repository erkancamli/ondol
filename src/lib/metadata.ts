export type TokenMeta = {
  name?: string;
  symbol?: string;
  description?: string;
  image?: string;
  website?: string;
  x?: string;
  telegram?: string;
};

/** Remove control, zero width and bidirectional override characters, which can be used to
 *  make a token name or link look like something else. */
export function cleanText(v: string): string {
  return v.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, "").trim();
}

const clean = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  const t = cleanText(v).slice(0, max);
  return t || undefined;
};

const safeUrl = (v: unknown): string | undefined => {
  const s = clean(v, 200_000);
  if (!s) return undefined;
  if (/^data:image\/(png|jpe?g|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(s)) return s;
  if (s.startsWith("ipfs://")) return `https://ipfs.io/ipfs/${s.slice(7)}`;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" || u.username || u.password) return undefined;
    return u.toString();
  } catch {
    return undefined;
  }
};

/** Parse launch metadata from the on-chain URI. Only inline data: JSON is read;
 *  remote URIs are never fetched at index time. */
export function parseMetadataURI(uri: string): TokenMeta {
  if (!uri.startsWith("data:application/json")) return {};
  const comma = uri.indexOf(",");
  if (comma < 0) return {};
  const header = uri.slice(0, comma);
  let body = uri.slice(comma + 1);
  try {
    if (header.includes(";base64")) body = atob(body);
    else {
      try { body = decodeURIComponent(body); } catch { /* raw JSON */ }
    }
    const j = JSON.parse(body) as Record<string, unknown>;
    const links = (j.links && typeof j.links === "object" ? j.links : {}) as Record<string, unknown>;
    return {
      name: clean(j.name, 64),
      symbol: clean(j.symbol, 16),
      description: clean(j.description, 600),
      image: safeUrl(j.image),
      website: safeUrl(j.website ?? links.website),
      x: safeUrl(j.x ?? j.twitter ?? links.x ?? links.twitter),
      telegram: safeUrl(j.telegram ?? links.telegram),
    };
  } catch {
    return {};
  }
}

export function buildMetadataURI(m: TokenMeta): string {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(m)) if (v) out[k] = v;
  return `data:application/json,${encodeURIComponent(JSON.stringify(out))}`;
}
