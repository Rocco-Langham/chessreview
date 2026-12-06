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
