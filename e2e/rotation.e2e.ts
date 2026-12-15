import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";

let relay: Relay;
test.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js") });
});
test.afterAll(async () => {
  await relay.stop();
});

async function openBoard(page: Page): Promise<void> {
  await page.goto(`http://127.0.0.1:${relay.port}/`);
  await page.locator("#boards-button").click();
  await page.locator('#boards-menu [data-action="new-board"]').click();
  await page.locator('#new-dialog button[value="blank"]').click();
  await expect(page.getByRole("textbox", { name: /^(Board name|Name des Boards)$/ })).toBeFocused();
  await page.keyboard.press("Escape");
}

async function addNote(page: Page, x: number, y: number, text: string): Promise<Locator> {
  await page.keyboard.press("n");
  await page.mouse.click(x, y);
  await page.keyboard.type(text);
  await page.keyboard.press("Escape");
  return page.locator(".item.sticky", { hasText: text });
}

const middleOf = async (locator: Locator): Promise<{ x: number; y: number }> => {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

test("turns a note with its handle, snapping to 45°, and exactly by typing, and keeps both", async ({ page }) => {
  await openBoard(page);
  const first = await addNote(page, 500, 400, "first");
  const second = await addNote(page, 900, 400, "second");
  await first.click();
  const middle = await middleOf(first);
  const handle = await middleOf(page.locator('circle[data-handle="rotate"]').last());
  const radius = middle.y - handle.y;
  const at = (degrees: number): [number, number] => {
    const radians = (degrees * Math.PI) / 180;
    return [middle.x + radius * Math.sin(radians), middle.y - radius * Math.cos(radians)];
  };
  await page.mouse.move(handle.x, handle.y);
  await page.mouse.down();
  await page.mouse.move(...at(20), { steps: 3 });
  await expect(page.locator(".turn-label")).toHaveText("20°");
  await expect(page.locator(".guide")).toHaveCount(0);
  await page.mouse.move(...at(43), { steps: 3 });
  await expect(page.locator(".turn-label")).toHaveText("45°");
  await expect(page.locator(".guide")).toHaveCount(1);
  await page.mouse.up();
  await expect(page.locator(".turn-label")).toHaveCount(0);
  await expect(first).toHaveAttribute("transform", /rotate\(45 /);

  const input = page.locator("#angle-input");
  await page.locator("#rotate-toggle").click();
  await expect(input).toHaveValue("45°");
  await page.locator('[data-turn="1"]').click();
  await expect(input).toHaveValue("90°");
  await input.fill("nonsense");
  await input.press("Enter");
  await expect(input).toHaveValue("90°");
  await input.fill("12");
  await input.press("Escape");
  await expect(input).toHaveValue("90°");
  await expect(page.locator(".rotate-panel")).toBeVisible();
  await input.fill("47");
  await second.click();
  await expect(first).toHaveAttribute("transform", /rotate\(47 /);
  await expect(second).not.toHaveAttribute("transform", /rotate/);
  await expect(page.locator(".rotate-panel")).toBeHidden();

  await first.dblclick();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("first edited");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(1000);
  await page.reload();
  const edited = page.locator(".item.sticky", { hasText: "first edited" });
  await expect(edited).toHaveAttribute("transform", /rotate\(47 /);
  await edited.click();
  await page.screenshot({ path: "e2e/results/rotate-desktop.png" });
  await page.locator("#boards-button").click();
  const download = page.waitForEvent("download");
  await page.locator('[data-action="export-svg"]').click();
  expect(await readFile(await (await download).path(), "utf8")).toContain("rotate(47 ");
});

test("the rotate panel fits on a small phone, also in German", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 667 }, hasTouch: true, isMobile: true, locale: "de-DE" });
  const page = await context.newPage();
  await openBoard(page);
  await page.keyboard.press("n");
  await page.mouse.click(180, 400);
  await page.keyboard.press("Escape");
  await expect(page.locator("#rotate-toggle")).toHaveText("Drehen");
  await page.locator("#rotate-toggle").click();
  const box = (await page.locator(".rotate-panel").boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(360);
  expect(box.y + box.height).toBeLessThanOrEqual(667);
  await page.locator('[data-turn="-1"]').tap();
  await expect(page.locator(".item.sticky")).toHaveAttribute("transform", /rotate\(315 /);
  await page.screenshot({ path: "e2e/results/rotate-phone.png" });
  await context.close();
});
