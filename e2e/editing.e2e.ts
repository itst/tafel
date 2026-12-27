import { expect, test, type Locator, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";
import { addNote, copiedText, exported, openBoard, paste, storedItems, chooseInMore } from "./board";

/** What people do on every board, through the buttons and shortcuts they use for it. */
let relay: Relay;
test.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js") });
});
test.afterAll(async () => {
  await relay.stop();
});
test.beforeEach(async ({ page }) => {
  await openBoard(page, relay);
});

const action = (page: Page, name: string): Locator => page.locator(`[data-action="${name}"]:visible`);
const notes = (page: Page): Locator => page.locator(".item.sticky");
const selected = (page: Page): Locator => page.locator(".selection-box");

async function placeOf(item: Locator): Promise<{ x: number; y: number; left: number; top: number }> {
  const { x, y, width, height } = (await item.boundingBox())!;
  return { x: x + width / 2, y: y + height / 2, left: Math.round(x), top: Math.round(y) };
}

async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 });
  await page.mouse.up();
}

/** Two notes side by side at different heights, "one" and "two", both selected. */
async function selectTwoNotes(page: Page): Promise<[Locator, Locator]> {
  const one = await addNote(page, 400, 300, "one");
  const two = await addNote(page, 800, 420, "two");
  await page.keyboard.press("ControlOrMeta+a");
  await expect(selected(page)).toHaveCount(2);
  return [one, two];
}

test("connects two notes by dragging, and the connector follows a note that is moved", async ({ page }) => {
  const one = await addNote(page, 400, 300, "one");
  const two = await addNote(page, 900, 300, "two");
  await page.keyboard.press("c");
  await drag(page, await placeOf(one), await placeOf(two));
  const line = page.locator(".connector-line");
  await expect(line).toHaveCount(1);
  const before = await line.getAttribute("d");
  await page.keyboard.press("v");
  const start = await placeOf(two);
  await drag(page, start, { x: start.x + 60, y: start.y + 217 });
  expect((await placeOf(two)).y).toBeCloseTo(start.y + 217, 0);
  await expect(line).not.toHaveAttribute("d", before!);
});

test("draws with the pen", async ({ page }) => {
  await page.keyboard.press("p");
  await drag(page, { x: 400, y: 300 }, { x: 600, y: 400 });
  await expect(page.locator(".item.ink .ink-line")).toHaveCount(1);
});

test("the New board dialog says what each template is for and how long it takes, and keeps Cancel in view", async ({ page }) => {
  for (const [width, height] of [[1280, 800], [1024, 600], [375, 700]] as const) {
    await page.setViewportSize({ width, height });
    await page.locator("#boards-button").click();
    await page.locator('#boards-menu [data-action="new-board"]').click();
    const dialog = page.locator("#new-dialog");
    const retro = dialog.getByRole("button", { name: /^Retrospective 60 min Look back at the last iteration/ });
    await retro.scrollIntoViewIfNeeded();
    await expect(retro).toBeInViewport({ ratio: 1 });
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeInViewport({ ratio: 1 });
    await expect(dialog.locator('button[value="blank"]')).toBeInViewport({ ratio: 1 });
    expect(await dialog.evaluate((element) => [...element.querySelectorAll("*"), element].filter((part) => part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).display !== "inline").length)).toBe(0);
    await dialog.getByRole("button", { name: "Cancel" }).click();
  }
});

test("Undo and Redo show whether there is anything to undo or redo", async ({ page }) => {
  const is = async (undo: boolean, redo: boolean): Promise<void> => {
    await expect(action(page, "undo")).toHaveAttribute("aria-disabled", String(!undo));
    await expect(action(page, "redo")).toHaveAttribute("aria-disabled", String(!redo));
  };
  await is(false, false);
  await page.keyboard.press("n");
  await page.mouse.click(500, 400);
  await page.keyboard.type("Typed");
  await action(page, "undo").click({ force: true });
  await expect(page.getByText("Typed")).toHaveCount(0);
  await expect(action(page, "redo")).toHaveAttribute("aria-disabled", "false");
  await action(page, "redo").click();
  await is(true, false);

  await page.locator("#boards-button").click();
  await page.locator('#boards-menu [data-action="new-board"]').click();
  await page.locator('#new-dialog button[value="blank"]').click();
  await expect(page.locator("#new-dialog")).toBeHidden();
  await is(false, false);
});

test("deletes a selection, and takes it back and repeats it with the buttons and the shortcuts", async ({ page }) => {
  await selectTwoNotes(page);
  await action(page, "delete").click();
  await expect(notes(page)).toHaveCount(0);
  await action(page, "undo").click();
  await expect(notes(page)).toHaveCount(2);
  await action(page, "redo").click();
  await expect(notes(page)).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(notes(page)).toHaveCount(2);
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(notes(page)).toHaveCount(0);
});

test("duplicates a note, leaving the copy selected beside it", async ({ page }) => {
  const note = await addNote(page, 400, 300, "one");
  await action(page, "duplicate").click();
  await expect(note).toHaveCount(2);
  await expect(selected(page)).toHaveCount(1);
  expect((await placeOf(note.last())).left).not.toBe((await placeOf(note.first())).left);
  await page.keyboard.press("Delete");
  await expect(note).toHaveCount(1);
});

test("selects a group as one, and its parts alone once it is ungrouped", async ({ page }) => {
  const [one] = await selectTwoNotes(page);
  await action(page, "group").click();
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(0);
  await one.click();
  await expect(selected(page)).toHaveCount(2);
  await action(page, "ungroup").click();
  await page.keyboard.press("Escape");
  await one.click();
  await expect(selected(page)).toHaveCount(1);
});

test("keeps a locked note in place until it is unlocked", async ({ page }) => {
  const note = await addNote(page, 400, 300, "one");
  await chooseInMore(page, "lock");
  await expect(action(page, "unlock")).toBeVisible();
  await expect(page.locator("#bar-more")).toBeHidden();
  const start = await placeOf(note);
  await page.keyboard.press("Delete");
  await page.keyboard.press("Shift+ArrowDown");
  expect(await placeOf(note)).toEqual(start);
  await action(page, "unlock").click();
  await expect(action(page, "unlock")).toBeHidden();
  await page.keyboard.press("Shift+ArrowDown");
  expect((await placeOf(note)).top).toBe(start.top + 10);
});

test("aligns notes and spreads them out", async ({ page }) => {
  const [one, two] = await selectTwoNotes(page);
  await page.locator("#arrange-toggle").click();
  await page.locator('[data-arrange="align:top"]').click();
  expect((await placeOf(two)).top).toBe((await placeOf(one)).top);
  const three = await addNote(page, 1000, 500, "three");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Alt+Shift+H");
  const [a, b, c] = await Promise.all([one, two, three].map(placeOf));
  expect(Math.abs(b.x - a.x - (c.x - b.x))).toBeLessThanOrEqual(1);
});

test("brings a note to the front and sends it to the back", async ({ page }) => {
  await addNote(page, 400, 300, "one");
  await addNote(page, 800, 300, "two");
  await expect(notes(page)).toHaveText(["one", "two"]);
  await chooseInMore(page, "back");
  await expect(notes(page)).toHaveText(["two", "one"]);
  await chooseInMore(page, "front");
  await expect(notes(page)).toHaveText(["one", "two"]);
});

test("zooms in, out, back to 100% and to fit", async ({ page }) => {
  const zoom = page.locator("#zoom-label");
  await addNote(page, 400, 300, "one");
  await action(page, "zoom-in").click();
  await expect(zoom).toHaveText("120%");
  await action(page, "zoom-out").click();
  await action(page, "zoom-out").click();
  await expect(zoom).toHaveText("83%");
  await action(page, "zoom-reset").click();
  await expect(zoom).toHaveText("100%");
  await page.mouse.move(900, 500);
  await page.mouse.wheel(0, 3000);
  await expect(notes(page)).not.toBeInViewport();
  await action(page, "fit").click();
  await expect(notes(page)).toBeInViewport({ ratio: 1 });
});

test("snaps a dragged note to the edge of another and to the gap between two", async ({ page }) => {
  const [one, two] = [await addNote(page, 300, 300, "one"), await addNote(page, 600, 300, "two")];
  const three = await addNote(page, 1000, 520, "three");
  const [a, b, c] = await Promise.all([one, two, three].map(placeOf));
  await drag(page, c, { x: b.x + (b.x - a.x) + 4, y: a.y + 3 });
  const after = await placeOf(three);
  expect(after.top).toBe(a.top);
  expect(after.x - b.x).toBeCloseTo(b.x - a.x, 0);
});

test("exports a board with an image and imports it again unchanged", async ({ page }) => {
  await addNote(page, 400, 300, "Grüße 🎉");
  const drawing = await page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 40, height: 30 });
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#e53935";
    context.fillRect(0, 0, 40, 30);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.locator("#image-input").setInputFiles({ name: "red.png", mimeType: "image/png", buffer: Buffer.from(drawing, "base64") });
  await expect(page.locator(".item.image image")).toHaveCount(1);
  const file = await exported(page, "json");
  const { items } = JSON.parse(file.toString()) as { items: object[] };
  expect(items).toEqual([expect.objectContaining({ kind: "sticky", text: "Grüße 🎉" }), expect.objectContaining({ kind: "image" })]);

  await page.locator("#import-input").setInputFiles({ name: "Copy.tafel.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ ...JSON.parse(file.toString()), name: "Copy" })) });
  await expect(page.locator("#board-title")).toContainText("Copy");
  await expect.poll(() => storedItems(page)).toEqual(items);
});

test("duplicates the board without the notes of the last group, keeping locked ones, and asks for a name", async ({ page }) => {
  await addNote(page, 400, 300, "prepared");
  await chooseInMore(page, "lock");
  await addNote(page, 800, 300, "idea");
  await page.locator("#boards-button").click();
  await page.locator('#boards-menu [data-action="duplicate-board"]').click();
  const dialog = page.locator("#duplicate-dialog");
  await expect(dialog).toContainText("Without sticky notes (2)");
  await dialog.getByLabel("Without sticky notes (2)").check();
  await expect(dialog.getByLabel("Keep locked sticky notes (1)")).toBeChecked();
  await dialog.getByRole("button", { name: "Duplicate" }).click();
  const name = page.getByRole("textbox", { name: "Board name" });
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("Copy of Untitled board");
  await page.keyboard.press("Escape");
  await expect(notes(page)).toHaveText(["prepared"]);
  await page.locator("#boards-button").click();
  await expect(page.locator("#board-list")).toContainText("Untitled board");
  await expect(page.locator("#board-list")).toContainText("Copy of Untitled board");
});

test("a pasted list becomes one note per line on request, and one Undo brings it back", async ({ page }) => {
  await page.mouse.move(400, 300);
  await paste(page, "- apples\n- pears\n- plums\n- figs");
  await expect(notes(page)).toHaveCount(1);
  await expect(page.locator("#toast")).toContainText("Split into notes");
  await action(page, "split-note").click();
  await expect(notes(page)).toHaveText(["apples", "pears", "plums", "figs"]);
  await expect(selected(page)).toHaveCount(4);
  await expect(action(page, "split-note")).toHaveCount(0);
  const boxes = await Promise.all((await notes(page).all()).map(async (note) => (await note.boundingBox())!));
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1)) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
  expect(await copiedText(page)).toBe("- apples\n- pears\n- plums\n- figs");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(notes(page)).toHaveCount(1);
});

test("a paragraph or two lines offer no split", async ({ page }) => {
  await page.mouse.move(400, 300);
  await paste(page, "Just one thought, however long it may be.\nAnd a second line.");
  await expect(notes(page)).toHaveCount(1);
  await expect(action(page, "split-note")).toHaveCount(0);
});

test("a copied frame brings its notes along when pasted", async ({ page }) => {
  await page.keyboard.press("f");
  await drag(page, { x: 300, y: 250 }, { x: 800, y: 650 });
  await page.keyboard.press("Escape");
  await addNote(page, 550, 450, "inside");
  await page.locator(".item.frame").click({ position: { x: 20, y: 200 } });
  await expect(selected(page)).toHaveCount(1);
  expect(await copiedText(page)).toContain("- inside");
});

test("the toolbar tells screen readers which one tool is active", async ({ page }) => {
  const toolbar = page.locator(".toolbar");
  const pressed = toolbar.getByRole("button", { pressed: true });
  await expect(page.locator(".toolbar > button[aria-pressed], .shape-tool > button[aria-pressed]")).toHaveCount(7);
  for (const [key, name] of [["v", /^Select/], ["n", /^Sticky note/], ["t", /^Text/], ["r", "Shapes"], ["o", "Shapes"], ["f", /^Frame/], ["p", /^Pen/], ["c", /^Connector/], ["Escape", /^Select/]] as const) {
    await page.keyboard.press(key);
    await expect(pressed).toHaveCount(1);
    await expect(pressed).toHaveAccessibleName(name);
  }
});

test("a new page starts with Select marked as active for screen readers", async ({ page }) => {
  const pressed = page.locator(".toolbar").getByRole("button", { pressed: true });
  await expect(pressed).toHaveCount(1);
  await expect(pressed).toHaveAccessibleName(/^Select/);
});
