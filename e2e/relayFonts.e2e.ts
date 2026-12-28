import { expect, test, type Page } from "@playwright/test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { namedFont } from "../src/board/model";
import { blockFont } from "../test/blockFont";
import { startRelay, type Relay } from "../test/relay";
import { addNote, exported, openBoard, reloadOnceStored } from "./board";

const NAMES = ["Company Sans", 'Größe & "Co"; x\\y'];
let dir: string;
let relay: Relay;
test.beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "tafel fonts "));
  for (const name of NAMES) {
    await mkdir(join(dir, name));
    await writeFile(join(dir, name, "regular.ttf"), blockFont());
  }
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js"), env: { FONTS_DIR: dir } });
});
test.afterAll(async () => {
  await relay.stop();
  await rm(dir, { recursive: true, force: true });
});

async function openText(page: Page): Promise<void> {
  await openBoard(page, relay);
  await addNote(page, 640, 400, "iiii");
}

const textWidth = (page: Page): Promise<number> =>
  page.locator(".sticky .label").evaluate((label) => {
    const range = document.createRange();
    range.selectNodeContents(label);
    return range.getBoundingClientRect().width / parseFloat(getComputedStyle(label).fontSize);
  });

/** The longest row of dark pixels in a PNG. */
const longestDarkRow = (page: Page, png: string): Promise<number> =>
  page.evaluate(async (src) => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height });
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const { data } = context.getImageData(0, 0, image.width, image.height);
    let longest = 0;
    let run = 0;
    for (let at = 0; at < data.length; at += 4) {
      run = at % (image.width * 4) !== 0 && data[at] + data[at + 1] + data[at + 2] < 200 ? run + 1 : 0;
      longest = Math.max(longest, run);
    }
    return longest;
  }, png);

for (const name of NAMES) {
  test(`shows text in the relay's font ${name}, also after a reload and in a PNG, and only names it in an SVG`, async ({ page }) => {
    const problems: string[] = [];
    page.on("console", (message) => {
      const harmless = message.text().includes("window.crossOriginIsolated is false");
      if ((message.type() === "error" || message.type() === "warning") && !harmless) problems.push(message.text());
    });
    await openText(page);
    expect(await textWidth(page)).toBeLessThan(2);
    const before = await longestDarkRow(page, `data:image/png;base64,${(await exported(page, "png")).toString("base64")}`);
    await page.mouse.click(640, 400);
    await page.locator("#font-toggle").click();
    await page.locator(".font-panel button", { hasText: name }).click();
    await expect.poll(() => textWidth(page)).toBeCloseTo(4, 0);
    await reloadOnceStored(page, "sticky", { typeface: namedFont(name) });
    await expect.poll(() => textWidth(page)).toBeCloseTo(4, 0);
    const after = await longestDarkRow(page, `data:image/png;base64,${(await exported(page, "png")).toString("base64")}`);
    expect(before).toBeLessThan(20);
    expect(after).toBeGreaterThan(100);
    const svg = (await exported(page, "svg")).toString();
    expect(svg).not.toContain("@font-face");
    expect(svg).toContain('class="label named"');
    expect(problems).toEqual([]);
  });
}

/** The longer name is left out of the width check: in the block font it reaches the menu's widest size and may be shortened. */
test("loads no font before one is used or the menu is opened", async ({ page }) => {
  const loaded: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/fonts/")) loaded.push(request.url());
  });
  await openText(page);
  expect(loaded).toEqual([]);
  await page.locator("#font-toggle").click();
  await expect.poll(() => loaded.length).toBeGreaterThan(0);
  await page.evaluate(() => document.fonts.ready);
  const cut = await page
    .locator(".font-panel button")
    .evaluateAll((buttons) => buttons.filter((button) => button.scrollWidth > button.clientWidth).map((button) => button.textContent));
  expect(cut.filter((name) => name !== NAMES[1])).toEqual([]);
});

test("shows Handwriting in the font Tafel brings along, also in a PNG, without listing it twice", async ({ page }) => {
  await openText(page);
  await page.locator("#font-toggle").click();
  await expect(page.locator(".font-panel button")).toHaveCount(4 + NAMES.length);
  await page.locator('[data-font="hand"]').click();
  const faces = (): Promise<string[]> => page.evaluate(() => [...document.fonts].filter((face) => face.status === "loaded").map((face) => `${face.family.replaceAll('"', "")} ${face.weight}`));
  await expect.poll(faces).toContain("Tafel Handwriting 400");
  await page.locator('[data-format="bold"]').click();
  await expect.poll(faces).toContain("Tafel Handwriting 700");
  const fetched: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/fonts/")) fetched.push(request.url());
  });
  await exported(page, "png");
  expect(fetched).toHaveLength(2);
});
