import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";
import { addNote, chooseInMore, guide, joinBoard, live, moderate, openBoard, phone, reload, shareBoard, start, startEntries } from "./board";

const PASSWORD = "a workshop password";
let relay: Relay;

base.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js") });
});
base.afterAll(async () => {
  await relay.stop();
});

/** Two people with a browser each, wide enough for every control of a moderator. */
const test = base.extend<{ fay: Page; pat: Page }>({
  fay: async ({ browser }, use) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await use(await context.newPage());
    await context.close();
  },
  pat: async ({ browser }, use) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await use(await context.newPage());
    await context.close();
  },
});

const share = (page: Page): Promise<string> => shareBoard(page, relay, PASSWORD);
const join = (page: Page, link: string): Promise<void> => joinBoard(page, link, PASSWORD);

/** Shares a blank board as Fay, who moderates it. */
async function shareBlank(fay: Page): Promise<string> {
  await openBoard(fay, relay);
  const link = await share(fay);
  await moderate(fay);
  return link;
}

const timerButton = (page: Page, name: "pause" | "resume" | "add" | "stop"): Locator => page.locator(`[data-timer="${name}"]`);
const display = (page: Page): Locator => page.locator("#timer-display");

async function startTimer(page: Page, minutes: number): Promise<void> {
  const dialog = await guide(page, "timer");
  await dialog.locator('[name="minutes"]').fill(String(minutes));
  await start(dialog);
  await expect(page.locator("#timer")).toBeVisible();
}

async function chooseInGuide(page: Page, id: string): Promise<void> {
  await page.locator("#guide-button").click();
  await page.locator(`#${id}`).click();
}

/** Counts the beeps of a page, whose browser would make them but tell nobody. */
const countBeeps = (page: Page): Promise<unknown> =>
  page.addInitScript(() => {
    document.addEventListener("DOMContentLoaded", () => (document.documentElement.dataset.beeps = "0"));
    const node = { connect: (next: unknown) => next, frequency: {}, gain: { setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} } };
    const start = (): void => void (document.documentElement.dataset.beeps = String(Number(document.documentElement.dataset.beeps) + 1));
    const context = { state: "running", currentTime: 0, createOscillator: () => ({ ...node, start, stop: () => {} }), createGain: () => node };
    Object.defineProperty(window, "AudioContext", { value: function AudioContext() { return context; } });
  });
const beeps = (page: Page): Promise<string | undefined> => page.evaluate(() => document.documentElement.dataset.beeps);

/** Moves the time on for all `pages` in step: after half a minute without a sign of someone, a page takes them for gone. */
async function pass(pages: Page[], ms: number): Promise<void> {
  for (let left = ms; left > 0; left -= 5000) {
    await Promise.all(pages.map((page) => page.clock.runFor(Math.min(left, 5000))));
    await pages[0].waitForTimeout(50);
  }
}

/** Moves the time on until the timer has just run out for all `pages`: how it looks then lasts only a few seconds. `others` keep in step. */
async function runOut(pages: Page[], others: Page[] = []): Promise<void> {
  const ended = async (): Promise<boolean> => {
    await pass([...pages, ...others], 500);
    const marks = await Promise.all(pages.map((page) => page.locator("#timer").getAttribute("data-ended")));
    return marks.every((mark) => mark !== null);
  };
  await expect.poll(ended, { intervals: [10], timeout: 15_000 }).toBe(true);
}

test("a timer that runs out by itself shows it, and frees what waited for it", async ({ fay }) => {
  await fay.clock.install();
  await share(fay);
  await moderate(fay);
  await startTimer(fay, 2);
  const timer = fay.locator("#timer");
  await expect(timer).not.toHaveAttribute("data-warning");
  expect((await startEntries(fay))[0]).toBe("Start timer…: A timer is running");
  await fay.clock.runFor(65_000);
  await expect(display(fay)).toHaveText(/^0:[45]\d$/);
  await expect(timer).toHaveAttribute("data-warning");
  await expect(timer).not.toHaveAttribute("data-ended");

  const dialog = await guide(fay, "writing");
  await expect(dialog.locator("#writing-picks")).toBeHidden();
  await fay.clock.runFor(45_000);
  await runOut([fay]);
  await expect(display(fay)).toHaveText("0:00");
  await expect(timer).toHaveAttribute("data-ended");
  await expect(timer).not.toHaveAttribute("data-warning");
  await expect(timerButton(fay, "pause")).toBeHidden();
  await expect(dialog.locator("#writing-picks")).toBeVisible();
  await dialog.locator('button[value="cancel"]').click();
  expect(await startEntries(fay)).toEqual(["Start timer…", "Start private writing…", "Start voting…"]);
});

test("a timer pauses, goes on and gets another minute", async ({ fay }) => {
  await fay.clock.install();
  await share(fay);
  await moderate(fay);
  await startTimer(fay, 5);
  await expect(timerButton(fay, "resume")).toBeHidden();
  await timerButton(fay, "pause").click();
  await expect(timerButton(fay, "pause")).toBeHidden();
  const paused = await display(fay).innerText();
  await fay.clock.runFor(20_000);
  await expect(display(fay)).toHaveText(paused);

  await timerButton(fay, "resume").click();
  await expect(timerButton(fay, "resume")).toBeHidden();
  await fay.clock.runFor(20_000);
  await expect(display(fay)).toHaveText(/^4:[34]\d$/);
  await timerButton(fay, "add").click();
  await expect(display(fay)).toHaveText(/^5:[34]\d$/);
});

test("another moderator can pause the timer, a participant sees no buttons", async ({ fay, pat }) => {
  await join(pat, await share(fay));
  await moderate(fay);
  await startTimer(fay, 5);
  await expect(display(pat)).toBeVisible();
  await expect(pat.locator("#timer-controls")).toBeHidden();
  await moderate(pat);
  await timerButton(pat, "pause").click();
  await expect(timerButton(fay, "resume")).toBeVisible();
  await expect(timerButton(fay, "pause")).toBeHidden();
  await expect(display(fay)).toHaveText(await display(pat).innerText());
});

/** Fay and Pat on a shared board with a timer of a minute; their clocks can be moved, and their beeps are counted. */
async function shareTimer(fay: Page, pat: Page): Promise<void> {
  for (const page of [fay, pat]) {
    await page.clock.install();
    await countBeeps(page);
  }
  await join(pat, await share(fay));
  await moderate(fay);
  await startTimer(fay, 1);
  await expect(display(pat)).toBeVisible();
}

test("the timer beeps once at its end where the sound is on, which a reload keeps", async ({ fay, pat }) => {
  await shareTimer(fay, pat);
  await fay.locator("#timer-sound").check();
  await reload(fay);
  await expect(live(fay)).toBeVisible();
  await expect(fay.locator("#timer")).toBeVisible();
  await expect(fay.locator("#timer-sound")).toBeChecked();
  await fay.mouse.click(640, 700);
  await pat.locator("#timer-sound").check();
  await pat.locator("#timer-sound").uncheck();

  await pass([fay, pat], 50_000);
  await runOut([fay, pat]);
  await pass([fay, pat], 1000);
  expect(await beeps(fay)).toBe("1");
  expect(await beeps(pat)).toBe("0");
});

test("the timer does not beep for someone who comes back to the board after its end", async ({ fay, pat }) => {
  await shareTimer(fay, pat);
  await pat.locator("#timer-sound").check();
  await pat.locator("#boards-button").click();
  await pat.locator('#boards-menu [data-action="new-board"]').click();
  await pat.locator('#new-dialog button[value="blank"]').click();
  await expect(pat.locator("#timer")).toBeHidden();
  await pat.keyboard.press("Escape");
  await pass([fay, pat], 50_000);
  await runOut([fay], [pat]);
  await pass([fay, pat], 2500);
  await pat.locator("#boards-button").click();
  await pat.locator("#board-list button", { has: pat.locator('[aria-label="Shared"]') }).click();
  await expect(pat.locator("#timer")).toHaveAttribute("data-ended");
  await pat.clock.runFor(500);
  expect(await beeps(pat)).toBe("0");
});

test("Lock layout keeps participants from unlocking, and says so beside the moderators", async ({ fay, pat }) => {
  await join(pat, await shareBlank(fay));
  await addNote(fay, 640, 400, "Stays here");
  await chooseInMore(fay, "lock");
  const note = pat.locator(".item.sticky");
  await note.click();
  const unlock = pat.locator('.contextbar [data-action="unlock"]:visible');
  await expect(unlock).toHaveCount(1);

  await chooseInGuide(fay, "layout-lock-item");
  await expect(fay.locator("#layout-lock-item")).toHaveAttribute("aria-checked", "true");
  await expect(fay.locator("#moderators")).toHaveText(/^Moderation: you · Layout locked/);
  await expect(pat.locator("#moderators")).toHaveText(/^Moderation: Fay · Layout locked/);
  await expect(unlock).toHaveCount(0);

  await chooseInGuide(fay, "layout-lock-item");
  await expect(fay.locator("#layout-lock-item")).toHaveAttribute("aria-checked", "false");
  await expect(unlock).toHaveCount(1);
});

test("Spread out notes takes notes apart, and says when there are none", async ({ fay }) => {
  await shareBlank(fay);
  await chooseInGuide(fay, "spread-item");
  await expect(fay.locator("#toast")).toHaveText("There are no notes to spread out here");
  const first = await addNote(fay, 600, 400, "First");
  await fay.keyboard.press("Escape");
  const second = await addNote(fay, 640, 430, "Second");
  const apart = async (): Promise<boolean> => {
    const [a, b] = [(await first.boundingBox())!, (await second.boundingBox())!];
    return a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
  };
  expect(await apart()).toBe(false);
  await chooseInGuide(fay, "spread-item");
  await expect.poll(apart).toBe(true);
});

test("everyone sees who moderates, on a phone in short", async ({ browser, fay }) => {
  const context = await browser.newContext(phone(browser, 375, 812));
  const pat = await context.newPage();
  await join(pat, await share(fay));
  for (const page of [fay, pat]) await expect(page.locator("#moderators")).toBeHidden();
  await moderate(fay);
  await expect(fay.locator(".moderators-full")).toHaveText("Moderation: you");
  await expect(pat.locator(".moderators-short")).toHaveText("M");
  await expect(pat.locator(".moderators-short")).toBeVisible();
  await expect(pat.locator("#moderators")).toHaveAttribute("title", "Moderation: Fay");
  await pat.locator("#session-button").tap();
  await pat.locator("#moderation-menu-item").tap();
  await expect(pat.locator(".moderators-short")).toHaveText("M2");
  await expect(fay.locator(".moderators-full")).toHaveText("Moderation: you, Pat");
  await expect(pat.locator("#moderation-menu-item")).toHaveText("Stop moderating");
  await context.close();
});

/** Where the page shows `item`. */
const place = async (item: Locator): Promise<{ x: number; y: number }> => {
  const { x, y } = (await item.boundingBox())!;
  return { x: Math.round(x), y: Math.round(y) };
};

test("a gather is followed once, not again after a reload", async ({ fay, pat }) => {
  await join(pat, await shareBlank(fay));
  await addNote(fay, 640, 400, "Look here");
  const note = pat.locator(".item.sticky");
  await expect(note).toBeAttached();
  await chooseInGuide(fay, "gather-item");
  await expect(pat.locator("#toast")).toHaveText("Fay centered everyone here");

  const before = await place(note);
  await pat.mouse.move(300, 600);
  await pat.mouse.wheel(0, 150);
  await expect.poll(() => place(note)).not.toEqual(before);
  const moved = await place(note);
  await pat.waitForTimeout(1000);
  await reload(pat);
  await expect(live(pat)).toBeVisible();
  await expect(pat.locator("#moderators")).toBeVisible();
  await pat.waitForTimeout(1000);
  expect(await pat.locator("#toast").isVisible(), "a message after the reload").toBe(false);
  expect(await place(note)).toEqual(moved);
});

test("a gather waits while someone types", async ({ fay, pat }) => {
  await join(pat, await shareBlank(fay));
  await pat.keyboard.press("n");
  await pat.mouse.click(640, 400);
  await pat.keyboard.type("Still typing");
  await expect(fay.locator(".item.sticky")).toBeAttached();
  await chooseInGuide(fay, "gather-item");
  await pat.waitForTimeout(1500);
  expect(await pat.locator("#toast").isVisible(), "a message while typing").toBe(false);
  await pat.keyboard.press("Escape");
  await expect(pat.locator("#toast")).toHaveText("Fay centered everyone here");
});

test("private writing on a frame brings participants there once", async ({ fay, pat }) => {
  await join(pat, await share(fay));
  await moderate(fay);
  const dialog = await guide(fay, "writing");
  const choice = dialog.locator('[name="frame"]');
  const id = (await choice.locator("option").last().getAttribute("value"))!;
  const frame = pat.locator(`.item.frame[data-id="${id}"]`);
  await expect(frame).not.toBeInViewport();
  await choice.selectOption(id);
  await start(dialog);
  await expect(frame).toBeInViewport({ ratio: 0.9 });

  const before = await place(frame);
  await pat.mouse.move(300, 600);
  await pat.mouse.wheel(0, 200);
  await expect.poll(() => place(frame)).not.toEqual(before);
  const moved = await place(frame);
  await pat.waitForTimeout(1000);
  await reload(pat);
  await expect(pat.locator("#writing")).toBeVisible();
  await pat.waitForTimeout(500);
  expect(await place(frame)).toEqual(moved);
});

test("Show all is there while a frame is hidden, only for a moderator, and shows every frame again", async ({ fay, pat }) => {
  await join(pat, await share(fay));
  for (const page of [fay, pat]) await page.locator("#frames-toggle").click();
  const showAll = fay.locator("#frames-show-all");
  const hidden = pat.locator("#frames-list .frame-hidden");
  await moderate(fay);
  await expect(fay.locator("#frames-list [data-hide]").nth(1)).toBeVisible();
  await expect(showAll).toBeHidden();
  for (const n of [0, 1]) await fay.locator("#frames-list [data-hide]").nth(n).click();
  await expect(hidden).toHaveCount(2);
  await expect(showAll).toBeVisible();
  await expect(pat.locator("#frames-show-all")).toBeHidden();

  await showAll.click();
  await expect(hidden).toHaveCount(0);
  await expect(showAll).toBeHidden();
});

test("without frames, the Frames panel says how to add one and brings nobody anywhere", async ({ fay }) => {
  await shareBlank(fay);
  await fay.locator("#frames-toggle").click();
  const hint = fay.locator(".frames-empty");
  const bring = fay.locator("#frames-bring");
  await expect(hint).toHaveText("No frames yet. Pick the frame tool (F) and drag on the board to add one.");
  await expect(hint).toBeVisible();
  await expect(bring).toBeHidden();

  await fay.mouse.move(700, 300);
  await fay.keyboard.press("f");
  await fay.mouse.down();
  await fay.mouse.move(1000, 600, { steps: 5 });
  await fay.mouse.up();
  await expect(bring).toBeVisible();
  await expect(hint).toBeHidden();
});

test("away from any frame, the Frames panel centers everyone on what the moderator sees", async ({ fay, pat }) => {
  await join(pat, await share(fay));
  await moderate(fay);
  await fay.locator("#frames-toggle").click();
  const bring = fay.locator("#frames-bring button");
  const current = fay.locator("#frames-list [aria-current]");
  await fay.locator("#frames-list button[data-id]").first().click();
  await expect(current).toHaveCount(1);
  await expect(bring).toHaveAttribute("title", `Bring everyone to “${await current.locator(".frame-title").innerText()}”`);

  await fay.mouse.move(800, 400);
  await fay.mouse.wheel(0, -6000);
  await expect(current).toHaveCount(0);
  await expect(bring).toHaveAttribute("title", "Bring everyone to what you see now");
  await addNote(fay, 800, 400, "Over here");
  const note = pat.locator(".item.sticky").filter({ hasText: "Over here" });
  await expect(note).toBeAttached();
  await expect(note).not.toBeInViewport();
  await bring.click();
  await expect(fay.locator("#toast")).toHaveText("You centered everyone here");
  await expect(pat.locator("#toast")).toHaveText("Fay centered everyone here");
  await expect(note).toBeInViewport();
});
