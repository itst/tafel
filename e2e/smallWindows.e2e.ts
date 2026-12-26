import { expect, test, type Locator, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";
import { addNote, allPressable, chooseInMore, openBoard, paste, phone, storedItems } from "./board";

let relay: Relay;

test.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js") });
});

test.afterAll(async () => {
  await relay.stop();
});

const bar = (page: Page): Locator => page.locator(".contextbar");
const more = (page: Page): Locator => page.locator("#bar-more");
const action = (page: Page, name: string): Locator => page.locator(`.contextbar [data-action="${name}"]`);

/** The corners of `panel` that something else lies above. */
const coveredCorners = (panel: Locator): Promise<string[]> =>
  panel.evaluate((element) => {
    const { left, top, right, bottom } = element.getBoundingClientRect();
    const inset = 12;
    const corners = { "top left": [left + inset, top + inset], "top right": [right - inset, top + inset], "bottom left": [left + inset, bottom - inset], "bottom right": [right - inset, bottom - inset] };
    return Object.entries(corners).flatMap(([name, [x, y]]) => (element.contains(document.elementFromPoint(x, y)) ? [] : [name]));
  });

test("a small window has a short bar, and More shows the rest until the selection changes", async ({ browser }) => {
  const context = await browser.newContext({ ...phone(browser, 375, 667), locale: "de-DE" });
  const page = await context.newPage();
  await openBoard(page, relay);
  const note = await addNote(page, 220, 400, "Idee");
  await expect(more(page)).toHaveText("Mehr");
  await expect(action(page, "edit")).toBeVisible();
  await expect(action(page, "delete")).toBeVisible();
  await expect(action(page, "duplicate")).toBeHidden();
  await expect(page.locator(".font-size")).toBeHidden();
  await allPressable(bar(page));
  expect((await bar(page).boundingBox())!.height).toBeLessThanOrEqual(120);

  await more(page).tap();
  await expect(more(page)).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator(".font-size")).toBeVisible();
  await allPressable(bar(page));
  await more(page).tap();
  await expect(action(page, "duplicate")).toBeHidden();

  await more(page).tap();
  await action(page, "duplicate").tap();
  await expect(note).toHaveCount(2);
  await expect(action(page, "duplicate")).toBeHidden();
  await action(page, "delete").tap();
  await expect(note).toHaveCount(1);
  await context.close();
});

test("More keeps a label being edited, and Select several stays in reach while it is on", async ({ browser }) => {
  const context = await browser.newContext(phone(browser, 375, 667));
  const page = await context.newPage();
  await openBoard(page, relay);
  await addNote(page, 220, 400, "one");
  await action(page, "edit").tap();
  const edited = page.locator('.item.sticky [contenteditable]:not([contenteditable="false"])');
  await expect(edited).toBeFocused();
  await more(page).tap();
  await expect(page.locator('[data-format="bold"]')).toBeVisible();
  await expect(edited).toBeFocused();
  await page.keyboard.press("Escape");

  const several = action(page, "select-several");
  if (!(await several.isVisible())) await more(page).tap();
  await several.tap();
  await page.keyboard.press("ControlOrMeta+a");
  await more(page).tap();
  await more(page).tap();
  await expect(several).toBeVisible();
  await several.tap();
  await expect(several).toBeHidden();
  await context.close();
});

test("Split into notes is behind More on a phone, and everything there stays in reach", async ({ browser }) => {
  const context = await browser.newContext({ ...phone(browser, 360, 667), locale: "de-DE" });
  const page = await context.newPage();
  await openBoard(page, relay);
  await paste(page, "eins\nzwei\ndrei");
  await expect(action(page, "split-note")).toBeHidden();
  await more(page).tap();
  await allPressable(bar(page));
  await action(page, "split-note").tap();
  await expect(page.locator(".item.sticky")).toHaveText(["eins", "zwei", "drei"]);
  await context.close();
});

test("in a wide window, More opens a menu that a choice, Escape and a press elsewhere close", async ({ page }) => {
  await openBoard(page, relay);
  const note = await addNote(page, 640, 400, "one");
  const menu = page.locator(".bar-menu");
  await expect(action(page, "duplicate")).toBeVisible();
  await expect(page.locator(".font-size")).toBeVisible();
  await expect(menu).toBeHidden();

  await more(page).click();
  await expect(more(page)).toHaveAttribute("aria-expanded", "true");
  await allPressable(menu);
  await menu.locator('[data-turn="1"]').click();
  await expect(note).toHaveAttribute("transform", /rotate\(45 /);
  await expect(menu).toBeVisible();
  await action(page, "front").click();
  await expect(menu).toBeHidden();
  await expect(more(page)).toBeFocused();

  await more(page).click();
  await page.locator('[data-format="bold"]').click();
  await expect(menu).toBeHidden();
  await more(page).click();
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
});

for (const locale of ["en-US", "de-DE"]) {
  test(`the bar of a note, a shape and two notes is one row in a window 1000 px wide, in ${locale}`, async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 1000, height: 800 }, locale });
    const page = await context.newPage();
    await openBoard(page, relay);
    const oneRow = async (): Promise<void> => expect((await bar(page).boundingBox())!.height).toBeLessThan(50);
    await addNote(page, 400, 300, "one");
    await oneRow();
    await addNote(page, 700, 300, "two");
    await page.keyboard.press("ControlOrMeta+a");
    await oneRow();
    await page.keyboard.press("Escape");
    await page.keyboard.press("r");
    await page.mouse.click(500, 600);
    await page.keyboard.press("Escape");
    await expect(page.locator("#outline-toggle")).toBeVisible();
    await oneRow();
    await context.close();
  });
}

test("see-through stands with the colors of a shape, and stays on when the color changes", async ({ page }) => {
  await openBoard(page, relay);
  await addNote(page, 300, 300, "one");
  const seeThrough = page.getByRole("button", { name: "See-through" });
  await expect(seeThrough).toBeHidden();
  await page.keyboard.press("Escape");
  await page.keyboard.press("r");
  await page.mouse.click(700, 400);
  await page.keyboard.press("Escape");
  await expect(seeThrough).toHaveAttribute("aria-pressed", "false");
  await seeThrough.click();
  await expect(seeThrough).toHaveAttribute("aria-pressed", "true");
  const green = page.locator('.swatches[data-target="fill"] > [data-color="#a5d6a7"]');
  await green.click();
  await expect(green).toHaveAttribute("aria-pressed", "true");
  await expect(seeThrough).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => storedItems(page)).toContainEqual(expect.objectContaining({ kind: "shape", color: "#a5d6a7", fillOpacity: 0.5 }));
});

test("a locked note has Unlock in the short bar", async ({ browser }) => {
  const context = await browser.newContext(phone(browser, 360, 667));
  const page = await context.newPage();
  await openBoard(page, relay);
  await addNote(page, 180, 400, "one");
  await chooseInMore(page, "lock");
  if ((await more(page).getAttribute("aria-expanded")) === "true") await more(page).tap();
  await allPressable(bar(page));
  await action(page, "unlock").tap();
  await expect(action(page, "delete")).toBeVisible();
  await context.close();
});

for (const [width, height] of [[852, 393], [667, 375], [734, 331], [568, 264], [375, 553], [375, 667]] as const) {
  test(`every tool is in reach on a ${width} × ${height} touchscreen`, async ({ browser }) => {
    const context = await browser.newContext({ ...phone(browser, width, height), locale: "de-DE" });
    const page = await context.newPage();
    await openBoard(page, relay);
    await allPressable(page.locator(".toolbar"));
    await context.close();
  });
}

test("the bar and its panels fit on a phone held sideways, also in German", async ({ browser }) => {
  const context = await browser.newContext({ ...phone(browser, 667, 375), locale: "de-DE" });
  const page = await context.newPage();
  await openBoard(page, relay);
  await page.keyboard.press("r");
  await page.mouse.click(400, 300);
  await page.keyboard.press("Escape");
  await allPressable(bar(page));
  await more(page).tap();
  await allPressable(bar(page));
  for (const [toggle, panel] of [["#outline-toggle", ".outline-panel"], ["#font-toggle", ".font-panel"], ["#rotate-toggle", ".rotate-panel"], [".shape-kind-button", ".shape-kind .shape-picker"]]) {
    await page.keyboard.press("Escape");
    await expect(bar(page)).toBeHidden();
    await page.mouse.click(400, 300);
    await more(page).tap();
    await page.locator(toggle).tap();
    await allPressable(page.locator(panel));
    expect(await coveredCorners(page.locator(panel)), `${panel} lies above the zoom bar`).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.locator(panel)).toBeHidden();
  }
  await context.close();
});

for (const [width, height] of [[360, 640], [375, 812], [768, 1024]] as const) {
  test(`the panels of several items and the help button fit on a ${width} × ${height} touchscreen`, async ({ browser }) => {
    const context = await browser.newContext({ ...phone(browser, width, height), locale: "de-DE" });
    const page = await context.newPage();
    await openBoard(page, relay);
    for (const y of [380, 440, 500]) {
      await page.keyboard.press("r");
      await page.mouse.click(230, y);
      await page.keyboard.press("Escape");
    }
    for (const [toggle, panel] of [["#arrange-toggle", ".arrange-panel"], ["#outline-toggle", ".outline-panel"], ["#font-toggle", ".font-panel"]]) {
      await page.keyboard.press("Escape");
      await expect(bar(page)).toBeHidden();
      await page.keyboard.press("ControlOrMeta+a");
      await expect(page.locator(".selection-box")).toHaveCount(3);
      if (await more(page).isVisible()) await more(page).tap();
      await page.locator(toggle).tap();
      await allPressable(page.locator(panel));
      await page.keyboard.press("Escape");
      await expect(page.locator(panel)).toBeHidden();
    }
    const help = (await page.locator("#help-button").boundingBox())!;
    expect(help.width).toBe(help.height);
    await context.close();
  });
}

for (const [width, height] of [[360, 640], [393, 700], [667, 375], [768, 600]] as const) {
  test(`the templates of a new board can be read and scrolled on a ${width} × ${height} touchscreen`, async ({ browser }) => {
    const context = await browser.newContext({ ...phone(browser, width, height), locale: "de-DE" });
    const page = await context.newPage();
    await openBoard(page, relay);
    await page.locator("#boards-button").tap();
    await page.locator('#boards-menu [data-action="new-board"]').tap();
    const templates = page.locator("#template-list button");
    await expect(templates.first()).toBeVisible();
    const spilling = await templates.evaluateAll((buttons) =>
      buttons.flatMap((button) => {
        const { bottom } = button.getBoundingClientRect();
        return [...button.children].some((part) => part.getBoundingClientRect().bottom > bottom) ? [button.textContent] : [];
      }),
    );
    expect(spilling, "templates whose text leaves their button").toEqual([]);
    if (height > 500) await expect(page.locator('#new-dialog button[value="cancel"]')).toBeInViewport({ ratio: 1 });
    await templates.last().scrollIntoViewIfNeeded();
    await expect(templates.last()).toBeInViewport({ ratio: 0.95 });
    await context.close();
  });
}
