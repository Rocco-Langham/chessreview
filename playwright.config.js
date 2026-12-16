// Browser tests: npm test. They run the real site (server.js) but answer every
// chess.com request from tests/fixtures, with the clock fixed, so results never change.
const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "tests",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : 3,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    baseURL: "http://localhost:3999",
    timezoneId: "UTC",
    locale: "en-US",
    viewport: { width: 1366, height: 860 },
    trace: "off",
  },
  webServer: {
    command: "node server.js",
    env: { PORT: "3999" },
    url: "http://localhost:3999",
    reuseExistingServer: !process.env.CI,
  },
});
