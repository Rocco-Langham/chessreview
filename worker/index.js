// ChessReview on Cloudflare: the site's files are served as static assets
// (wrangler.jsonc), and this Worker answers /api/* by relaying the public
// chess.com API — the same job server.js does when running locally.
//
// Why a relay? chess.com sits behind Cloudflare, which challenges requests that
// look like browsers. Requests from here use a plain client User-Agent, get
// cached, and are paced so a busy page can't hammer the API.
//
// State below (memory cache, visitor limits, pacing, circuit breaker) lives in
// one Worker instance; Cloudflare runs several, so the limits are per instance.
// Finished months are also put in Cloudflare's edge cache, shared per data centre.

const UPSTREAM = "https://api.chess.com/pub/";
const USER_AGENT = "ChessReview/1.0 (personal stats viewer)";
const UPSTREAM_TIMEOUT_MS = 20_000;
const JSON_TYPE = "application/json; charset=utf-8";

// ---------- cache ----------
const cache = new Map(); // apiPath -> { status, body, expires }
const MAX_CACHE_ENTRIES = 400;
const EDGE = "https://edge-cache.chessreview/"; // key prefix for the edge cache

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

/** Returns { entry, fresh } or null. */
async function cacheGet(key) {
  let hit = cache.get(key);
  if (!hit && isFinishedMonth(key)) {
    try {
      const res = await caches.default.match(EDGE + key);
      if (res) {
        hit = { status: 200, body: await res.text(), expires: Infinity };
        cacheSet(key, hit);
      }
    } catch { /* edge cache unavailable */ }
  }
  if (!hit) return null;
  cache.delete(key); // refresh LRU position
  cache.set(key, hit);
  return { entry: hit, fresh: hit.expires >= Date.now() };
}

function cacheSet(key, value, ctx) {
  cache.set(key, value);
  while (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
  if (ctx && value.status === 200 && isFinishedMonth(key)) {
    const res = new Response(value.body, { headers: { "Content-Type": JSON_TYPE, "Cache-Control": "public, max-age=2592000" } });
    ctx.waitUntil(caches.default.put(EDGE + key, res).catch(() => {}));
  }
}

// ---------- per-visitor limit (only requests that reach chess.com count) ----------
const BUCKET_SIZE = 150, REFILL_PER_SEC = 2;
const buckets = new Map(); // ip -> { tokens, at }
let lastSweep = 0;
function takeToken(ip) {
  const now = Date.now();
  if (now - lastSweep > 60_000) { // forget idle visitors
    lastSweep = now;
    for (const [k, b] of buckets) if (b.at < now - 10 * 60_000) buckets.delete(k);
  }
  const b = buckets.get(ip) || { tokens: BUCKET_SIZE, at: now };
  b.tokens = Math.min(BUCKET_SIZE, b.tokens + ((now - b.at) / 1000) * REFILL_PER_SEC);
  b.at = now;
  buckets.set(ip, b);
  if (b.tokens < 1) return Math.ceil((1 - b.tokens) / REFILL_PER_SEC);
  b.tokens -= 1;
  return 0;
}

// ---------- circuit breaker: back off everyone if chess.com pushes back ----------
let pausedUntil = 0;
function pauseUpstream(ms, why) {
  if (Date.now() + ms > pausedUntil) {
    pausedUntil = Date.now() + ms;
    console.warn(`Pausing chess.com requests for ${Math.round(ms / 1000)}s: ${why}`);
  }
}

// ---------- pacing: each request books the next start slot ----------
// (A Worker can't hand a waiting promise from one visitor's request to another's,
// so there is no shared queue or de-duplication here: just spaced-out start times.)
const MIN_GAP_MS = 120; // at most ~8 requests a second to chess.com
let lastStart = 0;
async function waitForSlot() {
  const now = Date.now();
  const start = Math.max(now, lastStart + MIN_GAP_MS);
  lastStart = start;
  if (start > now) await sleep(start - now);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchUpstream(apiPath) {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (pausedUntil > Date.now()) return { status: 503, body: JSON.stringify({ error: "chess.com asked us to slow down. Try again in a minute." }), retryAfter: Math.ceil((pausedUntil - Date.now()) / 1000) };
    await waitForSlot();
    let res, body;
    try {
      res = await fetch(UPSTREAM + apiPath, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" }, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
      body = await res.text();
    } catch (err) {
      if (err.name === "TimeoutError") return { status: 504, body: JSON.stringify({ error: "chess.com is responding slowly. Try again in a minute." }) };
      if (attempt === 3) return { status: 502, body: JSON.stringify({ error: "Could not reach chess.com" }) };
      await sleep(500 * (attempt + 1));
      continue;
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

function json(status, body, extra = {}) {
  return new Response(body, { status, headers: { "Content-Type": JSON_TYPE, "Cache-Control": "no-store", ...extra } });
}

async function handleApi(request, ctx, apiPath, fresh) {
  // Only allow the read-only public API shapes we use.
  if (!/^(player\/[a-z0-9_-]+(\/stats|\/games\/archives|\/games\/\d{4}\/\d{2})?|country\/[A-Z]{2,3})$/i.test(apiPath)) {
    return json(400, JSON.stringify({ error: "Unsupported API path" }));
  }
  apiPath = apiPath.replace(/^player\/([^/]+)/, (_, u) => "player/" + u.toLowerCase());

  const hit = await cacheGet(apiPath);
  // ?fresh=1 ("Reload latest games"): skip the cache for things that can change.
  const canChange = !isFinishedMonth(apiPath) && apiPath.startsWith("player/");
  if (hit && hit.fresh && !(fresh && canChange)) return json(hit.entry.status, hit.entry.body, { "X-Cache": "hit" });

  const wait = takeToken(request.headers.get("CF-Connecting-IP") || "?");
  if (wait) {
    if (hit) return json(hit.entry.status, hit.entry.body, { "X-Cache": "stale" });
    return json(429, JSON.stringify({ error: "Too many lookups at once — slowing down for a moment." }), { "Retry-After": String(wait) });
  }
  const result = await fetchUpstream(apiPath);
  if (result.status === 200 || result.status === 404) {
    cacheSet(apiPath, { status: result.status, body: result.body, expires: Date.now() + ttlFor(apiPath) }, ctx);
    return json(result.status, result.body, { "X-Cache": "miss" });
  }
  // chess.com failed: an old copy beats an error
  if (hit) return json(hit.entry.status, hit.entry.body, { "X-Cache": "stale" });
  return json(result.status, result.body, result.retryAfter ? { "Retry-After": String(result.retryAfter) } : {});
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (request.method !== "GET") return json(405, JSON.stringify({ error: "Method not allowed" }));
      try {
        return await handleApi(request, ctx, decodeURIComponent(url.pathname.slice(5)), url.searchParams.get("fresh") === "1");
      } catch (err) {
        console.error(err);
        return json(500, JSON.stringify({ error: "Server error" }));
      }
    }
    return env.ASSETS.fetch(request);
  },
};
