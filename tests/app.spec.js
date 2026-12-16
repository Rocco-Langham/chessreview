// End-to-end checks of the main things people do on the site.
const { test, expect, openReview, defaultGames, months, USER } = require("./helpers");

test("home page loads and has a search box", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#heroSearch input")).toBeVisible();
  await expect(page.locator("#topStats")).toBeHidden();
});

test("searching a username opens their review", async ({ page }) => {
  await page.goto("/");
  await page.fill("#heroSearch input", USER);
  await page.press("#heroSearch input", "Enter");
  await expect(page).toHaveURL(/\/u\/hikaru/);
  await expect(page.locator("#profile")).toContainText("hikaru");
});

test("an unknown player shows a clear error", async ({ page }) => {
  await page.goto("/u/nobody_here_123");
  await expect(page.locator("#errorTitle")).toHaveText("Player not found");
});

test("overview counts the right games, and the header shows them", async ({ page }) => {
  await openReview(page);
  const n = defaultGames().length;
  await expect(page.locator(".stat .v").first()).toHaveText(n.toLocaleString("en-US"));
  const header = page.locator("#topStats");
  await expect(header).toBeVisible();
  await expect(header).toContainText("hikaru");
  await expect(header.locator(".ts-cell", { hasText: "Games" }).locator(".ts-value")).toHaveText(n.toLocaleString("en-US"));
});

test("every tab opens without errors, and the highlight follows", async ({ page }) => {
  await openReview(page);
  for (const tab of ["openings", "plan", "style", "games", "wrapped", "compare", "overview"]) {
    await page.click(`#tabs [data-tab="${tab}"]`);
    await expect(page.locator(`#tabs [data-tab="${tab}"]`)).toHaveClass(/\bon\b/);
    await expect(page.locator("#tabBody")).not.toBeEmpty();
    // the sliding highlight ends up exactly on the picked tab
    await expect(async () => {
      const [pill, on] = await page.evaluate(() => [".tab-pill", "#tabs button.on"].map((s) => document.querySelector(s).getBoundingClientRect().top));
      expect(Math.abs(pill - on)).toBeLessThan(1);
    }).toPass();
  }
});

test("changing the time control updates the numbers and the label", async ({ page }) => {
  await openReview(page);
  await page.click("#filterBtn");
  await page.selectOption("#classSel", "blitz");
  await expect(page.locator("#filterSummary")).toHaveText("Last 3 months · Blitz · Rated");
  const blitz = defaultGames().filter((g) => g.time_class === "blitz").length;
  await expect(page.locator(".stat .v").first()).toHaveText(blitz.toLocaleString("en-US"));
});

test("a time control with no games offers the ones that have games", async ({ page }) => {
  await openReview(page);
  await page.click("#filterBtn");
  await page.selectOption("#classSel", "daily");
  await page.keyboard.press("Escape");
  await expect(page.locator(".empty-state h3")).toContainText("no rated daily games");
  // the filter button must still be there (it used to vanish)
  await expect(page.locator("#filterBtn")).toBeVisible();
  await page.click('.empty-state [data-set-class="blitz"]');
  await expect(page.locator("#filterSummary")).toHaveText("Last 3 months · Blitz · Rated");
  await expect(page.locator(".empty-state")).toHaveCount(0);
});

test("Reload latest games says up to date, then finds a new game", async ({ page, extraGames }) => {
  await openReview(page);
  const reload = async () => {
    await page.click("#profile .dd-btn");
    await page.click("#refreshData");
  };
  await reload();
  await expect(page.locator("#toast")).toHaveText("Up to date, no new games yet");
  // a game finishes on chess.com
  const last = months["2026/12"][months["2026/12"].length - 1];
  extraGames["2026/12"] = [{ ...last, url: last.url + "999", uuid: "new", end_time: last.end_time + 600 }];
  await page.waitForTimeout(2700); // let the first message fade
  await reload();
  await expect(page.locator("#toast")).toHaveText("1 new game loaded");
});

test("a menu closes with its animation and then stops catching clicks", async ({ page }) => {
  await openReview(page);
  const menu = page.locator("#recentMenu .dd-menu");
  await page.click("#recentMenu .dd-btn");
  await expect(menu).toBeVisible();
  await page.mouse.click(5, 500);
  await expect(menu).toBeHidden();
  const pe = await menu.evaluate((el) => getComputedStyle(el).pointerEvents);
  expect(pe).toBe("none");
});

test("game viewer: replay, full screen and Esc", async ({ page }) => {
  await openReview(page);
  await page.click('#tabs [data-tab="games"]');
  await page.locator("[data-view-game]").first().click();
  const viewer = page.locator("#viewer");
  await expect(viewer.locator(".vmoves")).toBeVisible();
  const ply = () => page.evaluate(() => state.viewer.ply);
  const end = await ply();
  await page.keyboard.press("ArrowLeft");
  expect(await ply()).toBe(end - 1);
  await page.keyboard.press("f");
  await expect(viewer).toHaveClass(/\bfs\b/);
  await page.keyboard.press("Escape"); // leaves full screen first…
  await expect(viewer).not.toHaveClass(/\bfs\b/);
  await expect(viewer).toBeVisible();
  await page.keyboard.press("Escape"); // …then closes
  await expect(viewer).toHaveCount(0);
});

test.describe("first visit", () => {
  test.use({ tourSeen: false });
  test("the tour starts by itself, steps through, and can be replayed", async ({ page }) => {
    await openReview(page);
    const title = page.locator("#tourTitle");
    await expect(title).toHaveText("Welcome to hikaru's review");
    const steps = await page.evaluate(() => tour.steps.length);
    for (let i = 1; i < steps; i++) await page.keyboard.press("ArrowRight");
    await expect(title).toHaveText("That's it");
    await page.click('[data-tour="next"]');
    await expect(page.locator("#tour")).toHaveCount(0);
    // it doesn't start again after a reload…
    await page.reload();
    await expect(page.locator("#tabBody")).not.toBeEmpty();
    await page.waitForTimeout(1200);
    await expect(page.locator("#tour")).toHaveCount(0);
    // …but the ? button brings it back
    await page.click("#tourBtn");
    await expect(title).toHaveText("Welcome to hikaru's review");
    await page.keyboard.press("Escape");
    await expect(page.locator("#tour")).toHaveCount(0);
  });
});

test("phone layout: review opens and the header stats are hidden", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openReview(page);
  await expect(page.locator("#topStats")).toBeHidden();
  await page.click('#tabs [data-tab="games"]');
  await expect(page.locator("[data-view-game]").first()).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBe(0);
});

test("All time shows the page straight away and loads older games behind it", async ({ page }) => {
  await openReview(page);
  // older months answer slowly, like a long history on chess.com
  await page.route(/\/api\/player\/hikaru\/games\/2026\/0[5-8]$/, async (route) => {
    await new Promise((r) => setTimeout(r, 700));
    await route.fallback();
  });
  await page.click("#filterBtn");
  await page.selectOption("#periodSel", "all");
  await page.keyboard.press("Escape");
  // no loading screen: the review stays up, with a progress note
  await expect(page.locator("#report")).toBeVisible();
  await expect(page.locator("#loading")).toBeHidden();
  await expect(page.locator("#bgLoad")).toContainText("Loading older games");
  // when everything is in, the numbers cover every month and the note goes away
  const all = Object.values(months).flat().filter((g) => g.rated && g.rules === "chess").length;
  await expect(page.locator("#bgLoad")).toBeHidden();
  await expect(page.locator(".stat .v").first()).toHaveText(all.toLocaleString("en-US"));
});

test("opening a review with All time already chosen loads the newest months first", async ({ page }) => {
  await page.goto("/u/hikaru?period=all");
  await expect(page.locator("#report")).toBeVisible();
  const all = Object.values(months).flat().filter((g) => g.rated && g.rules === "chess").length;
  await expect(page.locator("#bgLoad")).toBeHidden();
  await expect(page.locator(".stat .v").first()).toHaveText(all.toLocaleString("en-US"));
});
