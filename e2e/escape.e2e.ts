import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";
import { addNote, openBoard, reload } from "./board";

let relay: Relay;
test.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js") });
});
test.afterAll(async () => {
  await relay.stop();
});

const focusIsIn = (page: Page, selector: string): Promise<boolean> =>
  page.evaluate((within) => document.querySelector(within)!.contains(document.activeElement), selector);

for (const [name, toggle, panel] of [
  ["Arrange", "#arrange-toggle", ".arrange-panel"],
  ["Font", "#font-toggle", ".font-panel"],
  ["Outline", "#outline-toggle", ".outline-panel"],
  ["More", "#bar-more", ".bar-menu"],
] as const) {
  test(`${name} takes the focus, and Escape closes it before it ends the selection`, async ({ page }) => {
    await openBoard(page, relay);
    for (const x of [400, 700]) {
      await page.keyboard.press("r");
      await page.mouse.click(x, 400);
      await page.keyboard.press("Escape");
    }
    await page.keyboard.press("ControlOrMeta+a");
    const selected = page.locator(".selection-box");
    await expect(selected).toHaveCount(2);
    await page.locator(toggle).click();
    await expect(page.locator(panel)).toBeVisible();
    expect(await focusIsIn(page, panel)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(page.locator(panel)).toBeHidden();
    await expect(page.locator(toggle)).toBeFocused();
    await expect(selected).toHaveCount(2);
    await page.keyboard.press("Escape");
    await expect(selected).toHaveCount(0);
  });
}

test("Escape in the angle field drops what was typed, then closes More, then ends the selection", async ({ page }) => {
  await openBoard(page, relay);
  await addNote(page, 640, 400, "one");
  const input = page.locator("#angle-input");
  await page.locator("#bar-more").click();
  await input.fill("12");
  await input.press("Escape");
  await expect(input).toHaveValue("0°");
  await expect(input).toBeFocused();
  await input.press("Escape");
  await expect(page.locator(".bar-menu")).toBeHidden();
  await expect(page.locator(".selection-box")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".selection-box")).toHaveCount(0);
});

test("Escape closes the colors that opened under the mouse and keeps the selection", async ({ page }) => {
  await openBoard(page, relay);
  await addNote(page, 640, 400, "one");
  const colors = page.locator('.swatches[data-target="fill"] .swatches-more');
  await page.locator('.swatches[data-target="fill"] > [data-color]').first().hover();
  await expect(colors).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(colors).toBeHidden();
  await expect(page.locator(".selection-box")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator(".selection-box")).toHaveCount(0);
});

test("Escape closes the Frames panel while the focus is in it, and belongs to the board after a press there", async ({ page }) => {
  await openBoard(page, relay);
  await addNote(page, 500, 400, "one");
  const panel = page.locator("#frames-panel");
  const selected = page.locator(".selection-box");
  await page.keyboard.press("Shift+F");
  await expect(panel).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(selected).toHaveCount(1);

  await page.locator("#frames-toggle").click();
  await page.locator(".item.sticky").click();
  await expect(selected).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(selected).toHaveCount(0);
  await expect(panel).toBeVisible();

  await reload(page);
  await expect(panel).toBeVisible();
  expect(await focusIsIn(page, "#frames-panel")).toBe(false);
});
