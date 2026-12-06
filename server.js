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

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

// ---------- cache ----------
const cache = new Map(); // key -> { status, body, expires }
const MAX_CACHE_ENTRIES = 600;

function ttlFor(apiPath) {
  // Finished monthly archives never change; the current month and profiles do.
  const m = apiPath.match(/games\/(\d{4})\/(\d{2})$/);
  if (m) {
    const now = new Date();
    const isCurrent = Number(m[1]) === now.getUTCFullYear() && Number(m[2]) === now.getUTCMonth() + 1;
    return isCurrent ? 5 * 60_000 : 24 * 60 * 60_000;
  }
  if (apiPath.startsWith("country/")) return 7 * 24 * 60 * 60_000;
  return 5 * 60_000;
}

function cacheGet(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (hit.expires < Date.now()) {
    cache.delete(key);
    return null;
  }
  // refresh LRU position
  cache.delete(key);
  cache.set(key, hit);
  return hit;
}

function cacheSet(key, value) {
  cache.set(key, value);
  while (cache.size > MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
}

// ---------- pacing: max N upstream requests in flight ----------
const MAX_IN_FLIGHT = 3;
let inFlight = 0;
const queue = [];
function acquire() {
  if (inFlight < MAX_IN_FLIGHT) {
    inFlight++;
    return Promise.resolve();
  }
  return new Promise((resolve) => queue.push(resolve));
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
    await acquire();
    let res;
    try {
      res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
    } catch (err) {
      release();
      if (attempt === 3) return { status: 502, body: JSON.stringify({ error: "Could not reach chess.com" }) };
      await sleep(500 * (attempt + 1));
      continue;
    }
    const body = await res.text();
    release();
    if (res.status === 429 || res.status >= 500) {
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    const isJson = (res.headers.get("content-type") || "").includes("json");
    if (!isJson) {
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

async function handleApi(req, res, apiPath) {
  // Only allow the read-only public API shapes we use.
  if (!/^(player\/[a-z0-9_-]+(\/stats|\/games\/archives|\/games\/\d{4}\/\d{2})?|country\/[A-Z]{2,3})$/i.test(apiPath)) {
    return send(res, 400, JSON.stringify({ error: "Unsupported API path" }), MIME[".json"]);
  }
  apiPath = apiPath.replace(/^player\/([^/]+)/, (_, u) => "player/" + u.toLowerCase());

  let entry = cacheGet(apiPath);
  if (!entry) {
    let p = pending.get(apiPath);
    if (!p) {
      p = fetchUpstream(apiPath).finally(() => pending.delete(apiPath));
      pending.set(apiPath, p);
    }
    const result = await p;
    entry = { ...result, expires: Date.now() + (result.status === 200 || result.status === 404 ? ttlFor(apiPath) : 0) };
    if (result.status === 200 || result.status === 404) cacheSet(apiPath, entry);
  }
  send(res, entry.status, entry.body, MIME[".json"], { "Cache-Control": "no-store" });
}

const VENDOR = {
  "/vendor/chess.js": path.join(__dirname, "node_modules", "chess.js", "dist", "esm", "chess.js"),
};

function serveStatic(req, res, urlPath) {
  if (VENDOR[urlPath]) {
    return fs.readFile(VENDOR[urlPath], (err, data) => {
      if (err) return send(res, 500, "Run `npm install` first (chess.js is missing).", "text/plain");
      send(res, 200, data, MIME[".js"]);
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
  const { pathname } = new URL(req.url, "http://localhost");
  if (pathname.startsWith("/api/")) {
    return handleApi(req, res, pathname.slice(5)).catch((err) => {
      console.error(err);
      send(res, 500, JSON.stringify({ error: "Server error" }), MIME[".json"]);
    });
  }
  serveStatic(req, res, pathname);
});

server.listen(PORT, () => {
  console.log(`ChessReview running at http://localhost:${PORT}`);
});
