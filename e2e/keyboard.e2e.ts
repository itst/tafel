import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";
import { addNote, openBoard } from "./board";

let relay: Relay;
test.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js") });
});
test.afterAll(async () => {
  await relay.stop();
});

const spoken = (page: Page) => page.locator("#spoken");
const board = (page: Page) => page.getByRole("application", { name: "Board" });

test("selects, moves, colors and deletes notes without a mouse", async ({ page }) => {
  await openBoard(page, relay);
  await addNote(page, 400, 400, "one");
  await addNote(page, 700, 400, "two");
  await addNote(page, 1000, 400, "three");
  await page.keyboard.press("Escape");
  await board(page).focus();
  await page.keyboard.press("Enter");
  await expect(spoken(page)).toHaveText("Sticky note, Yellow, one, 1 of 3");
  await page.keyboard.press("Tab");
  await expect(spoken(page)).toHaveText("Sticky note, Yellow, two, 2 of 3");
  await page.keyboard.press("b");
  await expect(page.locator(".contextbar :focus")).toHaveCount(1);
  await expect(page.locator('.swatches[data-target="fill"] .swatches-more')).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(page.locator(".item.sticky", { hasText: "two" }).locator("[fill='#ffcc80']")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(board(page)).toBeFocused();
  await expect(page.locator(".contextbar")).toBeVisible();
  await page.keyboard.press("Enter");
  await page.keyboard.type("!");
  await page.keyboard.press("Escape");
  await expect(board(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(spoken(page)).toHaveText("Sticky note, Yellow, three, 3 of 3");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Delete");
  await expect(page.locator(".item.sticky")).toHaveText(["one", "three"]);
});

test("leaves the board with Tab after the last item, and after Escape", async ({ page }) => {
  await openBoard(page, relay);
  await addNote(page, 400, 400, "one");
  await addNote(page, 700, 400, "two");
  await expect(board(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(board(page)).not.toBeFocused();
  await board(page).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(spoken(page)).toHaveText("Sticky note, Yellow, one, 1 of 2");
  await page.keyboard.press("Escape");
  await expect(board(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(board(page)).not.toBeFocused();
});

test("brings a note out of sight into view and keeps the zoom", async ({ page }) => {
  await openBoard(page, relay);
  await addNote(page, 400, 400, "here");
  const far = await addNote(page, 700, 400, "far");
  await page.keyboard.press("Escape");
  await page.mouse.move(600, 600);
  await page.mouse.wheel(-3000, 0);
  await expect(far).not.toBeInViewport();
  await board(page).focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(far).toBeInViewport({ ratio: 1 });
  await expect(page.locator("#zoom-label")).toHaveText("100%");
});

test("goes on from the note that was clicked", async ({ page }) => {
  await openBoard(page, relay);
  await addNote(page, 400, 400, "one");
  await addNote(page, 700, 400, "two");
  await page.keyboard.press("Escape");
  await page.mouse.click(400, 400);
  await page.keyboard.press("Tab");
  await expect(spoken(page)).toHaveText("Sticky note, Yellow, two, 2 of 2");
});
