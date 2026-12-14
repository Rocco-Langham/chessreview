// ChessReview server: serves the static site and proxies the public chess.com API.
// Zero dependencies — needs Node 18+ (uses global fetch).
//
// Why a proxy? chess.com sits behind Cloudflare, which challenges requests that
// look like browsers. Requests from this server use a plain client User-Agent,
// get cached, and are paced so a busy page can't hammer the API.

const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT) || 5180;
const PUBLIC_DIR = path.join(__dirname, "public");
const UPSTREAM = "https://api.chess.com/pub/";
const USER_AGENT = "ChessReview/1.0 (personal stats viewer)";
const UPSTREAM_TIMEOUT_MS = 20_000;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".wasm": "application/wasm",
};

// ---------- cache ----------
// Memory cache (LRU). Expired entries are kept as "stale" so they can be served
// if chess.com is unavailable. Finished months never change, so they are also
// written to disk (data/cache) and survive restarts.
const cache = new Map(); // key -> { status, body, expires }
const MAX_CACHE_ENTRIES = 800;
const DISK_DIR = path.join(__dirname, "data", "cache");
fs.mkdirSync(DISK_DIR, { recursive: true });

function isFinishedMonth(apiPath) {
  const m = apiPath.match(/games\/(\d{4})\/(\d{2})$/);
  if (!m) return false;
  const now = new Date();
  return Number(m[1]) * 100 + Number(m[2]) < now.getUTCFullYear() * 100 + now.getUTCMonth() + 1;
}

function ttlFor(apiPath) {
  if (isFinishedMonth(apiPath)) return 30 * 24 * 60 * 60_000;
  if (/games\/\d{4}\/\d{2}$/.test(apiPath)) return 8_000; // current month: short, so the page's 10-second refresh sees new games
  if (/^player\/[^/]+\/stats$/.test(apiPath)) return 8_000; // ratings change after every game
  if (apiPath.startsWith("country/")) return 7 * 24 * 60 * 60_000;
  return 5 * 60_000;
}

const diskFile = (apiPath) => path.join(DISK_DIR, apiPath.replace(/[^a-z0-9_-]/gi, "_") + ".json");

/** Returns { entry, fresh } or null. */
function cacheGet(key) {
  let hit = cache.get(key);
  if (!hit && isFinishedMonth(key)) {
    try {
      hit = { status: 200, body: fs.readFileSync(diskFile(key), "utf8"), expires: Infinity };
      cacheSet(key, hit);
    } catch { /* not on disk */ }
  }
  if (!hit) return null;
  cache.delete(key); // refresh LRU position
  cache.set(key, hit);
  return { entry: hit, fresh: hit.expires >= Date.now() };
}

function cacheSet(key, value) {
  cache.set(key, value);
  while (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
  if (value.status === 200 && isFinishedMonth(key) && value.expires !== Infinity) {
    fs.writeFile(diskFile(key), value.body, () => {});
  }
}

// ---------- per-visitor limit (only requests that reach chess.com count) ----------
// Token bucket: a burst of BUCKET_SIZE, refilling at REFILL_PER_SEC.
const BUCKET_SIZE = Number(process.env.RATE_BURST) || 150, REFILL_PER_SEC = Number(process.env.RATE_PER_SEC) || 2;
const buckets = new Map(); // ip -> { tokens, at }
function takeToken(ip) {
  const now = Date.now();
  const b = buckets.get(ip) || { tokens: BUCKET_SIZE, at: now };
  b.tokens = Math.min(BUCKET_SIZE, b.tokens + ((now - b.at) / 1000) * REFILL_PER_SEC);
  b.at = now;
  buckets.set(ip, b);
  if (b.tokens < 1) return Math.ceil((1 - b.tokens) / REFILL_PER_SEC);
  b.tokens -= 1;
  return 0;
}
setInterval(() => { // forget idle visitors
  const cutoff = Date.now() - 10 * 60_000;
  for (const [ip, b] of buckets) if (b.at < cutoff) buckets.delete(ip);
}, 60_000).unref();

// ---------- circuit breaker: back off everyone if chess.com pushes back ----------
let pausedUntil = 0;
function pauseUpstream(ms, why) {
  if (Date.now() + ms > pausedUntil) {
    pausedUntil = Date.now() + ms;
    console.warn(`Pausing chess.com requests for ${Math.round(ms / 1000)}s: ${why}`);
  }
}

// ---------- pacing: max N upstream requests in flight ----------
const MAX_IN_FLIGHT = 3;
let inFlight = 0;
const queue = [];
const MIN_GAP_MS = 120; // at most ~8 requests a second to chess.com
let lastStart = 0;
async function acquire() {
  if (inFlight < MAX_IN_FLIGHT) inFlight++;
  else await new Promise((resolve) => queue.push(resolve));
  const wait = lastStart + MIN_GAP_MS - Date.now();
  lastStart = Math.max(Date.now(), lastStart + MIN_GAP_MS);
  if (wait > 0) await sleep(wait);
}
function release() {
  const next = queue.shift();
  if (next) next();
  else inFlight--;
}

const pending = new Map(); // de-duplicate identical concurrent requests

async function fetchUpstream(apiPath) {
  const url = UPSTREAM + apiPath;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (pausedUntil > Date.now()) return { status: 503, body: JSON.stringify({ error: "chess.com asked us to slow down. Try again in a minute." }), retryAfter: Math.ceil((pausedUntil - Date.now()) / 1000) };
    await acquire();
    let res, body;
    try {
      // A request chess.com never answers would hold its slot for good and stall
      // every other lookup behind it, so give up after UPSTREAM_TIMEOUT_MS.
      // The body is read inside the try too: it can time out or be cut off halfway.
      res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
      body = await res.text();
    } catch (err) {
      if (err.name === "TimeoutError") {
        console.warn(`chess.com took too long: ${apiPath}`);
        return { status: 504, body: JSON.stringify({ error: "chess.com is responding slowly. Try again in a minute." }) };
      }
      if (attempt === 3) return { status: 502, body: JSON.stringify({ error: "Could not reach chess.com" }) };
      await sleep(500 * (attempt + 1));
      continue;
    } finally {
      release(); // always hand the slot back, however the request ended
    }
    if (res.status === 429) pauseUpstream(5000 * 2 ** attempt, "rate limited (429)");
    if (res.status === 429 || res.status >= 500) {
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    const isJson = (res.headers.get("content-type") || "").includes("json");
    if (!isJson || res.status === 403) {
      pauseUpstream(60_000, `blocked (${res.status})`);
      // Cloudflare challenge page or similar — never pass HTML through as data.
      return { status: 503, body: JSON.stringify({ error: "chess.com is blocking requests right now. Try again in a minute." }) };
    }
    return { status: res.status, body };
  }
  return { status: 503, body: JSON.stringify({ error: "chess.com is rate limiting. Try again shortly." }) };
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function handleApi(req, res, apiPath, fresh = false) {
  // Only allow the read-only public API shapes we use.
  if (!/^(player\/[a-z0-9_-]+(\/stats|\/games\/archives|\/games\/\d{4}\/\d{2})?|country\/[A-Z]{2,3})$/i.test(apiPath)) {
    return send(res, 400, JSON.stringify({ error: "Unsupported API path" }), MIME[".json"]);
  }
  apiPath = apiPath.replace(/^player\/([^/]+)/, (_, u) => "player/" + u.toLowerCase());

  const hit = cacheGet(apiPath);
  // ?fresh=1 ("Reload latest games"): skip the cache for things that can change.
  // It still counts towards the per-visitor limit below.
  const canChange = !isFinishedMonth(apiPath) && apiPath.startsWith("player/");
  if (hit && hit.fresh && !(fresh && canChange)) return send(res, hit.entry.status, hit.entry.body, MIME[".json"], { "Cache-Control": "no-store", "X-Cache": "hit" });

  let p = pending.get(apiPath);
  if (!p) {
    const ip = req.socket.remoteAddress || "?";
    const wait = takeToken(ip);
    if (wait) {
      if (hit) return send(res, hit.entry.status, hit.entry.body, MIME[".json"], { "Cache-Control": "no-store", "X-Cache": "stale" });
      return send(res, 429, JSON.stringify({ error: "Too many lookups at once — slowing down for a moment." }), MIME[".json"], { "Retry-After": String(wait) });
    }
    p = fetchUpstream(apiPath).finally(() => pending.delete(apiPath));
    pending.set(apiPath, p);
  }
  const result = await p;
  if (result.status === 200 || result.status === 404) {
    cacheSet(apiPath, { status: result.status, body: result.body, expires: Date.now() + ttlFor(apiPath) });
    return send(res, result.status, result.body, MIME[".json"], { "Cache-Control": "no-store", "X-Cache": "miss" });
  }
  // chess.com failed: an old copy beats an error
  if (hit) return send(res, hit.entry.status, hit.entry.body, MIME[".json"], { "Cache-Control": "no-store", "X-Cache": "stale" });
  send(res, result.status, result.body, MIME[".json"], result.retryAfter ? { "Retry-After": String(result.retryAfter) } : {});
}

const VENDOR = {
  "/vendor/chess.js": path.join(__dirname, "node_modules", "chess.js", "dist", "esm", "chess.js"),
  // Stockfish (lite, single-threaded: needs no special headers). The .js finds the .wasm next to it.
  "/vendor/stockfish.js": path.join(__dirname, "node_modules", "stockfish", "bin", "stockfish-19-lite-single.js"),
  "/vendor/stockfish.wasm": path.join(__dirname, "node_modules", "stockfish", "bin", "stockfish-19-lite-single.wasm"),
};

function serveStatic(req, res, urlPath) {
  if (VENDOR[urlPath]) {
    return fs.readFile(VENDOR[urlPath], (err, data) => {
      if (err) return send(res, 500, "Run `npm install` first (a library is missing).", "text/plain");
      const wasm = urlPath.endsWith(".wasm");
      send(res, 200, data, MIME[wasm ? ".wasm" : ".js"], wasm ? { "Cache-Control": "public, max-age=604800" } : {});
    });
  }
  let rel = decodeURIComponent(urlPath);
  if (rel === "/" || !path.extname(rel)) rel = "/index.html"; // SPA fallback (e.g. /u/hikaru)
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, "Forbidden", "text/plain");
  fs.readFile(file, (err, data) => {
    if (err) return send(res, 404, "Not found", "text/plain");
    send(res, 200, data, MIME[path.extname(file)] || "application/octet-stream");
  });
}

function send(res, status, body, type, extra = {}) {
  res.writeHead(status, { "Content-Type": type, ...extra });
  res.end(body);
}

const server = http.createServer((req, res) => {
  if (req.method !== "GET") return send(res, 405, "Method not allowed", "text/plain");
  const { pathname, searchParams } = new URL(req.url, "http://localhost");
  if (pathname.startsWith("/api/")) {
    return handleApi(req, res, pathname.slice(5), searchParams.get("fresh") === "1").catch((err) => {
      console.error(err);
      send(res, 500, JSON.stringify({ error: "Server error" }), MIME[".json"]);
    });
  }
  serveStatic(req, res, pathname);
});

server.listen(PORT, () => {
  console.log(`ChessReview running at http://localhost:${PORT}`);
});
