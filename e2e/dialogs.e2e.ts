import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";
import { framesButton, openBoard, phone } from "./board";

let relay: Relay;
test.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js") });
});
test.afterAll(async () => {
  await relay.stop();
});

for (const [menu, action, dialog] of [
  ["boards", "new-board", "#new-dialog"],
  ["boards", "delete-board", "#question-dialog"],
  ["help", "help", "#help-dialog"],
  ["help", "shortcuts", "#shortcuts-dialog"],
] as const) {
  test(`the ${action} dialog gives the focus back to the button of its menu`, async ({ page }) => {
    await openBoard(page, relay);
    await page.locator(`#${menu}-button`).click();
    await page.locator(`#${menu}-menu [data-action="${action}"]`).click();
    await expect(page.locator(dialog)).toBeVisible();
    await expect(page.locator(`#${menu}-menu`)).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(page.locator(dialog)).toBeHidden();
    await expect(page.locator(`#${menu}-button`)).toBeFocused();
  });
}

test("renaming from the menu keeps the focus in the name", async ({ page }) => {
  await openBoard(page, relay);
  await page.locator("#boards-button").click();
  await page.locator('[data-action="rename-board"]').press("Enter");
  await expect(page.locator("#board-title input")).toBeFocused();
});

test("deleting a board asks first, with Cancel as what Enter presses", async ({ page }) => {
  await openBoard(page, relay);
  const boards = page.locator("#board-list [data-board]");
  const question = page.locator("#question-dialog");
  const askToDelete = async (): Promise<void> => {
    await page.locator("#boards-button").click();
    await page.locator('[data-action="delete-board"]').click();
    await expect(question).toBeVisible();
  };
  await askToDelete();
  await expect(question.locator("h2")).toHaveText("Delete the board “Untitled board”?");
  await expect(question.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(question).toBeHidden();
  await expect(boards).toHaveCount(2);
  await askToDelete();
  await question.getByRole("button", { name: "Delete board" }).click();
  await expect(boards).toHaveCount(1);
});

test("what cannot be imported is named in a dialog, and the other boards of the file still are", async ({ page }) => {
  await openBoard(page, relay);
  const question = page.locator("#question-dialog");
  const choose = (name: string, text: string): Promise<void> =>
    page.locator("#import-input").setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(text) });
  await choose("photo.json", "not json");
  await expect(question).toContainText("photo.json is not a Tafel board file");
  await expect(question.getByRole("button", { name: "Cancel" })).toBeHidden();
  await question.getByRole("button", { name: "OK" }).click();
  await expect(question).toBeHidden();
  const good = { format: "tafel", version: 1, name: "From a file", items: [] };
  await choose("all.tafel.json", JSON.stringify({ format: "tafel-boards", version: 1, boards: [{ name: "Broken" }, good] }));
  await expect(question).toContainText("all.tafel.json is not a Tafel board file");
  await question.getByRole("button", { name: "OK" }).click();
  await expect(page.locator("#board-title")).toHaveText("From a file");
});

test("on a phone the Frames panel takes the focus and gives it back", async ({ browser }) => {
  const context = await browser.newContext(phone(browser, 375, 812));
  const page = await context.newPage();
  await openBoard(page, relay);
  const button = framesButton(page);
  for (const close of ["Escape", "button"] as const) {
    await button.tap();
    await expect(page.locator("#frames-panel")).toBeFocused();
    if (close === "Escape") await page.keyboard.press("Escape");
    else await page.locator("#frames-panel [data-close-panel]").tap();
    await expect(page.locator("#frames-panel")).toBeHidden();
    await expect(button).toBeFocused();
  }
  await context.close();
});
