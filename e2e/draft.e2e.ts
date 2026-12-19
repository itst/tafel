import { expect, test, type Page } from "@playwright/test";
import { rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseDraftLink } from "../shared/drafts";
import { startRelay, type Relay } from "../test/relay";
import { addNote, addressOf, openBoard, phone, reload, storedItems, visit } from "./board";

let relay: Relay;
test.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js"), env: { MCP: "on", PUBLIC_URL: "http://127.0.0.1/" } });
});
test.afterAll(() => relay.stop());

const note = (id: string, x: number, text: string): object => ({ id, kind: "sticky", x, y: 0, w: 160, h: 160, text, color: "#fff176", fontSize: 18 });

/** Calls a tool as an assistant would and returns what it answers. */
async function assistant(tool: string, args: object): Promise<string> {
  const body = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } });
  const response = await fetch(`${addressOf(relay)}mcp`, { method: "POST", headers: { "content-type": "application/json" }, body });
  const { result } = (await response.json()) as { result: { content: { text: string }[]; isError?: true } };
  if (result.isError) throw new Error(result.content[0].text);
  return result.content[0].text;
}

/** A draft with one note, as the link's end. */
async function createDraft(name = "Sailboat"): Promise<string> {
  const text = await assistant("create_draft", { name, items: [note("wind", 3000, "Wind")] });
  return /#draft=\S+/.exec(text)![0];
}
const rename = (link: string, name: string): Promise<string> => assistant("change_draft", { link, name });
const expire = (link: string): Promise<void> => rm(join(relay.dataDir, "drafts", parseDraftLink(link)!.id));

const boards = (page: Page): Promise<string[]> => page.locator("#board-list [data-board]").allTextContents();
const currentId = (page: Page): Promise<string | null> => page.evaluate(() => localStorage.getItem("tafel:last-board"));
const title = (page: Page) => page.locator("#board-title");
const notice = (page: Page) => page.locator("#draft-notice");
/** Opens a link in a tab that shows Tafel already. */
const follow = (page: Page, link: string): Promise<void> => page.evaluate((hash) => void (location.hash = hash), link);
/** Whether this browser has stored that the open board's notice was closed; a reload right after the click could come before that. */
const noticeClosed = (page: Page): Promise<boolean> =>
  page.evaluate(
    () =>
      new Promise((done) => {
        indexedDB.open("tafel").onsuccess = ({ target }) => {
          const db = (target as IDBOpenDBRequest).result;
          const stored = db.transaction("boards").objectStore("boards").get(localStorage.getItem("tafel:last-board")!);
          stored.onsuccess = () => {
            db.close();
            done(stored.result.draft?.noticeClosed === true);
          };
        };
      }),
  );
const storedTexts = async (page: Page): Promise<unknown[]> => (await storedItems(page)).map((item) => ("text" in item ? item.text : undefined));

test("opens a draft as the only board of a new browser and takes the key out of the address", async ({ page }) => {
  const link = await createDraft();
  await visit(page, addressOf(relay) + link);
  await expect(title(page)).toHaveText("Sailboat");
  await expect(page.locator(".item.sticky", { hasText: "Wind" })).toBeInViewport();
  expect(page.url()).toBe(addressOf(relay));
  expect(await boards(page)).toEqual(["Sailboat"]);
  expect(await currentId(page)).not.toBe(parseDraftLink(link)!.id);
  await reload(page);
  await expect(title(page)).toHaveText("Sailboat");
});

test("opens its copy again while the draft is the same, also once the draft has expired", async ({ page }) => {
  const link = await createDraft();
  await visit(page, addressOf(relay) + link);
  await expect(title(page)).toHaveText("Sailboat");
  const copy = await currentId(page);
  for (const before of [async () => undefined, () => expire(link)]) {
    await before();
    await openBoard(page, relay);
    await follow(page, link);
    await expect(title(page)).toHaveText("Sailboat");
    expect(await currentId(page)).toBe(copy);
  }
});

test("replaces an unchanged copy with the newer draft", async ({ page }) => {
  const link = await createDraft();
  await visit(page, addressOf(relay) + link);
  await expect(title(page)).toHaveText("Sailboat");
  await page.mouse.move(400, 400);
  await page.mouse.wheel(0, 200);
  await reload(page);
  await rename(link, "Greener");
  await follow(page, link);
  await expect(title(page)).toHaveText("Greener");
  await expect.poll(() => boards(page)).toEqual(["Greener"]);
  await reload(page);
  expect(await boards(page)).toEqual(["Greener"]);
});

test("keeps a copy edited just before", async ({ page }) => {
  const link = await createDraft();
  await visit(page, addressOf(relay) + link);
  await expect(title(page)).toHaveText("Sailboat");
  await rename(link, "Greener");
  await addNote(page, 400, 500, "Mine");
  await follow(page, link);
  await expect(title(page)).toHaveText("Greener");
  await expect(page.locator("#toast")).toContainText("Your own version is still in the Boards menu");
  await expect.poll(() => boards(page)).toEqual(["Greener", "Sailboat"]);
  await page.locator("#boards-button").click();
  await page.locator("#board-list [data-board]", { hasText: "Sailboat" }).click();
  await expect(page.locator(".item.sticky", { hasText: "Mine" })).toHaveCount(1);
});

test("keeps a copy edited in another tab", async ({ page, context }) => {
  const link = await createDraft();
  await visit(page, addressOf(relay) + link);
  await expect(title(page)).toHaveText("Sailboat");
  const other = await context.newPage();
  await visit(other, addressOf(relay));
  await openBoard(page, relay);
  await addNote(other, 400, 500, "Mine");
  await other.waitForTimeout(800);
  await rename(link, "Greener");
  await follow(page, link);
  await expect(title(page)).toHaveText("Greener");
  await reload(page);
  expect(await boards(page)).toEqual(["Greener", "Untitled board", "Sailboat"]);
});

test("loses no board when two tabs open the link", async ({ page, context }) => {
  const link = await createDraft();
  await openBoard(page, relay);
  await addNote(page, 400, 500, "Mine");
  await expect.poll(() => storedTexts(page)).toContain("Mine");
  const other = await context.newPage();
  await Promise.all([visit(page, addressOf(relay) + link), visit(other, addressOf(relay) + link)]);
  for (const tab of [page, other]) await expect(title(tab)).toHaveText("Sailboat");
  await rename(link, "Greener");
  await Promise.all([follow(page, link), follow(other, link)]);
  for (const tab of [page, other]) await expect(title(tab)).toHaveText("Greener");
  await reload(page);
  const names = await boards(page);
  expect(names).toContain("Greener");
  expect(names).toContain("Untitled board");
});

test("shows the notice until it is closed, and closing it is no change", async ({ page }) => {
  const link = await createDraft();
  await visit(page, addressOf(relay) + link);
  await expect(notice(page)).toBeVisible();
  await reload(page);
  await expect(notice(page)).toBeVisible();
  await page.locator("#draft-close").click();
  await expect(notice(page)).toBeHidden();
  await expect.poll(() => noticeClosed(page)).toBe(true);
  await reload(page);
  await expect(title(page)).toHaveText("Sailboat");
  await expect(notice(page)).toBeHidden();
  await rename(link, "Greener");
  await follow(page, link);
  await expect(title(page)).toHaveText("Greener");
  await expect.poll(() => boards(page)).toEqual(["Greener"]);
});

test("shares a draft under another id; the assistant then still reads only the draft", async ({ page }) => {
  const link = await createDraft();
  await visit(page, addressOf(relay) + link);
  await page.locator("#draft-share").click();
  const setup = page.locator('#share-dialog [data-step="setup"]');
  await setup.locator('[name="name"]').fill("Ada");
  await setup.locator('[name="password"]').fill("a long enough password");
  await setup.locator('button[value="share"]').click();
  const shared = page.locator('#share-dialog [data-step="link"] [name="link"]');
  await expect(shared).toHaveValue(/#board=/);
  expect(await shared.inputValue()).not.toContain(parseDraftLink(link)!.id);
  await page.keyboard.press("Escape");
  await expect(notice(page)).toBeHidden();
  await addNote(page, 400, 500, "Confidential");
  await expect.poll(() => storedTexts(page)).toContain("Confidential");
  expect(await assistant("read_draft", { link })).not.toContain("Confidential");
  await rename(link, "Greener");
  await follow(page, link);
  await expect(title(page)).toHaveText("Greener");
  await expect.poll(() => boards(page)).toEqual(["Greener", "Sailboat"]);
});

test("says what is wrong with an expired and a cut-off link, and keeps the open board", async ({ page }) => {
  await openBoard(page, relay);
  const board = await currentId(page);
  const link = await createDraft();
  await expire(link);
  for (const [hash, message] of [[link, "expired"], [link.slice(0, -3), "incomplete"]]) {
    await follow(page, hash);
    await expect(page.locator("#toast")).toContainText(message);
    expect(await currentId(page)).toBe(board);
    expect(page.url()).toBe(addressOf(relay));
  }
});

test("opens the copy without a connection, and says so when there is none", async ({ page }) => {
  const [link, unknown] = [await createDraft(), await createDraft("Other")];
  await visit(page, addressOf(relay) + link);
  await expect(title(page)).toHaveText("Sailboat");
  await openBoard(page, relay);
  await page.route("**/drafts/*", (route) => route.abort());
  await follow(page, unknown);
  await expect(page.locator("#toast")).toContainText("could not be loaded");
  await follow(page, link);
  await expect(title(page)).toHaveText("Sailboat");
});

test("a phone in German shows the notice and its Share button", async ({ browser }) => {
  const context = await browser.newContext({ ...phone(browser, 360, 740), locale: "de-DE" });
  const page = await context.newPage();
  await visit(page, addressOf(relay) + (await createDraft()));
  await expect(notice(page)).toContainText("Dieses Board ist nur in diesem Browser. Teile es, um andere einzuladen.");
  await expect(page.locator("#draft-close")).toBeInViewport({ ratio: 1 });
  await page.locator("#draft-share").tap();
  await expect(page.locator("#share-dialog")).toBeVisible();
  await context.close();
});
