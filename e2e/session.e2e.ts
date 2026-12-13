import { expect, test, type Locator, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";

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
  await page.reload();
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

test("a facilitator shares a board and a participant on a phone joins, writes privately, votes, and both learn when the board is gone", async ({ browser }) => {
  const base = `http://127.0.0.1:${relay.port}/`;
  const hostContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const guestContext = await browser.newContext({ viewport: PHONE, hasTouch: true, isMobile: true });
  const host = await hostContext.newPage();
  const guest = await guestContext.newPage();

  await test.step("share", async () => {
    await host.goto(base);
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
  });
  const link = await host.locator('#share-dialog [name="link"]').inputValue();
  expect(link).toContain("#board=");
  await host.locator('#share-dialog button[value="done"]').click();

  await test.step("join on a phone", async () => {
    await guest.goto(link);
    const join = guest.locator("#join-dialog");
    await join.locator('[name="name"]').fill("Pat");
    await join.locator('[name="password"]').fill("not the password");
    await join.locator('button[value="join"]').click();
    await expect(join.locator(".error")).toHaveText("Wrong password.");
    await join.locator('[name="password"]').fill(PASSWORD);
    await join.locator('button[value="join"]').click();
    await expect(live(guest)).toBeAttached();
    await expect(join).toBeHidden();
    const zoom = parseInt(await guest.locator("#zoom-label").innerText(), 10);
    expect(zoom).toBeGreaterThanOrEqual(50);
    await expect(guest.locator('#board-list [role="menuitemradio"]')).toHaveCount(1);
    await expect(guest.locator("#session-button")).toBeInViewport({ ratio: 1 });
    await guest.locator("#session-button").tap();
    await expect(guest.locator("#moderation-menu-item")).toBeVisible();
    await guest.keyboard.press("Escape");
  });

  await test.step("a note reaches the other page", async () => {
    await addNote(host, { x: 640, y: 400 }, "An idea from Fay");
    await expect(guest.getByText("An idea from Fay")).toBeAttached();
  });

  await test.step("private writing", async () => {
    await host.locator("#moderation-button").click();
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

  await test.step("voting", async () => {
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

  await test.step("a moderator's bar fits on a narrow tablet", async () => {
    const fits = moderatorBarFits;
    const useLanguage = async (page: Page, code: string): Promise<void> => {
      await reloadIn(page, code);
      await expect(live(page)).toBeAttached();
    };

    if (await host.locator("#timer-start").isHidden()) await host.locator('#timer [data-timer="stop"]').click();
    await host.setViewportSize({ width: 641, height: 800 });
    await fits(host);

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
    await fits(guest);
    await guest.locator("#moderation-button").tap();
    await useLanguage(guest, "de");
    await moderate(guest);
    await expect(guest.locator("#guide-button")).toHaveText("Anleiten ▾");
    await fits(guest);
    await guest.locator("#moderation-button").tap();
    await useLanguage(guest, "en");
    await guest.setViewportSize({ width: 360, height: 640 });
    for (const control of ["#boards-button", "#share-button", "#help-button"]) await expect(guest.locator(control)).toBeInViewport({ ratio: 1 });
    await guest.setViewportSize(PHONE);

    await useLanguage(host, "de");
    await moderate(host);
    await expect(host.locator("#guide-button")).toHaveText("Anleiten ▾");
    await fits(host);
    await useLanguage(host, "en");
    await host.setViewportSize({ width: 1280, height: 800 });
  });

  await test.step("a participant learns that the moderator limited the tools", async () => {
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

  await test.step("the board is removed from the server", async () => {
    const id = new URL(link).hash.replace("#board=", "");
    const removed = await fetch(`${base}admin/boards/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${ADMIN_TOKEN}` } });
    expect(removed.status).toBe(204);
    for (const page of [host, guest]) {
      await expect(page.locator("#server-status")).toContainText("no longer on the server");
      await expect(page.locator("#share-button")).toHaveText("Share again");
    }
    await expect(guest.locator("#server-status")).toBeInViewport({ ratio: 1 });
  });

  await test.step("a moderator's bar still fits with the longest Share label, in German", async () => {
    await host.setViewportSize({ width: 641, height: 800 });
    await reloadIn(host, "de");
    await expect(host.locator("#share-button")).toHaveText("Neu teilen");
    await moderate(host);
    await moderatorBarFits(host);
  });

  await hostContext.close();
  await guestContext.close();
});

test("the Boards menu stays within a small phone with many boards", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 667 }, hasTouch: true, isMobile: true });
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${relay.port}/`);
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
