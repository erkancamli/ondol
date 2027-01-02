/* Ondol service worker: makes the app installable and quick to reopen.
 * Pages and the market snapshot: network first, cached copy when offline.
 * Hashed build files: cache first (their names change on every release).
 * Requests to other sites (the GIWA RPC, token images) are never touched. */
const CACHE = "ondol-v1";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["./", "./manifest.webmanifest", "./icons/icon-192.png"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function networkFirst(req, key) {
  const c = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) c.put(key ?? req, res.clone());
    return res;
  } catch (err) {
    const hit = await c.match(key ?? req);
    if (hit) return hit;
    throw err;
  }
}

async function cacheFirst(req) {
  const c = await caches.open(CACHE);
  const hit = await c.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) c.put(req, res.clone());
  return res;
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (req.mode === "navigate") { e.respondWith(networkFirst(req, "./")); return; }
  if (url.pathname.endsWith("/data/snapshot.json")) { e.respondWith(networkFirst(req, new URL("./data/snapshot.json", self.registration.scope).href)); return; }
  if (url.pathname.includes("/assets/") || url.pathname.includes("/icons/")) { e.respondWith(cacheFirst(req)); return; }
});
