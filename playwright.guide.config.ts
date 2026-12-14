import { defineConfig } from "@playwright/test";

/**
 * Screenshots for the user guide (`npm run screenshots`, which bundles first): the app in every language against the
 * bundled relay, saved to `guide/public/shots/<language>/`. Apart from the tests; run it when the interface changes.
 */
export default defineConfig({
  testDir: "guide/shots",
  testMatch: "*.shots.ts",
  timeout: 180_000,
  workers: 1,
  reporter: "list",
  use: { browserName: "chromium" },
  outputDir: "e2e/results",
});
