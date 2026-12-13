import { defineConfig } from "@playwright/test";

/**
 * Browser tests of what people click: two real pages against the bundled relay (`npm run test:e2e`, which bundles
 * first). They are apart from `npm test`, since they need a browser download (`npx playwright install chromium`).
 */
export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  timeout: 60_000,
  workers: 1,
  reporter: "list",
  use: { browserName: "chromium", trace: "retain-on-failure" },
  outputDir: "e2e/results",
});
