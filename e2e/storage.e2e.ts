import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";
import { addNote, addressOf, openBoard, reload, storedItems, visit } from "./board";

let relay: Relay;
test.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js") });
});
test.afterAll(async () => {
  await relay.stop();
});

/**
 * Lets the next write of this kind succeed as a request and then fail when its transaction is committed, as a full disk
 * does. Writes of the board `except` go through: Tafel saves the open board by itself, e.g. its view after a first visit.
 */
async function failNextWrite(page: Page, method: "put" | "add", except?: string): Promise<void> {
  await page.evaluate(([name, spared]) => {
    const original = IDBObjectStore.prototype[name];
    IDBObjectStore.prototype[name] = function (this: IDBObjectStore, ...args: Parameters<IDBObjectStore["put"]>) {
      if (spared !== undefined && (args[0] as { id: string }).id === spared) return original.apply(this, args);
      IDBObjectStore.prototype[name] = original;
      const request = original.apply(this, args);
      request.addEventListener("success", () => this.transaction.abort());
      return request;
    };
  }, [method, except] as const);
}

/** Whether a board is stored in this browser with the keys of its link. */
const storedAsShared = (page: Page): Promise<boolean> =>
  page.evaluate(
    () =>
      new Promise<boolean>((resolve, reject) => {
        const opening = indexedDB.open("tafel");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const reading = opening.result.transaction("boards").objectStore("boards").getAll();
          reading.onerror = () => reject(reading.error);
          reading.onsuccess = () => {
            opening.result.close();
            resolve((reading.result as { keys?: unknown }[]).some((board) => board.keys !== undefined));
          };
        };
      }),
  );

const boardEntries = (page: Page) => page.locator("#board-list button");

test("says so when the boards cannot be read, and opens them on another try", async ({ page }) => {
  await visit(page, addressOf(relay));
  const id = await boardEntries(page).getAttribute("data-board");
  await page.addInitScript(() => {
    const open = IDBFactory.prototype.open;
    let blocked = true;
    IDBFactory.prototype.open = function (this: IDBFactory, ...args: Parameters<IDBFactory["open"]>) {
      if (!blocked) return open.apply(this, args);
      blocked = false;
      throw new DOMException("Storage blocked", "SecurityError");
    };
  });
  await page.reload({ waitUntil: "commit" });
  const dialog = page.locator("#storage-dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(dialog).toBeHidden();
  await expect(boardEntries(page)).toHaveAttribute("data-board", id!);
});

test("a new board that cannot be stored is not opened, and the open one stays", async ({ page }) => {
  await visit(page, addressOf(relay));
  const id = await boardEntries(page).getAttribute("data-board");
  await failNextWrite(page, "put", id!);
  await page.locator("#boards-button").click();
  await page.locator('[data-action="new-board"]').click();
  await page.locator('#new-dialog button[value="blank"]').click();
  await expect(page.locator("#toast")).toContainText("could not save");
  await expect(boardEntries(page)).toHaveCount(1);
  await reload(page);
  await expect(boardEntries(page)).toHaveCount(1);
  await expect(boardEntries(page)).toHaveAttribute("data-board", id!);
});

test("the only board survives when deleting it fails", async ({ page }) => {
  await visit(page, addressOf(relay));
  const id = await boardEntries(page).getAttribute("data-board");
  await failNextWrite(page, "add");
  await page.locator("#boards-button").click();
  await page.locator('[data-action="delete-board"]').click();
  await page.locator('#question-dialog button[value="yes"]').click();
  await expect(page.locator("#toast")).toContainText("could not save");
  await reload(page);
  await expect(boardEntries(page)).toHaveAttribute("data-board", id!);
});

test("asks before leaving a board whose changes could not be saved, and keeps them for whoever stays", async ({ page }) => {
  await openBoard(page, relay);
  const title = page.locator("#board-title");
  const other = page.locator('#board-list [aria-checked="false"]');
  await page.locator("#boards-button").click();
  await page.locator('[data-action="rename-board"]').click();
  await title.locator("input").fill("Keep this edit");
  await failNextWrite(page, "put");
  await page.evaluate(() => {
    document.querySelector<HTMLInputElement>("#board-title input")!.blur();
    document.querySelector<HTMLButtonElement>('#board-list [aria-checked="false"]')!.click();
  });
  const question = page.locator("#question-dialog");
  await expect(question).toContainText("Keep this edit");
  await question.locator('button[value="cancel"]').click();
  await expect(title).toHaveText("Keep this edit");
  await page.locator("#boards-button").click();
  await other.click();
  await expect(title).not.toHaveText("Keep this edit");
  await reload(page);
  await expect(other).toHaveText("Keep this edit");
});

test("the only board survives when its replacement cannot even be handed to the browser", async ({ page }) => {
  await visit(page, addressOf(relay));
  const id = await boardEntries(page).getAttribute("data-board");
  await page.evaluate(() => {
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = () => {
      IDBObjectStore.prototype.add = add;
      throw new DOMException("The record could not be cloned", "DataCloneError");
    };
  });
  await page.locator("#boards-button").click();
  await page.locator('[data-action="delete-board"]').click();
  await page.locator('#question-dialog button[value="yes"]').click();
  await expect(page.locator("#toast")).toContainText("could not save");
  await reload(page);
  await expect(boardEntries(page)).toHaveAttribute("data-board", id!);
});

test("says so when a board is shared but the browser could not store that, and stores it later", async ({ page }) => {
  await openBoard(page, relay);
  await page.locator("#share-button").click();
  const dialog = page.locator("#share-dialog");
  await dialog.locator('input[name="name"]').fill("Ada");
  await dialog.locator('input[name="password"]').fill("correct horse battery");
  await failNextWrite(page, "put");
  await dialog.getByRole("button", { name: "Create link" }).click();
  await expect(dialog.locator("#share-unsaved")).toBeVisible();
  await expect(dialog.locator('input[name="link"]')).toHaveValue(/#board=/);
  expect(await storedAsShared(page)).toBe(false);
  await dialog.getByRole("button", { name: "Done" }).click();
  await page.locator("#boards-button").click();
  await page.locator('[data-action="rename-board"]').click();
  await page.locator("#board-title input").fill("Shared after all");
  await page.locator("#board-title input").press("Enter");
  await expect.poll(() => storedAsShared(page)).toBe(true);
});

test("says so when another board cannot be read, and stays on the open one", async ({ page }) => {
  await openBoard(page, relay);
  const open = await page.locator('#board-list [aria-checked="true"]').getAttribute("data-board");
  await page.evaluate(() => {
    const get = IDBObjectStore.prototype.get;
    IDBObjectStore.prototype.get = () => {
      IDBObjectStore.prototype.get = get;
      throw new DOMException("Storage blocked", "UnknownError");
    };
  });
  await page.locator("#boards-button").click();
  await page.locator('#board-list [aria-checked="false"]').click();
  await expect(page.locator("#toast")).toContainText("could not read");
  await expect(page.locator('#board-list [aria-checked="true"]')).toHaveAttribute("data-board", open!);
});

test("a board deleted in one tab closes in the other and stays deleted", async ({ page, context }) => {
  await openBoard(page, relay);
  const other = await context.newPage();
  await visit(other, addressOf(relay));
  await expect(boardEntries(other)).toHaveCount(2);
  await page.locator("#boards-button").click();
  await page.locator('[data-action="delete-board"]').click();
  await page.locator('#question-dialog button[value="yes"]').click();
  await expect(boardEntries(page)).toHaveCount(1);
  await expect(other.locator("#toast")).toContainText("was deleted in another tab");
  await expect(boardEntries(other)).toHaveCount(1);
  await other.mouse.move(600, 400);
  await other.mouse.wheel(0, 300);
  await other.waitForTimeout(1000);
  await reload(page);
  await expect(boardEntries(page)).toHaveCount(1);
});

test("keeps what was done right before a reload", async ({ page }) => {
  await openBoard(page, relay);
  const first = await addNote(page, 500, 400, "Well before");
  await expect.poll(() => storedItems(page)).toHaveLength(1);
  const last = await addNote(page, 800, 400, "Last words");
  await reload(page);
  await expect(last).toBeVisible();
  await expect(first).toBeVisible();
  await expect.poll(() => storedItems(page)).toHaveLength(2);
  await expect.poll(() => page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith("tafel:last-changes:")))).toEqual([]);
});

test("keeps what was done right before the tab is closed", async ({ page, context }) => {
  await openBoard(page, relay);
  await addNote(page, 500, 400, "Last words");
  await page.close({ runBeforeUnload: true });
  const next = await context.newPage();
  await visit(next, addressOf(relay));
  await expect(next.locator(".item.sticky", { hasText: "Last words" })).toBeVisible();
});
