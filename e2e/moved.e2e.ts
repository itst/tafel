import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";

const server = resolve(import.meta.dirname, "../dist/server.js");
let current: Relay;
let old: Relay;
const addressOf = (relay: Relay): string => `http://127.0.0.1:${relay.port}/`;

test.beforeAll(async () => {
  current = await startRelay({ server });
  old = await startRelay({ server, env: { MOVED_TO: addressOf(current) } });
});
test.afterAll(async () => {
  await old.stop();
  await current.stop();
});

async function addBoard(page: Page, name: string, text: string): Promise<void> {
  await page.locator("#boards-button").click();
  await page.locator('#boards-menu [data-action="new-board"]').click();
  await page.locator('#new-dialog button[value="blank"]').click();
  await expect(page.getByRole("textbox", { name: "Board name" })).toBeFocused();
  await page.keyboard.type(name);
  await page.keyboard.press("Enter");
  await page.keyboard.press("n");
  await page.mouse.click(640, 400);
  await page.keyboard.type(text);
  await page.keyboard.press("Escape");
}

test("takes all boards from the old address to the new one", async ({ page }) => {
  await page.goto(addressOf(old));
  const bar = page.locator("#moved-bar");
  await expect(bar).toContainText(`Tafel has moved to 127.0.0.1:${current.port}`);
  await addBoard(page, "Ideas", "first note");
  await addBoard(page, "Plans", "second note");
  const downloading = page.waitForEvent("download");
  await bar.getByRole("button", { name: "Export all boards" }).click();
  const file = await (await downloading).path();

  await page.goto((await bar.getByRole("link").getAttribute("href"))!);
  await expect(page.locator("#boards-button")).toBeVisible();
  await page.locator("#import-input").setInputFiles({ name: "boards.tafel.json", mimeType: "application/json", buffer: await (await import("node:fs/promises")).readFile(file) });
  const boards = page.locator("#board-list [data-board]");
  await expect(boards.filter({ hasText: "Plans" })).toHaveCount(1);
  await expect(boards.filter({ hasText: "Ideas" })).toHaveCount(1);
  await page.locator("#boards-button").click();
  await boards.filter({ hasText: "Ideas" }).click();
  await expect(page.locator("#board-title")).toContainText("Ideas");
  await expect(page.locator(".sticky .label")).toHaveText("first note");
  await expect(page.locator("#moved-bar")).toBeHidden();
});

for (const width of [360, 641, 1280]) {
  test(`keeps the notice inside a window ${width} px wide until it is put off`, async ({ page }) => {
    await page.setViewportSize({ width, height: 740 });
    await page.goto(addressOf(old));
    const bar = page.locator("#moved-bar");
    await expect(bar).toBeVisible();
    const box = (await bar.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(await bar.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await bar.getByRole("button", { name: "Later" }).click();
    await expect(bar).toBeHidden();
  });
}
