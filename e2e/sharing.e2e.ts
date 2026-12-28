import { expect, test as base, type Locator, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { draftHash, newDraftRef } from "../shared/drafts";
import { startRelay, type Relay } from "../test/relay";
import { addressOf, joinBoard, live, shareBoard, visit } from "./board";

const ADMIN_TOKEN = "an-admin-token-for-the-browser-test";
const TOKEN = "right-token";
const NOTICE = "Down on <b>Friday</b>";
const PASSWORD = "a workshop password";
const NEW_PASSWORD = "another workshop password";

const server = resolve(import.meta.dirname, "../dist/server.js");
let plain: Relay;
/** Wants a token for new boards and has a notice. */
let strict: Relay;
/** Deletes boards after a day without changes. */
let short: Relay;

base.beforeAll(async () => {
  [plain, strict, short] = await Promise.all([
    startRelay({ server, env: { ADMIN_TOKEN } }),
    startRelay({ server, env: { CREATE_TOKEN: TOKEN, NOTICE } }),
    startRelay({ server, env: { MAX_AGE_DAYS: "1" } }),
  ]);
});
base.afterAll(async () => {
  await Promise.all([plain, strict, short].map((relay) => relay.stop()));
});

/** Two people with a browser each, wide enough for people's chips. */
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

const setupOf = (page: Page): Locator => page.locator('#share-dialog [data-step="setup"]');
const linkOf = (page: Page): Locator => page.locator('#share-dialog [data-step="link"]');
const joinDialog = (page: Page): Locator => page.locator("#join-dialog");
const follow = (page: Page, hash: string): Promise<void> => page.evaluate((to) => void (location.hash = to), hash);

/** Opens Tafel, waits until it knows the relay's settings, and opens Share. */
async function openShare(page: Page, relay: Relay): Promise<Locator> {
  const config = page.waitForResponse((response) => response.url().endsWith("/config"));
  await visit(page, addressOf(relay));
  await (await config).finished();
  await page.locator("#share-button").click();
  return setupOf(page);
}

/** Fills in the form of Share and sends it. */
async function submitShare(setup: Locator, { password = PASSWORD, token }: { password?: string; token?: string } = {}): Promise<void> {
  await setup.locator('[name="name"]').fill("Fay");
  await setup.locator('[name="password"]').fill(password);
  if (token !== undefined) await setup.locator('[name="token"]').fill(token);
  await setup.locator('button[value="share"]').click();
}

/** Sends the form of Share again, once it shows, and returns the new link. */
async function shareAgain(page: Page): Promise<string> {
  await submitShare(setupOf(page), { password: NEW_PASSWORD });
  await expect(linkOf(page)).toBeVisible({ timeout: 15_000 });
  await expect(linkOf(page).locator('[name="shared-password"]')).toHaveValue(NEW_PASSWORD);
  return linkOf(page).locator('[name="link"]').inputValue();
}

/** Opens the form to share again from the link of a board that is shared. */
async function openShareAgain(page: Page): Promise<void> {
  await page.locator("#share-button").click();
  await linkOf(page).locator("[data-share-again]:visible").click();
}

async function sendJoin(page: Page, password = PASSWORD): Promise<void> {
  await joinDialog(page).locator('[name="name"]').fill("Pat");
  await joinDialog(page).locator('[name="password"]').fill(password);
  await joinDialog(page).locator('button[value="join"]').click();
}

test("shows the operator's notice in the dialogs, and in the bar once a board is shared", async ({ fay, pat }) => {
  const setup = await openShare(fay, strict);
  await expect(setup.locator(".operator-notice")).toHaveText(NOTICE);
  await expect(fay.locator("#server-notice")).toBeHidden();
  await submitShare(setup, { token: TOKEN });
  await expect(linkOf(fay)).toBeVisible();
  await expect(fay.locator("#server-notice-text")).toBeVisible();
  await expect(fay.locator("#server-notice-text")).toHaveText(NOTICE);
  await visit(pat, await linkOf(fay).locator('[name="link"]').inputValue());
  await expect(joinDialog(pat).locator(".operator-notice")).toHaveText(NOTICE);
});

test("asks for the access token only where the relay wants one, and refuses a wrong one", async ({ fay, pat }) => {
  const setup = await openShare(fay, strict);
  await expect(setup.locator('[name="token"]')).toBeVisible();
  await submitShare(setup, { token: "wrong" });
  await expect(setup.locator(".error")).toHaveText("The server rejected the access token.");
  await submitShare(setup, { token: TOKEN });
  await expect(linkOf(fay)).toBeVisible();

  await expect((await openShare(pat, plain)).locator('[name="token"]')).toBeHidden();
});

for (const [how, answer] of [["cannot be reached", undefined], ["answer with an error", 503]] as const) {
  test(`keeps the token field when the server's settings ${how}, and shares`, async ({ fay }) => {
    await fay.route("**/config", (route) => (answer ? route.fulfill({ status: answer, body: "" }) : route.abort()));
    const asked = fay.waitForRequest("**/config");
    await visit(fay, addressOf(strict));
    await asked;
    await fay.locator("#share-button").click();
    await submitShare(setupOf(fay), { token: TOKEN });
    await expect(linkOf(fay)).toBeVisible();
    await fay.locator('#share-dialog button[value="done"]').click();
    await openShareAgain(fay);
    await expect(setupOf(fay).locator('[name="token"]')).toBeVisible();
  });
}

test("warns before a board is deleted, also one that stays open", async ({ fay }) => {
  await fay.clock.install();
  await shareBoard(fay, short, PASSWORD);
  const warning = fay.locator("#server-expiry");
  await fay.clock.fastForward("11:00:00");
  await expect(live(fay)).toBeVisible();
  await expect(warning).toBeHidden();
  await fay.clock.fastForward("02:00:00");
  await expect(warning).toBeVisible();
  await expect(warning).toContainText("This board will be deleted from the server on");
});

test("says so when the connection is gone for ten seconds, and stops once it is back", async ({ fay }) => {
  let reachable = true;
  let sockets: { close: () => Promise<void> }[] = [];
  await fay.clock.install();
  await fay.routeWebSocket(/\/sync/, (socket) => {
    sockets.push(socket);
    if (reachable) socket.connectToServer();
  });
  await shareBoard(fay, plain, PASSWORD);
  await fay.clock.pauseAt(Date.now() + 5000);
  const closeAll = async (): Promise<void> => {
    const open = sockets;
    sockets = [];
    for (const socket of open) await socket.close();
  };
  // New connections hang, so no further change of the connection draws the notice: only the page's own timer can.
  reachable = false;
  await closeAll();
  await expect(live(fay)).toHaveCount(0);
  const status = fay.locator("#server-status");
  await fay.clock.runFor(9000);
  await expect(status).toBeHidden();
  await fay.clock.runFor(2000);
  await expect(status).toBeVisible();

  reachable = true;
  await closeAll();
  await fay.clock.runFor(31_000);
  await fay.clock.resume();
  await expect(live(fay)).toBeVisible();
  await expect(status).toBeHidden();
});

test("shares again under a new link and password", async ({ fay, pat }) => {
  const old = await shareBoard(fay, plain, PASSWORD);
  await openShareAgain(fay);
  const link = await shareAgain(fay);
  expect(link).not.toBe(old);
  await expect(fay.locator("#share-deletion-unconfirmed")).toBeHidden();
  await joinBoard(pat, link, NEW_PASSWORD);

  const late = await pat.context().browser()!.newPage();
  await visit(late, old);
  await sendJoin(late);
  await expect(joinDialog(late).locator(".error")).toHaveText("This board does not exist on the server.");
  await late.close();
});

test("shares again after the board was deleted", async ({ fay, pat }) => {
  const old = await shareBoard(fay, plain, PASSWORD);
  const id = new URL(old).hash.replace("#board=", "");
  const removed = await fetch(`${addressOf(plain)}admin/boards/${id}`, { method: "DELETE", headers: { authorization: `Bearer ${ADMIN_TOKEN}` } });
  expect(removed.status).toBe(204);
  await fay.locator("#server-status-share").click();
  const link = await shareAgain(fay);
  expect(link).not.toBe(old);
  await joinBoard(pat, link, NEW_PASSWORD);
});

test("says so when the old link could not be deleted", async ({ fay }) => {
  await fay.routeWebSocket(/\/sync/, (socket) => {
    const relay = socket.connectToServer();
    socket.onMessage((message) => {
      if ((JSON.parse(String(message)) as { t: string }).t !== "delete") relay.send(message);
    });
  });
  const old = await shareBoard(fay, plain, PASSWORD);
  await openShareAgain(fay);
  expect(await shareAgain(fay)).not.toBe(old);
  await expect(fay.locator("#share-deletion-unconfirmed")).toBeVisible();
});

test("shows the others and their cursors", async ({ fay, pat }) => {
  await joinBoard(pat, await shareBoard(fay, plain, PASSWORD), PASSWORD);
  const chip = fay.locator("#peers .peer:not(.peer-count)");
  const count = fay.locator("#peers .peer-count");
  await expect(chip).toBeVisible();
  await expect(chip).toHaveText("P");
  await expect(chip).toHaveAttribute("title", "Pat");
  await expect(count).toBeHidden();
  await fay.setViewportSize({ width: 1000, height: 800 });
  await expect(chip).toBeHidden();
  await expect(count).toBeVisible();
  await expect(count).toHaveText("1");
  await fay.setViewportSize({ width: 1280, height: 800 });

  const cursor = pat.locator(".cursor-name");
  await fay.mouse.move(640, 400);
  await fay.mouse.move(660, 420);
  await expect(cursor).toHaveText("Fay");
  await fay.locator("#board-title").hover();
  await expect(cursor).toHaveCount(0);

  await pat.close();
  await expect(fay.locator("#peers .peer")).toHaveCount(0);
});

test("shows a typed password on request, and hides it when Join opens again", async ({ fay, pat }) => {
  const setup = await openShare(fay, plain);
  await expect(setup.locator('[name="password"]')).toHaveAttribute("type", "text");
  await setup.locator("[data-show-password]").uncheck();
  await expect(setup.locator('[name="password"]')).toHaveAttribute("type", "password");

  const unknown = "#board=00000000-0000-4000-8000-000000000000";
  await visit(pat, addressOf(plain) + unknown);
  const password = joinDialog(pat).locator('[name="password"]');
  await expect(password).toHaveAttribute("type", "password");
  await joinDialog(pat).locator("[data-show-password]").check();
  await expect(password).toHaveAttribute("type", "text");
  await joinDialog(pat).locator('button[value="cancel"]').click();
  await expect(joinDialog(pat)).toBeHidden();
  await expect(pat).not.toHaveURL(/#board=/);
  await follow(pat, unknown);
  await expect(joinDialog(pat)).toBeVisible();
  await expect(password).toHaveAttribute("type", "password");
});

test("says that a board does not exist, and keeps its address while Join is open", async ({ pat }) => {
  await visit(pat, `${addressOf(plain)}#board=00000000-0000-4000-8000-000000000000`);
  await expect(joinDialog(pat)).toBeVisible();
  await expect(pat).toHaveURL(/#board=00000000-/);
  await sendJoin(pat);
  await expect(joinDialog(pat).locator(".error")).toHaveText("This board does not exist on the server.");
  await expect(pat).toHaveURL(/#board=00000000-/);
});

/** Pat has joined Fay's board and followed a link to another, which asks for its password. Returns the address of Fay's board. */
async function secondJoin(fay: Page, pat: Page): Promise<string> {
  const link = await shareBoard(fay, plain, PASSWORD);
  await joinBoard(pat, link, PASSWORD);
  await follow(pat, "#board=00000000-0000-4000-8000-000000000000");
  await expect(joinDialog(pat)).toBeVisible();
  return link;
}

test("puts the address of the open board back when Join is cancelled", async ({ fay, pat }) => {
  const link = await secondJoin(fay, pat);
  await joinDialog(pat).locator('button[value="cancel"]').click();
  await expect(joinDialog(pat)).toBeHidden();
  await expect(pat).toHaveURL(link);
});

test("puts the address of the open board back when Join is left with Escape", async ({ fay, pat }) => {
  const link = await secondJoin(fay, pat);
  await pat.keyboard.press("Escape");
  await expect(joinDialog(pat)).toBeHidden();
  await expect(pat).toHaveURL(link);
});

test("a join that is cancelled while the server is silent opens nothing, and joining again works", async ({ fay, pat }) => {
  const link = await shareBoard(fay, plain, PASSWORD);
  const release: (() => void)[] = [];
  const ended = new Set<number>();
  await pat.routeWebSocket(/\/sync/, (socket) => {
    const server = socket.connectToServer();
    const number = release.length + 1;
    const waiting: (string | Buffer)[] = [];
    let open = false;
    server.onMessage((message) => void (open ? socket.send(message) : waiting.push(message)));
    socket.onClose(() => {
      ended.add(number);
      void server.close();
    });
    release.push(() => {
      open = true;
      for (const message of waiting) socket.send(message);
    });
  });
  await visit(pat, link);
  await sendJoin(pat, PASSWORD);
  await expect.poll(() => release.length).toBe(1);
  await pat.keyboard.press("Escape");
  await expect(joinDialog(pat)).toBeHidden();
  await expect.poll(() => [...ended]).toEqual([1]);
  expect(release).toHaveLength(1);

  await follow(pat, new URL(link).hash);
  await expect(joinDialog(pat)).toBeVisible();
  await expect(joinDialog(pat).locator(".error")).toBeHidden();
  await expect(pat.locator("#share-label")).toHaveText("Share");
  await sendJoin(pat, PASSWORD);
  await expect.poll(() => release.length).toBe(2);
  await expect(joinDialog(pat).locator('button[value="join"]')).toBeDisabled();
  release[1]!();
  await expect(joinDialog(pat)).toBeHidden();
  await expect(live(pat)).toBeVisible();
  await expect(pat).toHaveURL(link);
});

test("closes Join for a draft link, and takes the link out of the address", async ({ fay, pat }) => {
  await secondJoin(fay, pat);
  await follow(pat, "#draft=broken");
  await expect(joinDialog(pat)).toBeHidden();
  await expect(pat).not.toHaveURL(/draft/);
  await expect(pat.locator("#toast")).toContainText("This link is incomplete");
});

test("takes a draft's key out of the address while another draft still loads", async ({ fay }) => {
  let release = (): void => {};
  const held = new Promise<void>((done) => (release = done));
  await fay.route("**/drafts/**", async (route) => {
    await held;
    await route.fulfill({ status: 404, body: "" });
  });
  await visit(fay, addressOf(plain));
  const asked = fay.waitForRequest("**/drafts/**");
  await follow(fay, draftHash(newDraftRef()));
  await asked;
  await follow(fay, draftHash(newDraftRef()));
  await expect(fay).not.toHaveURL(/draft/);
  release();
  await expect(fay.locator("#toast")).toContainText("This draft has expired");
});

test("says that sharing needs https", async ({ fay }) => {
  await fay.addInitScript(() => Object.defineProperty(window, "isSecureContext", { value: false }));
  const setup = await openShare(fay, plain);
  await expect(setup.locator(".error")).toContainText("Sharing needs an HTTPS address");
  await expect(setup.locator('button[value="share"]')).toBeDisabled();
});
