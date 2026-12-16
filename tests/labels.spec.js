// Move labels (Stockfish review): checked on saved engine results, so no engine run is needed.
const { test, expect } = require("./helpers");
const games = require("./fixtures/sacrifices.json");

/** Run the app's own labelGame on a saved game; returns "8.Qd8+"-style names of brilliant moves. */
async function brilliants(page, name) {
  const g = games.find((x) => x.name.includes(name));
  return page.evaluate((g) => {
    const { labels } = labelGame(g.fens, g.moves, g.res);
    return labels.flatMap((l, i) => (l === "brilliant" ? [`${Math.floor(i / 2) + 1}${i % 2 ? "..." : "."}${g.moves[i].san}`] : []));
  }, g);
}

test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await page.waitForFunction(() => window.Chess && typeof labelGame === "function");
});

test("famous sacrifices are brilliant, including ones that force mate", async ({ page }) => {
  expect(await brilliants(page, "Reti vs Tartakower")).toEqual(["9.Qd8+"]);
  expect(await brilliants(page, "Opera game")).toEqual(["16.Qb8+"]);
  expect(await brilliants(page, "Ed. Lasker vs Thomas")).toEqual(["11.Qxh7+"]);
});

test("ordinary trades and captures are not brilliant", async ({ page }) => {
  // each of these games had a capture or trade the old one-capture check wrongly called brilliant
  for (const name of ["173872151403", "173731361000", "184627427106", "182339301679"]) {
    expect(await brilliants(page, name), name).toEqual([]);
  }
});

test("real sacrifices in real games are found", async ({ page }) => {
  expect(await brilliants(page, "179315871441")).toEqual(["37...Kg8"]); // gives a rook to hold the draw
  expect(await brilliants(page, "173765171766")).toEqual(["24...Bh6+"]); // gives a bishop to force mate
});
