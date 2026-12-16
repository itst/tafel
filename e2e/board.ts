import { expect, type Browser, type BrowserContextOptions, type Locator, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { BoardDoc } from "../src/boardDoc";
import { fromBase64 } from "../src/base64";
import type { Item } from "../src/model";
import type { Relay } from "../test/relay";

export const addressOf = (relay: Relay): string => `http://127.0.0.1:${relay.port}/`;

/** What makes a browser context a phone of this size. Playwright's Firefox sends no pointer events as a mobile device, so there it is only a small touchscreen. */
export const phone = (browser: Browser, width: number, height: number): BrowserContextOptions => ({
  viewport: { width, height },
  hasTouch: true,
  isMobile: browser.browserType().name() !== "firefox",
});

/** Until Tafel has read its boards and shows the open one's name, buttons are there but do nothing yet. */
const started = (page: Page): Promise<void> => expect(page.locator("#board-title")).not.toBeEmpty();

/** Opens Tafel at `address` and waits until it can be used. */
export async function visit(page: Page, address: string): Promise<void> {
  await page.goto(address);
  await started(page);
}

/** Reloads Tafel and waits until it can be used. */
export async function reload(page: Page): Promise<void> {
  await page.reload();
  await started(page);
}

/** A new blank board, its name no longer being edited. */
export async function openBoard(page: Page, relay: Relay): Promise<void> {
  await visit(page, addressOf(relay));
  await page.locator("#boards-button").click();
  await page.locator('#boards-menu [data-action="new-board"]').click();
  await page.locator('#new-dialog button[value="blank"]').click();
  await expect(page.getByRole("textbox", { name: /^(Board name|Name des Boards)$/ })).toBeFocused();
  await page.keyboard.press("Escape");
}

/** Adds a note with its shortcut, its middle at `x`, `y`, and leaves it selected. */
export async function addNote(page: Page, x: number, y: number, text: string): Promise<Locator> {
  await page.keyboard.press("n");
  await page.mouse.click(x, y);
  await page.keyboard.type(text);
  await page.keyboard.press("Escape");
  return page.locator(".item.sticky", { hasText: text });
}

/** The open board's items as this browser has stored them, which happens a moment after an edit. */
export async function storedItems(page: Page): Promise<Item[]> {
  const state = await page.evaluate(async () => {
    const result = <T>(request: IDBRequest<T>): Promise<T> =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const db = await result(indexedDB.open("tafel"));
    const record = (await result(db.transaction("boards").objectStore("boards").get(localStorage.getItem("tafel:last-board")!))) as { state: Uint8Array };
    db.close();
    return btoa(Array.from(record.state, (byte) => String.fromCharCode(byte)).join(""));
  });
  return new BoardDoc(fromBase64(state)).items;
}

/** Reloads once `kind` is stored with `fields`; a reload before that could lose the edit a test has just made. */
export async function reloadOnceStored(page: Page, kind: Item["kind"], fields: object): Promise<void> {
  await expect.poll(() => storedItems(page)).toContainEqual(expect.objectContaining({ kind, ...fields }));
  await reload(page);
}

/** What the Boards menu's export named `format` downloads. */
export async function exported(page: Page, format: "json" | "png" | "svg"): Promise<Buffer> {
  await page.locator("#boards-button").click();
  const download = page.waitForEvent("download");
  await page.locator(`[data-action="export-${format}"]`).click();
  return readFile(await (await download).path());
}
