/* ChessReview — Turns raw chess.com games into the compact objects the app uses. */
"use strict";

// =====================================================================
// Game normalisation
// =====================================================================
const DRAW_RESULTS = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);
const HOW_LABEL = {
  checkmated: "Checkmate", resigned: "Resignation", timeout: "Time", abandoned: "Abandoned",
  agreed: "Agreement", repetition: "Repetition", stalemate: "Stalemate", insufficient: "Insufficient material",
  "50move": "50-move rule", timevsinsufficient: "Time vs insufficient",
};

function openingFromUrl(url) {
  if (!url) return null;
  const slug = decodeURIComponent(url.split("/openings/")[1] || "").split("?")[0];
  const words = [];
  for (const part of slug.split("-")) {
    if (/^\d/.test(part)) break; // stop at move sequences like "3.Nd2"
    const clean = part.split(/\.{2,}|\d+\./)[0]; // "Attack...3.e3" -> "Attack"
    if (clean) words.push(clean);
    if (clean !== part) break;
  }
  const name = words.join(" ");
  return !name || name === "Undefined" ? null : name;
}
const FAMILY_ENDERS = new Set(["Defense", "Opening", "Attack", "Game", "Gambit", "System", "Countergambit"]);
function openingFamily(name) {
  if (!name || name === "Unknown") return "Unknown";
  const w = name.split(" ");
  for (let i = 0; i < w.length; i++) if (FAMILY_ENDERS.has(w[i])) return w.slice(0, i + 1).join(" ");
  return w.slice(0, 3).join(" ");
}

/** First `max` plies (SAN) and the total move count from a PGN. */
function parseMoves(pgn, max = 24) {
  if (!pgn) return { plies: [], moves: 0 };
  const start = pgn.indexOf("\n\n");
  const body = start >= 0 ? pgn.slice(start) : pgn;
  // total moves: highest move number (clock comments like 2:58.7 are excluded by the lookahead)
  const re = /(\d+)\.(?!\d)/g;
  let m, moves = 0;
  while ((m = re.exec(body))) if (+m[1] > moves) moves = +m[1];
  const head = body.slice(0, 3200).replace(/\{[^}]*\}/g, " ").replace(/\([^)]*\)/g, " ").replace(/\$\d+/g, " ");
  const plies = [];
  for (let tok of head.split(/\s+/)) {
    tok = tok.replace(/^\d+\.+/, "");
    if (!tok) continue;
    if (/^(1-0|0-1|1\/2-1\/2|\*)$/.test(tok)) break;
    plies.push(tok.replace(/[!?]+$/, ""));
    if (plies.length >= max) break;
  }
  return { plies, moves };
}

function normaliseGame(g, user) {
  if (g.rules !== "chess" || !g.white || !g.black) return null;
  const isWhite = g.white.username.toLowerCase() === user;
  if (!isWhite && g.black.username.toLowerCase() !== user) return null;
  const me = isWhite ? g.white : g.black;
  const opp = isWhite ? g.black : g.white;
  const outcome = me.result === "win" ? "win" : DRAW_RESULTS.has(me.result) ? "draw" : "loss";
  const howKey = outcome === "win" ? opp.result : me.result;
  const ecoMatch = g.pgn && g.pgn.match(/\[ECO "([^"]+)"\]/);
  const ecoUrl = g.eco || (g.pgn && (g.pgn.match(/\[ECOUrl "([^"]+)"\]/) || [])[1]);
  const opening = openingFromUrl(ecoUrl) || "Unknown";
  const acc = g.accuracies || {};
  const { plies, moves } = parseMoves(g.pgn);
  return {
    url: g.url,
    end: (g.end_time || 0) * 1000,
    timeClass: g.time_class,
    timeControl: g.time_control,
    rated: !!g.rated,
    color: isWhite ? "white" : "black",
    myRating: me.rating,
    oppName: opp.username,
    oppRating: opp.rating,
    outcome,
    how: HOW_LABEL[howKey] || "Other",
    myAcc: isWhite ? acc.white ?? null : acc.black ?? null,
    oppAcc: isWhite ? acc.black ?? null : acc.white ?? null,
    opening,
    family: openingFamily(opening),
    eco: ecoMatch ? ecoMatch[1] : "",
    plies,
    moves,
  };
}

function prettyTimeControl(tc) {
  if (!tc) return "";
  if (tc.includes("/")) return `${Math.round(+tc.split("/")[1] / 86400)}d`;
  const [base, inc] = tc.split("+").map(Number);
  const mins = base >= 60 ? `${base / 60}` : `${base}s`;
  return inc ? `${mins}+${inc}` : `${mins} min`;
}

// =====================================================================
// Browser cache: finished months never change, so their parsed games are
// kept in IndexedDB. Going back to a player you've seen loads instantly.
// =====================================================================
const GAME_CACHE_VERSION = 1; // bump when normaliseGame changes shape
const GAME_CACHE_DAYS = 60;   // drop months not looked at for this long
let idbPromise = null;
function idb() {
  if (!idbPromise) {
    idbPromise = new Promise((resolve) => {
      if (!window.indexedDB) return resolve(null);
      const req = indexedDB.open("chessreview", 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("months")) db.createObjectStore("months");
        if (!db.objectStoreNames.contains("analysis")) db.createObjectStore("analysis"); // Stockfish reviews
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
  }
  return idbPromise;
}
async function idbDo(mode, fn, store = "months") {
  const db = await idb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => resolve(req ? req.result : null);
      tx.onerror = tx.onabort = () => resolve(null);
    } catch { resolve(null); }
  });
}
function isFinishedArchive(url) {
  const m = url.match(/(\d{4})\/(\d{2})$/);
  const now = new Date();
  return !!m && +m[1] * 100 + +m[2] < now.getFullYear() * 100 + now.getMonth() + 1;
}

/** Load one month of games for a user, from the browser cache when possible. */
async function loadMonth(url, user, fresh = false) {
  const key = `v${GAME_CACHE_VERSION}|${user}|${url}`;
  const finished = isFinishedArchive(url);
  if (finished) {
    const hit = await idbDo("readonly", (s) => s.get(key));
    if (hit && hit.games) {
      if (Date.now() - hit.at > DAY) idbDo("readwrite", (s) => s.put({ ...hit, at: Date.now() }, key)); // keep it fresh
      return hit.games;
    }
  }
  let data;
  try {
    data = await api(url.split("/pub/")[1], 4, fresh);
  } catch (err) {
    if (err.status === 404) return [];
    throw err;
  }
  const games = [];
  for (const g of data.games || []) { const n = normaliseGame(g, user); if (n) { n.archive = url; games.push(n); } }
  if (finished) idbDo("readwrite", (s) => s.put({ games, at: Date.now() }, key));
  return games;
}

// tidy up old entries once per visit
setTimeout(() => {
  const cutoff = Date.now() - GAME_CACHE_DAYS * DAY;
  idbDo("readwrite", (s) => {
    const req = s.openCursor();
    req.onsuccess = () => {
      const c = req.result;
      if (!c) return;
      if (!String(c.key).startsWith(`v${GAME_CACHE_VERSION}|`) || !c.value || c.value.at < cutoff) c.delete();
      c.continue();
    };
    return null;
  });
}, 5000);
