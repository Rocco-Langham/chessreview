// Shared test setup: fixed date, chess.com answered from fixtures, page errors collected.
const { test: base, expect } = require("@playwright/test");
const player = require("./fixtures/player.json");
const months = require("./fixtures/games.json");

const NOW = new Date("2026-12-16T18:00:00Z"); // the fixtures were recorded on this day
const USER = "hikaru";

const test = base.extend({
  // extra games served on top of the fixtures, keyed "YYYY/MM" (to simulate a new game)
  extraGames: async ({}, use) => { await use({}); },
  // set to false in a test to see the tour as a first-time visitor would
  tourSeen: [true, { option: true }],
  page: async ({ page, extraGames, tourSeen }, use) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.clock.setFixedTime(NOW);
    await page.addInitScript((seen) => { if (seen && !sessionStorage.getItem("t")) { localStorage.setItem("cr.tourSeen", "1"); sessionStorage.setItem("t", "1"); } }, tourSeen);
    // nothing leaves the machine: pictures, flags and fonts are simply not loaded
    await page.route(/^https?:\/\/(?!localhost)/, (r) => r.abort());
    await page.route("**/api/**", (route) => {
      const path = decodeURIComponent(new URL(route.request().url()).pathname.slice(5));
      const json = (status, body) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
      const m = path.match(/^player\/([^/]+)(.*)$/);
      if (path.startsWith("country/")) return json(200, { name: "United States" });
      if (!m || m[1].toLowerCase() !== USER) return json(404, { message: "User not found" });
      if (m[2] === "") return json(200, player.profile);
      if (m[2] === "/stats") return json(200, player.stats);
      if (m[2] === "/games/archives") return json(200, { archives: player.archives });
      const ym = (m[2].match(/^\/games\/(\d{4}\/\d{2})$/) || [])[1];
      if (ym) return json(200, { games: [...(months[ym] || []), ...(extraGames[ym] || [])] });
      return json(404, { message: "Not found" });
    });
    await use(page);
    expect(errors, "errors on the page").toEqual([]);
  },
});

/** Open a player's review and wait for it. */
async function openReview(page, user = USER) {
  await page.goto("/u/" + user);
  await expect(page.locator("#report")).toBeVisible();
  await expect(page.locator("#tabBody")).not.toBeEmpty();
}

/** Games in the fixtures that the default filters (last 3 months, all, rated) include. */
function defaultGames() {
  return Object.entries(months)
    .filter(([ym]) => ym >= "2026/09")
    .flatMap(([, g]) => g)
    .filter((g) => g.rated && g.rules === "chess");
}

module.exports = { test, expect, openReview, defaultGames, months, NOW, USER };
