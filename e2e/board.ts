import { expect, type Browser, type BrowserContextOptions, type Locator, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { BoardDoc } from "../src/board/boardDoc";
import { fromBase64 } from "../src/base64";
import type { Item } from "../src/board/model";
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

/** The dot that says this page is connected to its shared board. */
export const live = (page: Page): Locator => page.locator('#sync-status[data-status="online"]');

/** Shares a new browser's board as Fay and leaves the link's dialog. */
export async function shareBoard(host: Page, relay: Relay, password: string): Promise<string> {
  await visit(host, addressOf(relay));
  await host.locator("#share-button").click();
  const setup = host.locator('#share-dialog [data-step="setup"]');
  await setup.locator('[name="name"]').fill("Fay");
  await setup.locator('[name="password"]').fill(password);
  await setup.locator('button[value="share"]').click();
  await expect(live(host)).toBeVisible();
  // The board can be online a moment before the dialog shows its link.
  await expect(host.locator('#share-dialog [name="link"]')).toHaveValue(/#board=/);
  const link = await host.locator('#share-dialog [name="link"]').inputValue();
  await host.locator('#share-dialog button[value="done"]').click();
  return link;
}

/** Joins the board behind `link` as Pat. */
export async function joinBoard(guest: Page, link: string, password: string): Promise<void> {
  await visit(guest, link);
  const dialog = guest.locator("#join-dialog");
  await dialog.locator('[name="name"]').fill("Pat");
  await dialog.locator('[name="password"]').fill(password);
  await dialog.locator('button[value="join"]').click();
  await expect(live(guest)).toBeAttached();
  await expect(dialog).toBeHidden();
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

/** Presses what stands behind More in the bar of a selection: `front`, `back` or `lock`. */
export async function chooseInMore(page: Page, name: "front" | "back" | "lock"): Promise<void> {
  await page.locator("#bar-more").click();
  await page.locator(`.bar-menu [data-action="${name}"]`).click();
}

/** What opens and closes the Frames panel: a button at the bottom, in small windows one on the right edge. */
export const framesButton = (page: Page): Locator => page.locator('#frames-toggle:visible, .panel-rail [data-panel="frames"]:visible');

/** Adds a note with its shortcut, its middle at `x`, `y`, and leaves it selected. */
export async function addNote(page: Page, x: number, y: number, text: string): Promise<Locator> {
  await page.keyboard.press("n");
  await page.mouse.click(x, y);
  await page.keyboard.type(text);
  await page.keyboard.press("Escape");
  return page.locator(".item.sticky", { hasText: text });
}

/**
 * Every visible button in `parent` can be pressed: it is enabled, wholly on screen, and nothing lies above its middle,
 * if need be after scrolling its panel. This moves no mouse: one that rests on the colors opens the palette, which then
 * covers other buttons, and slow browsers do rest there.
 */
export async function allPressable(parent: Locator): Promise<void> {
  const buttons = parent.locator("button:visible");
  await expect(buttons).not.toHaveCount(0);
  const unpressable = (): Promise<string[]> =>
    buttons.evaluateAll((all) =>
      (all as HTMLButtonElement[])
        .filter((button) => {
          button.scrollIntoView({ block: "center" });
          const { left, top, right, bottom, width, height } = button.getBoundingClientRect();
          const onScreen = left > -1 && top > -1 && right < innerWidth + 1 && bottom < innerHeight + 1;
          const above = document.elementFromPoint(left + width / 2, top + height / 2);
          return button.disabled || !onScreen || !button.contains(above);
        })
        .map((button) => button.title || button.textContent),
    );
  await expect.poll(unpressable).toEqual([]);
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

/** Pastes as if from another app. Not with a `ClipboardEvent`, whose data Firefox hides from the page. */
export const paste = (page: Page, text: string, html = ""): Promise<void> =>
  page.evaluate(
    ([plain, rich]) => {
      const clipboardData = { files: [], items: [], getData: (type: string) => (type === "text/plain" ? plain : type === "text/html" ? rich : "") };
      const event = Object.defineProperty(new Event("paste", { bubbles: true, cancelable: true }), "clipboardData", { value: clipboardData });
      document.activeElement!.dispatchEvent(event);
    },
    [text, html],
  );

/** What other apps get as plain text when the selection is copied. */
export const copiedText = (page: Page): Promise<string> =>
  page.evaluate(() => {
    let text = "";
    const clipboardData = { setData: (type: string, value: string) => void (type === "text/plain" && (text = value)) };
    document.activeElement!.dispatchEvent(Object.defineProperty(new Event("copy", { bubbles: true, cancelable: true }), "clipboardData", { value: clipboardData }));
    return text;
  });

/** Makes this page a moderator, if it is not one. */
export async function moderate(page: Page): Promise<void> {
  const button = page.locator("#moderation-button");
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
}

/** Chooses an entry of the Guide menu and returns the dialog it opens. */
export async function guide(host: Page, activity: "timer" | "writing" | "vote"): Promise<Locator> {
  await host.locator("#guide-button").click();
  await host.locator(`#start-${activity}`).click();
  const dialog = host.locator(`#${activity}-dialog`);
  await expect(dialog).toBeVisible();
  return dialog;
}

export const start = (dialog: Locator): Promise<void> => dialog.locator('button[value="start"]').click();

/** The entries of the Guide menu that start something, with why they cannot. */
export async function startEntries(host: Page): Promise<string[]> {
  await host.locator("#guide-button").click();
  const entries = await host.locator('#guide-menu [id^="start-"]').evaluateAll((items) =>
    items.map((item) => [...item.children].filter((part) => !(part as HTMLElement).hidden).map((part) => part.textContent).join(": ")),
  );
  await host.locator("#guide-button").click();
  return entries;
}
