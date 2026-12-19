import { defineConfig } from "@playwright/test";

/**
 * Browser tests of what people click: two real pages against the bundled relay (`npm run test:e2e`, which bundles
 * first). They are apart from `npm test`, since they need a browser download (`npx playwright install chromium`).
 * Tests run side by side, so each must work on its own: every worker starts its own relay.
 * `E2E_BROWSER=firefox` or `webkit` runs them in that engine, once it is installed; text editing differs most between them.
 */
export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  timeout: 30_000,
  fullyParallel: true,
  workers: process.env.CI ? 2 : 4,
  reporter: "list",
  use: { browserName: (process.env.E2E_BROWSER ?? "chromium") as "chromium" | "firefox" | "webkit", trace: "retain-on-failure" },
  outputDir: "e2e/results",
});
