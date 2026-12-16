import { expect, test } from "@playwright/test";
import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { startRelay } from "../../test/relay";

/**
 * The pictures of the Examples page: every board in `guide/public/boards` as Tafel shows it after Fit, saved as
 * `guide/public/showcase/<board>.jpg`. `node guide/gallery/generate.mjs` makes the boards.
 */

const BOARDS = resolve(import.meta.dirname, "../public/boards");
const OUT = resolve(import.meta.dirname, "../public/showcase");
const VIEWPORT = { width: 1280, height: 800 };

test("pictures of the example boards", async ({ browser }) => {
  const relay = await startRelay({ server: resolve(import.meta.dirname, "../../dist/server.js") });
  try {
    await rm(OUT, { recursive: true, force: true });
    await mkdir(OUT, { recursive: true });
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, locale: "en-US" });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${relay.port}/`);
    await expect(page.locator("#help-button")).toBeVisible();
    for (const file of (await readdir(BOARDS)).sort()) {
      const path = resolve(BOARDS, file);
      const { name, items } = JSON.parse(await readFile(path, "utf8")) as { name: string; items: unknown[] };
      await page.locator("#import-input").setInputFiles(path);
      await expect(page.locator("#board-title")).toContainText(name);
      const drawn = () => page.evaluate(() => new Set([...document.querySelectorAll<SVGElement>("svg.canvas g.item")].map((g) => g.dataset.id)).size);
      await expect.poll(drawn).toBe(items.length);
      await page.evaluate(() => document.fonts.ready);
      await page.locator('[data-action="fit"]').click();
      await page.mouse.move(VIEWPORT.width - 2, VIEWPORT.height / 2);
      await page.waitForTimeout(500);
      await page.screenshot({ path: resolve(OUT, file.replace(".tafel.json", ".jpg")), type: "jpeg", quality: 82, animations: "disabled" });
    }
  } finally {
    await relay.stop();
  }
});
