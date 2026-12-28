import { expect, test, type Locator, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";
import { addNote, addressOf, framesButton, phone, reload, storedItems, visit } from "./board";

/** Putting frames in order in the Frames panel, on a board from the Brainstorm template. */
let relay: Relay;
test.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js") });
});
test.afterAll(async () => {
  await relay.stop();
});

const QUESTION = "Question";
const WRITING = "1 · Silent writing (8 min)";
const CLUSTER = "2 · Cluster (10 min)";
const VOTE = "3 · Vote (5 min)";
const TOP = "4 · Top 3 (10 min)";
const ACTIONS = "Actions: who / what / by when";
const ORDER = [QUESTION, WRITING, CLUSTER, VOTE, TOP, "Decisions", ACTIONS, "Parking lot"];

const titles = (page: Page): Locator => page.locator("#frames-list .frame-title");
const row = (page: Page, title: string): Locator => page.locator("#frames-list li").filter({ has: page.getByText(title, { exact: true }) });
const entry = (page: Page, title: string): Locator => row(page, title).locator("button[data-id]");

async function openBrainstorm(page: Page): Promise<void> {
  await visit(page, addressOf(relay));
  await page.locator("#boards-button").click();
  await page.locator('#boards-menu [data-action="new-board"]').click();
  await page.locator("#template-list button").filter({ hasText: "Brainstorm" }).click();
  await expect(page.locator("#new-dialog")).toBeHidden();
  await page.keyboard.press("Escape");
  if (await page.locator("#frames-panel").isHidden()) await framesButton(page).click();
  await expect(titles(page)).toHaveCount(ORDER.length);
}

/** Where to press to drag the entry `title`. */
async function handleOf(page: Page, title: string): Promise<{ x: number; y: number }> {
  await row(page, title).hover();
  const handle = row(page, title).locator(".frame-handle");
  await expect(handle).toBeVisible();
  const box = (await handle.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Presses the handle of `title` and moves to the upper edge of the entry `before`, without letting go. */
async function dragAbove(page: Page, title: string, before: string): Promise<void> {
  const from = await handleOf(page, title);
  const target = (await row(page, before).boundingBox())!;
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x, target.y + 3, { steps: 6 });
}

const boxes = async (page: Page): Promise<string[]> =>
  (await storedItems(page)).flatMap((item) => (item.kind === "frame" ? [[item.id, item.x, item.y, item.w, item.h].join(" ")] : [])).sort();

test.describe("with a mouse", () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  test.beforeEach(({ page }) => openBrainstorm(page));

  test("dragging an entry changes the order, moves nothing on the board, and one Undo takes it back", async ({ page }) => {
    await expect(titles(page)).toHaveText(ORDER);
    await expect.poll(() => boxes(page).catch(() => [])).toHaveLength(ORDER.length);
    const before = await boxes(page);
    await dragAbove(page, "Decisions", WRITING);
    await expect(page.locator(".frame-drop")).toBeVisible();
    await page.mouse.up();
    await expect(page.locator(".frame-drop")).toBeHidden();
    const sorted = [QUESTION, "Decisions", WRITING, CLUSTER, VOTE, TOP, ACTIONS, "Parking lot"];
    await expect(titles(page)).toHaveText(sorted);
    await expect.poll(() => storedItems(page)).toContainEqual(expect.objectContaining({ kind: "frame", text: "Decisions", order: 1 }));
    expect(await boxes(page)).toEqual(before);

    await reload(page);
    await expect(titles(page)).toHaveText(sorted);
  });

  test("one Undo takes a drag back", async ({ page }) => {
    await dragAbove(page, "Parking lot", QUESTION);
    await page.mouse.up();
    await expect(titles(page).first()).toHaveText("Parking lot");
    await page.locator('[data-action="undo"]:visible').click();
    await expect(titles(page)).toHaveText(ORDER);
  });

  test("Escape cancels a drag and leaves the selection alone", async ({ page }) => {
    await addNote(page, 600, 300, "selected");
    await dragAbove(page, "Decisions", WRITING);
    await page.keyboard.press("Escape");
    await expect(page.locator(".frame-drop")).toBeHidden();
    await page.mouse.up();
    await expect(titles(page)).toHaveText(ORDER);
    await expect(page.locator(".selection-box")).toHaveCount(1);
  });

  test("Alt and the arrow keys move the focused entry, not the note selected on the board", async ({ page }) => {
    const note = await addNote(page, 600, 300, "selected");
    const place = await note.boundingBox();
    await entry(page, QUESTION).focus();
    await page.keyboard.press("Alt+ArrowUp");
    await expect(titles(page)).toHaveText(ORDER);
    await page.keyboard.press("Alt+ArrowDown");
    await expect(titles(page)).toHaveText([WRITING, QUESTION, ...ORDER.slice(2)]);
    await expect(entry(page, QUESTION)).toBeFocused();
    await page.keyboard.press("Alt+ArrowUp");
    await expect(titles(page)).toHaveText(ORDER);
    expect(await note.boundingBox()).toEqual(place);

    await entry(page, "Parking lot").focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect(titles(page)).toHaveText(ORDER);
  });

  test("inner frames stay with the frame around them", async ({ page }) => {
    await entry(page, CLUSTER).click();
    const cluster = (await page.locator(`.item.frame`, { hasText: CLUSTER }).boundingBox())!;
    for (const [name, left] of [["Inner A", 0.15], ["Inner B", 0.45]] as const) {
      await page.keyboard.press("f");
      await page.mouse.move(cluster.x + cluster.width * left, cluster.y + cluster.height * 0.5);
      await page.mouse.down();
      await page.mouse.move(cluster.x + cluster.width * (left + 0.15), cluster.y + cluster.height * 0.7, { steps: 4 });
      await page.mouse.up();
      await page.keyboard.press("Enter");
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.type(name);
      await page.keyboard.press("Escape");
    }
    const inside = [QUESTION, WRITING, CLUSTER, "Inner A", "Inner B", ...ORDER.slice(3)];
    await expect(titles(page)).toHaveText(inside);

    await dragAbove(page, "Inner B", QUESTION);
    await page.mouse.up();
    await expect(titles(page)).toHaveText([QUESTION, WRITING, CLUSTER, "Inner B", "Inner A", ...ORDER.slice(3)]);

    await dragAbove(page, CLUSTER, QUESTION);
    await page.mouse.up();
    await expect(titles(page)).toHaveText([CLUSTER, "Inner B", "Inner A", QUESTION, WRITING, ...ORDER.slice(3)]);
  });

  test("closing the panel during a drag sorts nothing", async ({ page }) => {
    await dragAbove(page, "Decisions", WRITING);
    await page.keyboard.press("Shift+F");
    await page.mouse.up();
    await page.keyboard.press("Shift+F");
    await expect(titles(page)).toHaveText(ORDER);
  });

  test("clicking the handle neither sorts nor goes to the frame", async ({ page }) => {
    const at = await handleOf(page, "Decisions");
    const zoom = await page.locator("#zoom-label").innerText();
    await page.mouse.click(at.x, at.y);
    await expect(titles(page)).toHaveText(ORDER);
    await expect(page.locator("#zoom-label")).toHaveText(zoom);
  });

  test("the list scrolls to the frame in view, but not while the pointer is over it", async ({ page }) => {
    const { width, height } = page.viewportSize()!;
    const last = entry(page, "Parking lot");
    const list = page.locator("#frames-list");
    const scrolled = (): Promise<number> => list.evaluate((el) => el.scrollTop);
    await list.evaluate((el) => (el.style.maxHeight = "100px"));
    await last.click();
    await expect(last).toHaveAttribute("aria-current", "location");
    await list.evaluate((el) => {
      (document.activeElement as HTMLElement).blur();
      el.scrollTop = 0;
    });
    await expect(last).not.toBeInViewport();
    await page.setViewportSize({ width: width - 10, height });
    await page.waitForTimeout(300);
    expect(await scrolled()).toBe(0);

    await page.mouse.move(width / 2, height / 2);
    await page.setViewportSize({ width, height });
    await expect(last).toBeInViewport();
    expect(await scrolled()).toBeGreaterThan(0);
  });

  test("Shift F closes the panel once however long it is held, and is a letter where someone types", async ({ page }) => {
    const panel = page.locator("#frames-panel");
    await page.keyboard.down("Shift");
    await page.keyboard.down("F");
    await expect(panel).toBeHidden();
    await page.keyboard.down("F");
    await page.waitForTimeout(200);
    await expect(panel).toBeHidden();
    await page.keyboard.up("F");
    await page.keyboard.up("Shift");

    await page.locator("#boards-button").click();
    await page.locator('#boards-menu [data-action="rename-board"]').click();
    const name = page.getByRole("textbox", { name: "Board name" });
    await expect(name).toBeFocused();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.press("Shift+F");
    await expect(name).toHaveValue("F");
    await expect(panel).toBeHidden();
  });
});

test.describe("in a low window", () => {
  test.use({ viewport: { width: 1280, height: 300 } });

  test("a long list scrolls while dragging to its edge", async ({ page }) => {
    await openBrainstorm(page);
    const list = (await page.locator("#frames-list").boundingBox())!;
    const from = await handleOf(page, QUESTION);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x, list.y + list.height - 4, { steps: 6 });
    await expect.poll(() => page.locator("#frames-list").evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThan(2);
    await page.mouse.up();
    await expect(titles(page).last()).toHaveText(QUESTION);
  });

  test("a drag from the last visible entry upward does not scroll the list down", async ({ page }) => {
    await openBrainstorm(page);
    const list = page.locator("#frames-list");
    const area = (await list.boundingBox())!;
    const bottom = area.y + area.height;
    const rows = await page.locator("#frames-list li").evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top));
    const last = rows.findLastIndex((top) => top < bottom - 14);
    const handle = page.locator("#frames-list .frame-handle").nth(last);
    const x = (await handle.boundingBox())!.x + 8;
    await page.mouse.move(x, bottom - 8);
    await page.mouse.down();
    await page.mouse.move(x, bottom - 14, { steps: 3 });
    await expect(page.locator(".frame-drop")).toBeAttached();
    await page.waitForTimeout(300);
    expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
    await page.keyboard.press("Escape");
    await page.mouse.up();
  });
});

test("a finger sorts by the handle and scrolls elsewhere", async ({ browser, browserName }) => {
  test.skip(browserName !== "chromium", "only Chromium lets a test move a finger");
  const context = await browser.newContext(phone(browser, 360, 400));
  const page = await context.newPage();
  await openBrainstorm(page);
  await page.evaluate(() => localStorage.setItem("tafel:language", "de"));
  await reload(page);
  await framesButton(page).tap();
  const finger = await context.newCDPSession(page);
  const move = async (from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> => {
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", at?: { x: number; y: number }) => finger.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [at] : [] });
    await touch("touchStart", from);
    for (let step = 1; step <= 8; step++) await touch("touchMove", { x: from.x + ((to.x - from.x) * step) / 8, y: from.y + ((to.y - from.y) * step) / 8 });
    await touch("touchEnd");
  };
  const scrolled = (): Promise<number> => page.locator("#frames-list").evaluate((el) => el.scrollTop);

  const handle = (await row(page, VOTE).locator(".frame-handle").boundingBox())!;
  expect(handle.width).toBeGreaterThanOrEqual(24);
  const top = (await row(page, QUESTION).boundingBox())!;
  await move({ x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 }, { x: handle.x + handle.width / 2, y: top.y + 3 });
  await expect(titles(page).first()).toHaveText(VOTE);

  const sorted = await titles(page).allInnerTexts();
  await page.locator("#frames-list").evaluate((el) => el.scrollTo(0, 0));
  const title = (await titles(page).nth(3).boundingBox())!;
  await move({ x: title.x + 20, y: title.y + 5 }, { x: title.x + 20, y: title.y - 90 });
  await expect.poll(scrolled).toBeGreaterThan(20);
  await expect(titles(page)).toHaveText(sorted);
  await context.close();
});
