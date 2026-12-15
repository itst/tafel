import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";

let relay: Relay;
test.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js") });
});
test.afterAll(async () => {
  await relay.stop();
});

async function openNote(page: Page, x: number, y: number, text: string): Promise<void> {
  await page.goto(`http://127.0.0.1:${relay.port}/`);
  await page.locator("#boards-button").click();
  await page.locator('#boards-menu [data-action="new-board"]').click();
  await page.locator('#new-dialog button[value="blank"]').click();
  await expect(page.getByRole("textbox", { name: /^(Board name|Name des Boards)$/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await page.keyboard.press("n");
  await page.mouse.click(x, y);
  await page.keyboard.type(text);
  await page.keyboard.press("Escape");
}

test("sets the font of a whole note, keeps its formats and the font after a reload", async ({ page }) => {
  await openNote(page, 640, 400, "Good ideas");
  const label = page.locator(".sticky .label");
  await page.locator('[data-format="bold"]').click();
  await page.locator("#font-toggle").click();
  await expect(page.locator('[data-font="standard"]')).toHaveAttribute("aria-pressed", "true");
  await page.locator('[data-font="serif"]').click();
  await expect(page.locator(".font-panel")).toBeHidden();
  await expect(label).toHaveCSS("font-family", /^Georgia/);
  await expect(label.locator("b")).toHaveText("Good ideas");
  await page.waitForTimeout(1000);
  await page.reload();
  await expect(label).toHaveCSS("font-family", /^Georgia/);
});

test("the font panel fits on a small phone, also in German", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 667 }, hasTouch: true, isMobile: true, locale: "de-DE" });
  const page = await context.newPage();
  await openNote(page, 180, 560, "Idee");
  await page.locator("#font-toggle").click();
  const box = (await page.locator(".font-panel").boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  expect(box.y + box.height).toBeLessThanOrEqual(667);
  await context.close();
});

test("handwriting keeps its size in a note, and text that needs more room than its box is not cut off", async ({ page }) => {
  await openNote(page, 640, 300, "Good ideas");
  const note = page.locator(".sticky .label");
  const size = await note.evaluate((label) => getComputedStyle(label).fontSize);
  await page.locator("#font-toggle").click();
  await page.locator('[data-font="hand"]').click();
  await expect(note).toHaveClass("label hand");
  await expect(note).toHaveCSS("font-size", size);
  await page.keyboard.press("t");
  await page.mouse.click(640, 560);
  await page.keyboard.type("A heading that needs several lines in its box");
  await page.keyboard.press("Escape");
  await expect(page.locator(".text foreignObject")).toHaveCSS("overflow", "visible");
});
