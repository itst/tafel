import { expect, test, type Locator, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";
import { addressOf, phone, reload, visit } from "./board";

const ADMIN_TOKEN = "an-admin-token-for-the-browser-test";
const PASSWORD = "a workshop password";
const PHONE = { width: 375, height: 812 };

let relay: Relay;

test.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js"), env: { ADMIN_TOKEN } });
});

test.afterAll(async () => {
  await relay.stop();
});

const live = (page: Page): Locator => page.locator('#sync-status[data-status="online"]');

const MODERATOR_CONTROLS = ["#timer-start", "#guide-button", "#moderation-button", "#help-button"];

/** Every control a moderator needs in the bar is fully on screen. */
async function moderatorBarFits(page: Page): Promise<void> {
  for (const control of MODERATOR_CONTROLS) await expect(page.locator(control)).toBeInViewport({ ratio: 1 });
}

/** Stores the language choice and reloads, since texts are read once at startup. */
async function reloadIn(page: Page, code: string): Promise<void> {
  await page.evaluate((chosen) => localStorage.setItem("tafel:language", chosen), code);
  await reload(page);
}

async function moderate(page: Page): Promise<void> {
  const button = page.locator("#moderation-button");
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
}

/** Adds a sticky note with `text` at a point of the canvas, with the note tool, as a mouse or a finger would. */
async function addNote(page: Page, at: { x: number; y: number }, text: string): Promise<void> {
  await page.locator('[data-tool="sticky"]').click();
  await page.mouse.click(at.x, at.y);
  await page.keyboard.type(text);
  await page.keyboard.press("Escape");
}

/** The middle of a vote button that no bar covers, so a finger can reach it. */
async function visibleVoteButton(page: Page): Promise<{ x: number; y: number }> {
  const spot = await page.evaluate(() => {
    for (const button of document.querySelectorAll(".vote-add")) {
      const { left, top, width, height } = button.getBoundingClientRect();
      const x = left + width / 2;
      const y = top + height / 2;
      if (button.contains(document.elementFromPoint(x, y))) return { x, y };
    }
    return undefined;
  });
  expect(spot, "a vote button within reach").toBeDefined();
  return spot!;
}

/** A board the facilitator shared, and a participant on it with a phone. */
type Session = { host: Page; guest: Page; link: string };

/** Shares a new browser's board as Fay and leaves the link's dialog. */
async function share(host: Page): Promise<string> {
  await visit(host, addressOf(relay));
  await host.locator("#share-button").click();
  const setup = host.locator('#share-dialog [data-step="setup"]');
  await setup.locator('[name="name"]').fill("Fay");
  await setup.locator('[name="password"]').fill(PASSWORD);
  await setup.locator('button[value="share"]').click();
  await expect(live(host)).toBeVisible();
  const link = await host.locator('#share-dialog [name="link"]').inputValue();
  await host.locator('#share-dialog button[value="done"]').click();
  return link;
}

async function join(guest: Page, link: string): Promise<void> {
  await visit(guest, link);
  const dialog = guest.locator("#join-dialog");
  await dialog.locator('[name="name"]').fill("Pat");
  await dialog.locator('[name="password"]').fill(PASSWORD);
  await dialog.locator('button[value="join"]').click();
  await expect(live(guest)).toBeAttached();
  await expect(dialog).toBeHidden();
}

/** Two people's browsers, closed after the test; `session` has them on a shared board already. */
const people = test.extend<{ pages: { host: Page; guest: Page }; session: Session }>({
  pages: async ({ browser }, use) => {
    const hostContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const guestContext = await browser.newContext(phone(browser, PHONE.width, PHONE.height));
    await use({ host: await hostContext.newPage(), guest: await guestContext.newPage() });
    await hostContext.close();
    await guestContext.close();
  },
  session: async ({ pages: { host, guest } }, use) => {
    const link = await share(host);
    await join(guest, link);
    await use({ host, guest, link });
  },
});

people("sharing refuses a short password, and joining on a phone a wrong one", async ({ pages: { host, guest } }) => {
  await visit(host, addressOf(relay));
  await host.locator("#share-button").click();
  const setup = host.locator('#share-dialog [data-step="setup"]');
  await setup.locator('[name="name"]').fill("Fay");
  await setup.locator('[name="password"]').fill("too short");
  await setup.locator('button[value="share"]').click();
  await expect(host.locator('#share-dialog [data-step="link"]')).toBeHidden();
  await setup.locator('[name="password"]').fill(PASSWORD);
  await setup.locator('button[value="share"]').click();
  await expect(host.locator("#share-arrival")).toContainText("arrive at the frame");
  await expect(live(host)).toBeVisible();
  const link = await host.locator('#share-dialog [name="link"]').inputValue();
  expect(link).toContain("#board=");
  await host.locator('#share-dialog button[value="done"]').click();

  await visit(guest, link);
  const dialog = guest.locator("#join-dialog");
  await dialog.locator('[name="name"]').fill("Pat");
  await dialog.locator('[name="password"]').fill("not the password");
  await dialog.locator('button[value="join"]').click();
  await expect(dialog.locator(".error")).toHaveText("Wrong password.");
  await dialog.locator('[name="password"]').fill(PASSWORD);
  await dialog.locator('button[value="join"]').click();
  await expect(live(guest)).toBeAttached();
  await expect(dialog).toBeHidden();
  const zoom = parseInt(await guest.locator("#zoom-label").innerText(), 10);
  expect(zoom).toBeGreaterThanOrEqual(50);
  await expect(guest.locator('#board-list [role="menuitemradio"]')).toHaveCount(1);
  await expect(guest.locator("#session-button")).toBeInViewport({ ratio: 1 });
  await guest.locator("#session-button").tap();
  await expect(guest.locator("#moderation-menu-item")).toBeVisible();
  await guest.keyboard.press("Escape");
});

people("a note reaches the other page, and private writing stays private until it ends", async ({ session: { host, guest } }) => {
  await addNote(host, { x: 640, y: 400 }, "An idea from Fay");
  await expect(guest.getByText("An idea from Fay")).toBeAttached();

  await moderate(host);
  await host.locator("#timer-start").click();
  const timer = host.locator("#timer-dialog");
  await timer.locator('[name="private"]').check();
  await expect(timer.locator('[name="frame"]')).toBeVisible();
  await timer.locator('[name="frame"]').selectOption("");
  await timer.locator('button[value="start"]').click();

  await expect(guest.locator("#writing")).toContainText("stay private");
  await expect(guest.locator("#writing")).toBeInViewport({ ratio: 1 });
  for (const control of ["#share-button", "#boards-button", "#help-button"]) await expect(guest.locator(control)).toBeInViewport({ ratio: 1 });

  await addNote(guest, { x: 200, y: 400 }, "A secret from Pat");
  await expect(guest.getByText("A secret from Pat")).toBeAttached();
  await host.waitForTimeout(1500);
  await expect(host.getByText("A secret from Pat")).toHaveCount(0);

  await host.locator("#writing-end").click();
  await expect(host.getByText("A secret from Pat")).toBeAttached();
  await expect(guest.locator("#writing")).toBeHidden();
});

people("a moderator's click in the Frames panel brings everyone to that frame, anyone else's click only themselves", async ({ session: { host, guest } }) => {
  await host.locator("#frames-toggle").click();
  const entries = host.locator("#frames-list button[data-id]");
  const id = await entries.last().getAttribute("data-id");
  const onGuest = guest.locator(`.item.frame[data-id="${id}"]`);
  await expect(onGuest).not.toBeInViewport();

  await entries.last().click();
  await host.waitForTimeout(1000);
  await expect(onGuest).not.toBeInViewport();
  await expect(guest.locator("#toast")).toBeHidden();

  await moderate(host);
  await entries.last().click();
  await expect(guest.locator("#toast")).toHaveText("Fay brought everyone here");
  await expect(onGuest).toBeInViewport();
  await guest.locator("#frames-toggle").click();
  for (const page of [host, guest]) await expect(page.locator("#frames-list [aria-current]")).toHaveAttribute("data-id", id!);
  const zoom = parseInt(await guest.locator("#zoom-label").innerText(), 10);
  expect(zoom).toBeGreaterThanOrEqual(50);
  expect(zoom).toBeLessThanOrEqual(100);
});

people("only moderators put the frames of a shared board in order, and everyone sees it", async ({ session: { host, guest } }) => {
  const titles = (page: Page): Locator => page.locator("#frames-list .frame-title");
  for (const page of [host, guest]) await page.locator("#frames-toggle").click();
  const before = await titles(host).allInnerTexts();
  for (const page of [host, guest]) {
    await expect(page.locator(".frame-handle")).toHaveCount(0);
    await page.locator("#frames-list button[data-id]").first().focus();
    await page.keyboard.press("Alt+ArrowDown");
  }
  await host.waitForTimeout(500);
  for (const page of [host, guest]) await expect(titles(page)).toHaveText(before);

  await moderate(host);
  await host.locator("#frames-list button[data-id]").first().focus();
  await host.keyboard.press("Alt+ArrowDown");
  const sorted = [before[1], before[0], ...before.slice(2)];
  for (const page of [host, guest]) await expect(titles(page)).toHaveText(sorted);
  await expect(guest.locator(".frame-handle")).toHaveCount(0);
});

people("someone else's changes do not disturb a drag in the Frames panel", async ({ session: { host, guest } }) => {
  await moderate(host);
  await host.locator("#frames-toggle").click();
  const titles = host.locator("#frames-list .frame-title");
  const [first, second, third, ...rest] = await titles.allInnerTexts();
  const rows = host.locator("#frames-list li");
  await rows.last().hover();
  const handle = (await rows.last().locator(".frame-handle").boundingBox())!;
  const target = (await rows.nth(1).boundingBox())!;
  await host.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await host.mouse.down();
  await host.mouse.move(handle.x + handle.width / 2, target.y + 3, { steps: 6 });

  const id = await rows.nth(2).locator("button[data-id]").getAttribute("data-id");
  await guest.locator("#frames-toggle").click();
  await guest.locator(`#frames-list button[data-id="${id}"]`).click();
  await guest.locator("#frames-toggle").click();
  const title = (await guest.locator(`.item.frame[data-id="${id}"] .label`).first().boundingBox())!;
  await guest.touchscreen.tap(title.x + 20, title.y + title.height / 2);
  await guest.keyboard.press("Delete");
  await expect(host.locator(`.item.frame[data-id="${id}"]`)).toHaveCount(0);
  await expect(titles).toHaveCount(rest.length + 3);

  await host.mouse.up();
  await expect(titles).toHaveText([first, rest.at(-1)!, second, ...rest.slice(0, -1)]);
  await expect(titles.filter({ hasText: third })).toHaveCount(0);
});

people("a participant votes and sees the result", async ({ session: { host, guest } }) => {
  await addNote(guest, { x: 200, y: 400 }, "An idea from Pat");
  await expect(host.getByText("An idea from Pat")).toBeAttached();
  await moderate(host);
  await host.locator("#voting-start").click();
  const dialog = host.locator("#vote-dialog");
  await dialog.locator('[name="scope"]').selectOption("");
  await dialog.locator('[name="votes"]').fill("1");
  await dialog.locator('button[value="start"]').click();
  await expect(guest.locator(".vote-add").first()).toBeAttached();
  const add = await visibleVoteButton(guest);
  await guest.touchscreen.tap(add.x, add.y);
  await expect(guest.locator(".vote-remove")).toHaveCount(1);
  await expect(host.locator("#voting-progress")).toContainText("1 of 2 done");
  await host.locator("#voting-end").click();
  await expect(host.locator("#voting-results li").first()).toBeVisible();
  await expect(guest.locator(".vote-badge").first()).toBeAttached();
});

people("a moderator's bar fits on a narrow tablet, also in German", async ({ session: { host, guest } }) => {
  await moderate(host);
  const useLanguage = async (page: Page, code: string): Promise<void> => {
    await reloadIn(page, code);
    await expect(live(page)).toBeAttached();
  };

  await host.setViewportSize({ width: 641, height: 800 });
  await moderatorBarFits(host);

  await host.locator("#boards-button").click();
  await host.locator('#boards-menu [data-action="rename-board"]').click();
  const renameField = host.locator("#board-title input");
  await expect(renameField).toBeFocused();
  await expect(renameField).toBeInViewport({ ratio: 1 });
  expect((await renameField.boundingBox())?.width).toBeGreaterThanOrEqual(160);
  await host.keyboard.press("Escape");
  await expect(renameField).toHaveCount(0);

  await guest.setViewportSize({ width: 641, height: 800 });
  await guest.locator("#moderation-button").tap();
  await moderatorBarFits(guest);
  await guest.locator("#moderation-button").tap();
  await useLanguage(guest, "de");
  await moderate(guest);
  await expect(guest.locator("#guide-button")).toHaveText("Anleiten ▾");
  await moderatorBarFits(guest);
  await guest.locator("#moderation-button").tap();
  await useLanguage(guest, "en");
  await guest.setViewportSize({ width: 360, height: 640 });
  for (const control of ["#boards-button", "#share-button", "#help-button"]) await expect(guest.locator(control)).toBeInViewport({ ratio: 1 });
  await guest.setViewportSize(PHONE);

  await useLanguage(host, "de");
  await moderate(host);
  await expect(host.locator("#guide-button")).toHaveText("Anleiten ▾");
  await moderatorBarFits(host);
  await useLanguage(host, "en");
  await host.setViewportSize({ width: 1280, height: 800 });
});

people("the side panels leave the bar of a selected note usable", async ({ session: { host } }) => {
  await addNote(host, { x: 400, y: 500 }, "A note to format");
  await moderate(host);
  const bar = host.locator(".contextbar");
  const voting = host.locator("#voting-panel");
  const frames = host.locator("#frames-panel");
  await expect(bar).toBeVisible();
  await expect(voting).toBeVisible();

  const apart = async (panel: Locator): Promise<void> => {
    const [left, right] = [(await bar.boundingBox())!, (await panel.boundingBox())!];
    expect(left.x).toBeGreaterThanOrEqual(0);
    expect(left.x + left.width).toBeLessThanOrEqual(right.x);
  };
  const nothingCoversTheBar = async (): Promise<void> => {
    for (const button of await bar.locator("button:visible").all()) await button.click({ trial: true });
  };

  for (const width of [1280, 1010, 820, 760]) {
    await host.setViewportSize({ width, height: 800 });
    await apart(voting);
    await nothingCoversTheBar();
  }
  await host.setViewportSize({ width: 641, height: 800 });
  await nothingCoversTheBar();

  await host.setViewportSize({ width: 1010, height: 800 });
  await host.locator("#frames-toggle").click();
  await expect(frames).toBeVisible();
  await apart(voting);
  await apart(frames);
  await nothingCoversTheBar();
  await host.setViewportSize({ width: 820, height: 800 });
  await apart(frames);
  await nothingCoversTheBar();
});

people("a participant learns that the moderator limited the tools", async ({ session: { host, guest } }) => {
  const hint = guest.locator("#tools-limited");
  await expect(hint).toBeHidden();
  await moderate(host);
  await host.locator("#guide-button").click();
  await host.locator('#guide-menu [data-toolset="notes"]').click();
  await expect(hint).toBeVisible();
  await expect(hint).toBeInViewport({ ratio: 1 });
  await expect(guest.locator("#toast")).toHaveText("The moderator has limited the tools for now");
  await expect(guest.locator('[data-tool="pen"]')).toBeHidden();
  await expect(host.locator("#tools-limited")).toBeHidden();
  await host.locator("#moderation-button").click();
  await expect(host.locator("#moderation-button")).toHaveAttribute("aria-pressed", "false");
  await expect(hint).toBeHidden();
  await expect(guest.locator('[data-tool="pen"]')).toBeVisible();
  await moderate(host);
  await expect(hint).toBeVisible();
  await host.locator("#guide-button").click();
  await host.locator('#guide-menu [data-toolset="all"]').click();
  await expect(hint).toBeHidden();
  await expect(guest.locator('[data-tool="pen"]')).toBeVisible();
});

people("both learn when the board is gone, and a moderator's bar still fits with the longest Share label, in German", async ({ session: { host, guest, link } }) => {
  const id = new URL(link).hash.replace("#board=", "");
  const removed = await fetch(`${addressOf(relay)}admin/boards/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${ADMIN_TOKEN}` } });
  expect(removed.status).toBe(204);
  for (const page of [host, guest]) {
    await expect(page.locator("#server-status")).toContainText("no longer on the server");
    await expect(page.locator("#share-button")).toHaveText("Share again");
  }
  await expect(guest.locator("#server-status")).toBeInViewport({ ratio: 1 });

  await host.setViewportSize({ width: 641, height: 800 });
  await reloadIn(host, "de");
  await expect(host.locator("#share-button")).toHaveText("Neu teilen");
  await moderate(host);
  await moderatorBarFits(host);
});

test("the Boards menu stays within a small phone with many boards", async ({ browser }) => {
  const context = await browser.newContext(phone(browser, 375, 667));
  const page = await context.newPage();
  await visit(page, addressOf(relay));
  for (let i = 0; i < 60; i++) {
    await page.locator("#boards-button").tap();
    await page.locator('#boards-menu [data-action="new-board"]').tap();
    await page.locator('#new-dialog button[value="blank"]').tap();
    await expect(page.locator("#board-title input")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("#board-title input")).toHaveCount(0);
  }
  await page.locator("#boards-button").tap();
  await expect(page.locator("#boards-menu")).toBeInViewport({ ratio: 1 });
  const boardList = page.locator("#board-list");
  await expect(boardList.locator('[role="menuitemradio"]')).toHaveCount(61);
  expect(await boardList.evaluate((list) => list.scrollHeight > list.clientHeight)).toBe(true);
  await boardList.locator('[role="menuitemradio"]').last().scrollIntoViewIfNeeded();
  await expect(boardList.locator('[role="menuitemradio"]').last()).toBeInViewport({ ratio: 1 });
  await page.locator('#boards-menu [data-action="new-board"]').scrollIntoViewIfNeeded();
  await expect(page.locator('#boards-menu [data-action="new-board"]')).toBeInViewport({ ratio: 1 });
  await context.close();
});
