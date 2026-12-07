/* ChessReview — App state. */
"use strict";

// =====================================================================
// State
// =====================================================================
const state = {
  user: null,
  profile: null,
  stats: null,
  archives: [],
  months: new Map(),
  period: "3",
  tclass: "all",
  rated: "rated",
  tab: "overview",
  chartClass: null,
  chartRange: "all", // rating graph: 1d, 7d, 30d or all
  gamesPage: 0,
  gamesQuery: "",
  gamesResult: "all",
  oppSort: "n",
  openColor: "white",
  openSel: null,     // selected opening family
  exPath: [],        // move explorer path
  exSel: null,       // explorer: selected square
  openLine: null,    // line shown on the opening board
  openStep: 0,
  openExpanded: new Set(),
  exFull: false,     // explorer full screen
  exColor: "white",  // explorer: the player's colour
  twin: null,        // play-twin game
  loadToken: 0,
};
