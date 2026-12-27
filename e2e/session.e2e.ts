import { expect, test, type Locator, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";
import { addressOf, allPressable, framesButton, copiedText, phone, reload, storedItems, visit } from "./board";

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

const MODERATOR_CONTROLS = ["#guide-button", "#moderation-button", "#help-button"];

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

/** Chooses an entry of the Guide menu and returns the dialog it opens. */
async function guide(host: Page, activity: "timer" | "writing" | "vote"): Promise<Locator> {
  await host.locator("#guide-button").click();
  await host.locator(`#start-${activity}`).click();
  const dialog = host.locator(`#${activity}-dialog`);
  await expect(dialog).toBeVisible();
  return dialog;
}

const start = (dialog: Locator): Promise<void> => dialog.locator('button[value="start"]').click();

/** Starts private writing on the whole board, with the time limit named on a button of the dialog. */
async function startPrivateWriting(host: Page, limit = "5 min"): Promise<void> {
  await moderate(host);
  const dialog = await guide(host, "writing");
  await dialog.locator('[name="frame"]').selectOption("");
  await dialog.getByRole("button", { name: limit, exact: true }).click();
  await start(dialog);
}

async function startVoting(host: Page, votes: number): Promise<void> {
  await moderate(host);
  const dialog = await guide(host, "vote");
  await dialog.locator('[name="scope"]').selectOption("");
  await dialog.locator('[name="votes"]').fill(String(votes));
  await start(dialog);
}

/** The entries of the Guide menu that start something, with why they cannot. */
async function startEntries(host: Page): Promise<string[]> {
  await host.locator("#guide-button").click();
  const entries = await host.locator('#guide-menu [id^="start-"]').evaluateAll((items) =>
    items.map((item) => [...item.children].filter((part) => !(part as HTMLElement).hidden).map((part) => part.textContent).join(": ")),
  );
  await host.locator("#guide-button").click();
  return entries;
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
  // The board can be online a moment before the dialog shows its link.
  await expect(host.locator('#share-dialog [name="link"]')).toHaveValue(/#board=/);
  const link = await host.locator('#share-dialog [name="link"]').inputValue();
  await host.locator('#share-dialog button[value="done"]').click();
  return link;
}

async function join(guest: Page, link: string, password = PASSWORD): Promise<void> {
  await visit(guest, link);
  const dialog = guest.locator("#join-dialog");
  await dialog.locator('[name="name"]').fill("Pat");
  await dialog.locator('[name="password"]').fill(password);
  await dialog.locator('button[value="join"]').click();
  await expect(live(guest)).toBeAttached();
  await expect(dialog).toBeHidden();
}

/** A password Tafel suggests: four words in lower case, joined by hyphens. */
const FOUR_WORDS = /^[a-z]+(-[a-z]+){3}$/;

/** Keeps what the page copies in the page itself, since only headless Chromium has a clipboard of its own. */
const keepCopiedText = (page: Page): Promise<unknown> =>
  page.addInitScript(() => {
    Clipboard.prototype.writeText = async (text) => void (document.documentElement.dataset.copied = text);
  });

const keptText = (page: Page): Promise<string | undefined> => page.evaluate(() => document.documentElement.dataset.copied);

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

people("Share suggests four words, shows them once to copy, and they let a guest in", async ({ pages: { host, guest } }) => {
  await keepCopiedText(host);
  await visit(host, addressOf(relay));
  await host.locator("#share-button").click();
  const setup = host.locator('#share-dialog [data-step="setup"]');
  const password = setup.locator('[name="password"]');
  const hint = host.locator("#share-phrase-hint");
  await expect(password).toHaveValue(FOUR_WORDS);
  await expect(password).toHaveAttribute("type", "text");
  await expect(hint).toBeVisible();

  const first = await password.inputValue();
  await password.fill("one of my own");
  await expect(hint).toBeHidden();
  await setup.getByRole("button", { name: "New words" }).click();
  await expect(password).toHaveValue(FOUR_WORDS);
  await expect(hint).toBeVisible();
  const phrase = await password.inputValue();
  expect(phrase).not.toBe(first);

  await setup.locator('[name="name"]').fill("Fay");
  await setup.locator('button[value="share"]').click();
  const shared = host.locator('#share-dialog [data-step="link"]');
  const sharedPassword = shared.locator('[name="shared-password"]');
  await expect(sharedPassword).toHaveValue(phrase);
  await expect(shared.getByText("Tafel cannot show this password again")).toBeVisible();
  await expect(shared.getByText("Password was set.")).toBeHidden();
  await shared.getByRole("button", { name: "Copy password" }).click();
  expect(await keptText(host)).toBe(phrase);
  await shared.getByRole("button", { name: "Copy link" }).click();
  const link = await shared.locator('[name="link"]').inputValue();
  expect(await keptText(host)).toBe(link);
  await shared.locator('button[value="done"]').click();
  await join(guest, link, phrase);

  await host.locator("#share-button").click();
  await expect(shared.getByText("Password was set.")).toBeVisible();
  await expect(shared.locator('[name="link"]')).toHaveValue(link);
  await expect(sharedPassword).toBeHidden();
  await expect(sharedPassword).toHaveValue("");
  await shared.getByRole("button", { name: "share again with a new password" }).click();
  await expect(password).toHaveValue(FOUR_WORDS);
  expect(await password.inputValue()).not.toBe(phrase);
});

people("closing the dialog on a share that hangs keeps its words, and another try goes live", async ({ pages: { host } }) => {
  let sockets = 0;
  await host.routeWebSocket(/\/sync/, (socket) => void (++sockets > 1 && socket.connectToServer()));
  await visit(host, addressOf(relay));
  await host.locator("#share-button").click();
  const setup = host.locator('#share-dialog [data-step="setup"]');
  await setup.locator('[name="name"]').fill("Fay");
  const words = await setup.locator('[name="password"]').inputValue();
  await setup.locator('button[value="share"]').click();
  await expect.poll(() => sockets).toBe(1);
  await host.keyboard.press("Escape");
  await host.locator("#share-button").click();
  await expect(setup.locator('[name="password"]')).toHaveValue(words);
  await setup.locator('button[value="share"]').click();
  await expect(host.locator('#share-dialog [name="shared-password"]')).toHaveValue(words);
  await host.locator('#share-dialog button[value="done"]').click();
  await expect(live(host)).toBeVisible();
});

people("a share that succeeds after its dialog was opened again shows the link there", async ({ pages: { host } }) => {
  let release = (): void => {};
  await host.routeWebSocket(/\/sync/, (socket) => {
    const server = socket.connectToServer();
    const waiting: (string | Buffer)[] = [];
    let open = false;
    socket.onMessage((message) => void (open ? server.send(message) : waiting.push(message)));
    release = () => {
      open = true;
      for (const message of waiting) server.send(message);
    };
  });
  await visit(host, addressOf(relay));
  await host.locator("#share-button").click();
  const setup = host.locator('#share-dialog [data-step="setup"]');
  await setup.locator('[name="name"]').fill("Fay");
  const words = await setup.locator('[name="password"]').inputValue();
  await setup.locator('button[value="share"]').click();
  await expect(host.locator('#sync-status[data-status="connecting"]')).toBeAttached();
  await host.keyboard.press("Escape");
  await host.locator("#share-button").click();
  await expect(setup).toBeVisible();
  release();
  await expect(host.locator('#share-dialog [name="shared-password"]')).toHaveValue(words);
  await host.locator('#share-dialog button[value="done"]').click();
  await expect(live(host)).toBeVisible();
});

people("a second tab goes live once the board is shared in the first", async ({ pages: { host } }) => {
  await visit(host, addressOf(relay));
  const other = await host.context().newPage();
  await visit(other, addressOf(relay));
  await share(host);
  await addNote(host, { x: 640, y: 420 }, "From the first tab");
  await expect(other.locator("#share-label")).toHaveText("Shared");
  await host.close();
  await expect(live(other)).toBeVisible();
});

people("Share offers the same words again after the connection failed", async ({ pages: { host } }) => {
  let reachable = false;
  await host.routeWebSocket(/\/sync/, (socket) => void (reachable ? socket.connectToServer() : socket.close()));
  await visit(host, addressOf(relay));
  await host.locator("#share-button").click();
  const dialog = host.locator("#share-dialog");
  const password = dialog.locator('[name="password"]');
  await expect(password).toHaveValue(FOUR_WORDS);
  const phrase = await password.inputValue();
  await dialog.locator('[data-step="setup"] [name="name"]').fill("Fay");
  await dialog.locator('button[value="share"]').click();
  await expect(dialog.locator('[data-step="setup"] .error')).toBeVisible();
  await host.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  reachable = true;
  await host.locator("#share-button").click();
  await expect(password).toHaveValue(phrase);
  await dialog.locator('button[value="share"]').click();
  await expect(dialog.locator('[name="shared-password"]')).toHaveValue(phrase);
  await expect(live(host)).toBeVisible();
});

people("a quick pick only sets the timer's minutes, and Start starts it", async ({ session: { host } }) => {
  await moderate(host);
  const dialog = await guide(host, "timer");
  const picked = dialog.locator('#timer-picks [aria-pressed="true"]');
  const minutes = dialog.locator('[name="minutes"]');
  await expect(picked).toHaveText("5 min");

  await dialog.getByRole("button", { name: "10 min" }).click();
  await expect(minutes).toHaveValue("10");
  await expect(picked).toHaveText("10 min");
  await expect(dialog).toBeVisible();
  await expect(host.locator("#timer")).toBeHidden();

  await minutes.fill("7");
  await expect(picked).toHaveCount(0);
  await dialog.getByRole("button", { name: "3 min" }).click();
  await start(dialog);
  await expect(host.locator("#timer-display")).toHaveText(/^(3:00|2:5\d)$/);
  await expect(host.locator("#writing")).toBeHidden();

  await host.locator('[data-timer="stop"]').click();
  await guide(host, "timer");
  await expect(picked).toHaveText("5 min");
  await dialog.getByRole("button", { name: "1 min", exact: true }).click();
  await dialog.locator('button[value="cancel"]').click();
  await expect(host.locator("#timer")).toBeHidden();
});

people("a note reaches the other page, and private writing stays private until it ends", async ({ session: { host, guest } }) => {
  await addNote(host, { x: 640, y: 400 }, "An idea from Fay");
  await expect(guest.getByText("An idea from Fay")).toBeAttached();

  await startPrivateWriting(host);
  await expect(guest.locator("#writing-short")).toHaveText("Only you see your notes");
  await expect(guest.locator("#writing-short")).toBeVisible();
  await expect(guest.locator("#writing")).toBeInViewport({ ratio: 1 });
  for (const control of ["#share-button", "#boards-button", "#help-button"]) await expect(guest.locator(control)).toBeInViewport({ ratio: 1 });

  await addNote(guest, { x: 200, y: 400 }, "A secret from Pat");
  await expect(guest.getByText("A secret from Pat")).toBeAttached();
  await host.waitForTimeout(1500);
  await expect(host.getByText("A secret from Pat")).toHaveCount(0);

  await host.locator("#writing-end").click();
  await expect(host.getByText("A secret from Pat")).toBeAttached();
  await expect(guest.locator("#session-strip")).toBeHidden();
  await expect(host.locator("#session-strip")).toBeHidden();
  for (const page of [host, guest]) await expect(page.locator("#toast")).toContainText("Everyone's notes are shown now");
});

people("private writing runs without a limit until a timer gives it one", async ({ session: { host, guest } }) => {
  await moderate(host);
  const dialog = await guide(host, "writing");
  await dialog.getByRole("button", { name: "No limit" }).click();
  await expect(dialog.locator('[name="minutes"]')).toBeHidden();
  await expect(dialog.locator("#writing-unlimited")).toContainText("after 99 minutes at the latest");
  await start(dialog);
  await expect(guest.locator("#writing")).toBeVisible();
  for (const page of [host, guest]) await expect(page.locator("#timer")).toBeHidden();
  await expect(guest.locator(".timer-sound")).toBeHidden();
  expect(await startEntries(host)).toEqual(["Start timer…", "Start private writing…: Private writing is running", "Start voting…: Private writing is running"]);

  const timer = await guide(host, "timer");
  await expect(timer.locator(".hint")).toHaveText("Private writing gets this time limit: everyone's notes appear when the time is up.");
  await start(timer);
  await expect(guest.locator("#timer-display")).toHaveText(/^4:5\d$/);
  await expect(host.locator('[data-timer="stop"]')).toBeHidden();
  await expect(host.locator('[data-timer="pause"]')).toBeVisible();
  expect((await startEntries(host))[0]).toBe("Start timer…: Private writing already has a time limit");
});

people("a running timer becomes the time limit of private writing", async ({ session: { host, guest } }) => {
  await moderate(host);
  await start(await guide(host, "timer"));
  await expect(host.locator('[data-timer="stop"]')).toBeVisible();
  expect(await startEntries(host)).toEqual(["Start timer…: A timer is running", "Start private writing…", "Start voting…"]);
  const dialog = await guide(host, "writing");
  await expect(dialog.locator("#writing-limit")).toHaveText(/^Time limit: 4:5\d left on the timer$/);
  await expect(dialog.locator("#writing-picks")).toBeHidden();
  await expect(dialog.locator('[name="minutes"]')).toBeHidden();
  await start(dialog);
  await expect(guest.locator("#writing")).toBeVisible();
  await expect(guest.locator("#timer-display")).toHaveText(/^4:[45]\d$/);
});

people("a timer that ends while the private writing dialog is open gives its choices back", async ({ session: { host } }) => {
  await moderate(host);
  await start(await guide(host, "timer"));
  const dialog = await guide(host, "writing");
  await expect(dialog.locator("#writing-picks")).toBeHidden();
  await host.locator('[data-timer="stop"]').evaluate((button) => (button as HTMLButtonElement).click());
  await expect(dialog.locator("#writing-picks")).toBeVisible();
  await expect(dialog.locator('#writing-picks [aria-pressed="true"]')).toHaveText("5 min");
  await expect(dialog.locator('[name="minutes"]')).toHaveValue("5");
});

people("the entries that cannot start say why and stay in reach of the arrow keys", async ({ session: { host } }) => {
  await startVoting(host, 3);
  expect(await startEntries(host)).toEqual(["Start timer…", "Start private writing…: A vote is running", "Start voting…: A vote is running"]);
  await host.locator("#guide-button").click();
  await expect(host.locator("#start-timer")).toBeFocused();
  await host.keyboard.press("ArrowDown");
  await expect(host.locator("#start-writing")).toBeFocused();
  await host.keyboard.press("Enter");
  await expect(host.locator("#start-writing small")).toBeVisible();
  await expect(host.locator("#writing-dialog")).toBeHidden();
});

people("the menus open above the strip", async ({ session: { host } }) => {
  await moderate(host);
  await start(await guide(host, "timer"));
  await expect(host.locator("#timer")).toBeVisible();
  for (const width of [1440, 1194, 834]) {
    await host.setViewportSize({ width, height: 900 });
    for (const menu of ["boards", "guide"]) {
      await host.locator(`#${menu}-button`).click();
      await allPressable(host.locator(`#${menu}-menu`));
      await host.keyboard.press("Escape");
    }
  }
});

people("going to a frame moves only the moderator, until they bring everyone there", async ({ session: { host, guest } }) => {
  await host.locator("#frames-toggle").click();
  const entries = host.locator("#frames-list button[data-id]");
  const bring = host.locator("#frames-bring button");
  const toast = host.locator("#toast");
  const id = await entries.last().getAttribute("data-id");
  const onGuest = guest.locator(`.item.frame[data-id="${id}"]`);
  await expect(onGuest).not.toBeInViewport();
  await expect(bring).toBeHidden();

  await moderate(host);
  await entries.last().click();
  await expect(toast).toHaveText("Only you moved. “Bring everyone here” brings the group.");
  await host.waitForTimeout(1000);
  await expect(onGuest).not.toBeInViewport();
  await expect(guest.locator("#toast")).toBeHidden();

  await bring.click();
  await expect(toast).toHaveText(/^You brought everyone to “.+”$/);
  await expect(guest.locator("#toast")).toHaveText("Fay brought everyone here");
  await expect(onGuest).toBeInViewport();
  await framesButton(guest).click();
  for (const page of [host, guest]) await expect(page.locator("#frames-list [aria-current]")).toHaveAttribute("data-id", id!);
  const zoom = parseInt(await guest.locator("#zoom-label").innerText(), 10);
  expect(zoom).toBeGreaterThanOrEqual(50);
  expect(zoom).toBeLessThanOrEqual(100);

  await expect(toast).toBeHidden({ timeout: 10_000 });
  await entries.first().click();
  await expect(host.locator("#frames-list [aria-current]")).not.toHaveAttribute("data-id", id!);
  await expect(toast).toBeHidden();
});

people("Center everyone here brings the group to the moderator's view, and says so to both", async ({ session: { host, guest } }) => {
  await moderate(host);
  await host.locator("#guide-button").click();
  await expect(host.locator("#gather-item")).toHaveText("Center everyone here");
  await host.locator("#gather-item").click();
  await expect(host.locator("#toast")).toHaveText("You centered everyone here");
  await expect(guest.locator("#toast")).toHaveText("Fay centered everyone here");
});

people("a moderator hides frames and chooses where people arrive with the icons in the Frames panel", async ({ session: { host, guest } }) => {
  await host.locator("#frames-toggle").click();
  await framesButton(guest).click();
  await expect(host.locator("#frames-list .frame-action")).toHaveCount(0);
  await moderate(host);
  const rows = host.locator("#frames-list > li");
  const arrivals = host.locator("#frames-list [data-start]:visible");
  const toast = host.locator("#toast");
  const title = await rows.nth(1).locator(".frame-title").innerText();
  await expect(host.locator("#frames-list [data-hide]:visible")).toHaveCount(await rows.count());
  await expect(guest.locator("#frames-list .frame-action")).toHaveCount(0);

  await rows.nth(1).locator("button[data-id]").click();
  await rows.nth(1).locator("[data-start]").click();
  await expect(arrivals).toHaveCount(1);
  await expect(toast).toHaveText(`People who join now arrive at “${title}”`);
  await rows.nth(0).locator("button[data-id]").click();
  await expect(arrivals).toHaveCount(2);
  await rows.nth(1).locator("[data-start]").click();
  await expect(toast).toHaveText("People who join now arrive at the first frame");
  await expect(arrivals).toHaveCount(1);

  const eye = rows.nth(0).locator("[data-hide]");
  await eye.focus();
  await host.keyboard.press("Enter");
  await expect(eye).toBeFocused();
  await expect(eye).toHaveAttribute("aria-label", /^Show “.+” to participants$/);
  await expect(guest.locator("#frames-list .frame-title").first()).toContainText("(hidden)");
  await host.locator("#frames-bring button").click();
  await expect(toast).toHaveText(/still hidden from participants$/);
  await eye.click();
  await expect(guest.locator("#frames-list .frame-title").first()).not.toContainText("(hidden)");
});

people("a moderator's phone keeps the list open until everyone is brought along", async ({ session: { guest } }) => {
  await guest.locator("#session-button").tap();
  await guest.locator("#moderation-menu-item").tap();
  await guest.keyboard.press("Escape");
  const panel = guest.locator("#frames-panel");
  for (const code of ["en", "de"]) {
    await reloadIn(guest, code);
    for (const [width, height] of [[360, 640], [375, 812], [667, 375], [568, 264]] as const) {
      await guest.setViewportSize({ width, height });
      await test.step(`${code}, ${width} × ${height}`, async () => {
        await framesButton(guest).tap();
        await guest.locator("#frames-list button[data-id]").nth(1).tap();
        await expect(panel).toBeVisible();
        await allPressable(panel);
        await allPressable(guest.locator(".panel-rail"));
        const icons = guest.locator("#frames-list .frame-action:visible");
        const narrowest = (): Promise<number> => icons.evaluateAll((all) => all.length && Math.min(...all.map((icon) => icon.getBoundingClientRect().width)));
        await expect.poll(narrowest).toBeGreaterThanOrEqual(44);
        await guest.locator("#frames-bring button").tap();
        await expect(panel).toBeHidden();
      });
    }
  }
});

people("only moderators put the frames of a shared board in order, and everyone sees it", async ({ session: { host, guest } }) => {
  const titles = (page: Page): Locator => page.locator("#frames-list .frame-title");
  for (const page of [host, guest]) await framesButton(page).click();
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
  await framesButton(guest).click();
  await guest.locator(`#frames-list button[data-id="${id}"]`).click();
  await expect(guest.locator("#frames-panel")).toBeHidden();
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
  await startVoting(host, 1);
  await expect(guest.locator(".vote-add").first()).toBeAttached();
  const add = await visibleVoteButton(guest);
  await guest.touchscreen.tap(add.x, add.y);
  await expect(guest.locator(".vote-remove")).toHaveCount(1);
  await expect(host.locator("#voting-progress")).toContainText("1 of 2 done");
  await host.locator("#voting-end").click();
  await expect(guest.locator(".vote-badge").first()).toBeAttached();
  const ranking = host.locator("#ranking");
  await host.locator("#ranking-button").click();
  await expect(ranking).toBeFocused();
  await expect(ranking.locator(".ranked li")).toHaveCount(1);
  await expect(ranking.locator(".result-meta").first()).toContainText("Whole board · 1 vote");
  await host.keyboard.press("Escape");
  await expect(ranking).toBeHidden();
  await expect(host.locator("#ranking-button")).toBeFocused();
  await host.keyboard.press("ControlOrMeta+a");
  expect((await copiedText(host)).match(/\(1 vote\)/g)).toHaveLength(1);
});

people("the ranking opens from the strip, from a total and from the Boards menu, and Dismiss removes only the message", async ({ session: { host, guest } }) => {
  await addNote(host, { x: 640, y: 400 }, "Winner");
  await host.keyboard.press("Escape");
  await expect(host.locator(".contextbar")).toBeHidden();
  await startVoting(host, 1);
  await host.locator(".vote-add").last().click();
  await expect(host.locator("#votes-left-text")).toHaveText("All votes used");
  await expect(guest.locator("#votes-left-text")).toHaveText("1 vote left");
  await host.locator("#voting-end").click();
  const [ranking, badge] = [host.locator("#ranking"), host.locator(".vote-badge").first()];

  await host.locator("#ranking-button").click();
  await expect(ranking).toBeVisible();
  await host.locator("#ranking-button").click();
  await expect(ranking).toBeHidden();

  await host.locator("#vote-dismiss").click();
  await expect(host.locator("#session-strip")).toBeHidden();
  await expect(guest.locator("#ranking-button")).toBeVisible();

  await badge.click();
  await expect(ranking).toBeVisible();
  await expect(ranking).toBeInViewport({ ratio: 1 });
  await expect(host.locator(".contextbar")).toBeHidden();
  await ranking.getByRole("button", { name: "Hide on board" }).click();
  await expect(badge).toHaveCount(0);
  await expect(ranking.getByRole("button", { name: "Show on board" })).toBeVisible();
  await expect(host.locator("#ranking:focus-within")).toHaveCount(1);
  await expect(guest.locator(".vote-badge")).toHaveCount(1);
  await host.mouse.click(700, 700);
  await expect(ranking).toBeHidden();

  await guest.locator("#boards-button").tap();
  await guest.locator("#results-item").tap();
  await expect(guest.locator("#ranking")).toBeInViewport({ ratio: 1 });
  await expect(guest.locator("#ranking .ranked li")).toHaveCount(1);
  await expect(guest.getByRole("button", { name: "Delete result" })).toHaveCount(0);
  await guest.locator("#ranking-close").tap();
  await expect(guest.locator("#ranking")).toBeHidden();

  await startPrivateWriting(host, "No limit");
  await expect(guest.locator("#writing")).toBeVisible();
  await expect(guest.locator("#vote")).toBeHidden();
  await host.locator("#writing-end").click();

  await startVoting(host, 1);
  await expect(host.locator("#votes-left")).toBeVisible();
  await host.locator("#voting-end").click();
  await host.locator("#ranking-button").click();
  await ranking.locator("summary", { hasText: "Earlier votes (1)" }).click();
  await ranking.locator("#earlier-results summary").click();
  await expect(ranking.locator("#earlier-results .ranked li")).toHaveCount(1);
  await ranking.locator('.result-actions [data-action="delete"]').first().click();
  await host.locator('#question-dialog button[value="yes"]').click();
  await expect(ranking).toBeVisible();
  await expect(ranking.locator("#earlier-results")).toHaveCount(0);
  await expect(ranking.locator(".ranked li")).toHaveCount(1);
  await expect(host.locator("#vote")).toBeHidden();
});

const EDIT_STEP = "2 · Edit and arrange";
const LAST_STEP = "6 · Work together";
const STEP_NOTE = "Drag me somewhere else";

const notes = (page: Page, text: string): Locator => page.locator(".item.sticky", { hasText: text });

/** Goes to the frame `title` in the Frames panel and closes the panel again. */
async function goTo(page: Page, title: string): Promise<void> {
  await framesButton(page).click();
  await page.locator("#frames-list button[data-id]", { hasText: title }).click();
  if (await page.locator("#frames-panel").isVisible()) await framesButton(page).click();
  await expect(page.locator("#frames-panel")).toBeHidden();
}

/** Opens "Copy stickies to next step…" from the Guide menu. */
async function openNextStep(host: Page): Promise<Locator> {
  await host.locator("#guide-button").click();
  await host.locator("#next-step-item").click();
  const dialog = host.locator("#next-step-dialog");
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Copies the stickies of the second step to the last one. */
async function copyStep(host: Page): Promise<void> {
  const dialog = await openNextStep(host);
  await dialog.locator('[name="from"]').selectOption({ label: EDIT_STEP });
  await dialog.locator('[name="to"]').selectOption({ label: LAST_STEP });
  await expect(dialog.locator(".hint")).toHaveText("3 stickies. The originals stay here, locked.");
  await dialog.locator('button[value="copy"]').click();
  await expect(dialog).toBeHidden();
}

people("copies a step's stickies for everyone and keeps the originals", async ({ session: { host, guest } }) => {
  const viewOf = (page: Page): Promise<string | null> => page.locator("svg.canvas > g").getAttribute("transform");
  await moderate(host);
  const before = await viewOf(guest);
  await copyStep(host);
  await expect(host.locator("#toast")).toContainText(`3 stickies copied to ${LAST_STEP}`);
  for (const page of [host, guest]) await expect(notes(page, STEP_NOTE)).toHaveCount(2);
  await host.waitForTimeout(500);
  expect(await viewOf(guest)).toBe(before);
  await host.locator('[data-action="undo"]').click();
  for (const page of [host, guest]) await expect(notes(page, STEP_NOTE)).toHaveCount(1);
  await expect.poll(async () => (await storedItems(host)).some((item) => item.kind === "sticky" && item.locked)).toBe(false);
});

people("a forgotten selection does not decide what is copied", async ({ session: { host } }) => {
  await moderate(host);
  await addNote(host, { x: 640, y: 600 }, "Still selected");
  const dialog = await openNextStep(host);
  await expect(dialog.locator('[name="from"] option:checked')).toHaveText("Selected stickies");
  await expect(dialog.locator(".hint")).toHaveText("1 sticky. The original stays here, locked.");
  await dialog.locator('button[value="cancel"]').click();
  await copyStep(host);
  await expect(notes(host, STEP_NOTE)).toHaveCount(2);
  await expect(notes(host, "Still selected")).toHaveCount(1);
});

people("text typed into a sticky while it is locked is kept", async ({ session: { host, guest } }) => {
  await moderate(host);
  await goTo(guest, EDIT_STEP);
  await notes(guest, STEP_NOTE).dblclick();
  await expect(guest.locator(".canvas [contenteditable]")).toBeFocused();
  await guest.keyboard.type("Typed meanwhile");
  await copyStep(host);
  await expect(guest.locator(".item.sticky")).toHaveCount(6);
  await guest.keyboard.type(" and after");
  await guest.keyboard.press("Escape");

  for (const page of [host, guest]) {
    await expect(notes(page, "Typed meanwhile and after")).toHaveCount(1);
    await expect(notes(page, STEP_NOTE)).toHaveCount(1);
    await expect.poll(() => storedItems(page)).toContainEqual(expect.objectContaining({ kind: "sticky", text: "Typed meanwhile and after", locked: true }));
  }
});

people("a moderator copies from the button on the frame", async ({ session: { host, guest } }) => {
  const button = host.locator("[data-step-button]");
  await goTo(host, EDIT_STEP);
  await expect(button).toHaveCount(0);
  await moderate(host);
  await goTo(host, EDIT_STEP);
  await expect(button).toHaveText(/Copy 3 stickies →/);
  await expect(guest.locator("[data-step-button]")).toHaveCount(0);

  const frame = host.locator(".item.frame", { hasText: EDIT_STEP });
  const placeOf = (): Promise<string | null> => frame.getAttribute("transform");
  const before = await placeOf();
  await button.click();
  const dialog = host.locator("#next-step-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[name="from"] option:checked')).toHaveText(EDIT_STEP);
  await expect(dialog.locator('[name="to"] option:checked')).toHaveText("3 · Connect");
  await expect(host.locator(".contextbar")).toBeHidden();
  await dialog.locator('button[value="cancel"]').click();
  expect(await placeOf()).toBe(before);

  await reloadIn(host, "de");
  await expect(live(host)).toBeAttached();
  await moderate(host);
  for (const size of [
    { width: 1280, height: 800 },
    { width: 768, height: 1024 },
  ]) {
    await host.setViewportSize(size);
    await goTo(host, EDIT_STEP);
    await expect(button).toHaveText(/→$/);
    const pressable = (): Promise<boolean> =>
      button.evaluate((el) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
      });
    await expect.poll(pressable).toBe(true);
  }

  await button.click();
  await dialog.locator('[name="to"]').selectOption({ label: LAST_STEP });
  await dialog.locator('button[value="copy"]').click();
  await expect(notes(guest, STEP_NOTE)).toHaveCount(2);
  await goTo(host, EDIT_STEP);
  await expect(button).toHaveCount(0);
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

people("the Frames panel leaves the bar of a selected note usable", async ({ session: { host } }) => {
  await addNote(host, { x: 400, y: 500 }, "A note to format");
  await moderate(host);
  const bar = host.locator(".contextbar");
  const frames = host.locator("#frames-panel");
  await expect(bar).toBeVisible();
  await host.setViewportSize({ width: 641, height: 800 });
  await allPressable(bar);

  await host.setViewportSize({ width: 1010, height: 800 });
  await host.locator("#frames-toggle").click();
  await expect(frames).toBeVisible();
  for (const width of [1280, 1010, 820, 760]) {
    await host.setViewportSize({ width, height: 800 });
    const [left, right] = [(await bar.boundingBox())!, (await frames.boundingBox())!];
    expect(left.x).toBeGreaterThanOrEqual(0);
    expect(left.x + left.width).toBeLessThanOrEqual(right.x);
    await allPressable(bar);
  }
});

people("on a phone a shared board has a small Shared icon and room for its name", async ({ session: { host, guest } }) => {
  const shared = guest.locator("#share-button");
  for (const [code, name] of [["en", "Shared"], ["de", "Geteilt"]] as const) {
    await reloadIn(guest, code);
    for (const [width, height] of [[360, 640], [375, 812], [667, 375]] as const) {
      await guest.setViewportSize({ width, height });
      await expect(guest.getByRole("button", { name, exact: true })).toBeInViewport({ ratio: 1 });
      await expect(guest.locator("#share-label")).toBeHidden();
      expect((await shared.boundingBox())!.width).toBe(44);
    }
  }
  await guest.setViewportSize(PHONE);
  expect((await guest.locator("#board-title").boundingBox())!.width).toBeGreaterThan(64);
  await expect(live(guest)).toBeInViewport({ ratio: 1 });
  await shared.tap();
  await expect(guest.locator('#share-dialog [data-step="link"]')).toBeVisible();
  await expect(host.locator("#share-label")).toHaveText("Shared");
  await expect(host.locator("#share-label")).toBeVisible();
});

/** The frames on the board, or only the one with `id`, that the open Frames panel or the strip covers in part or that are not wholly on screen. */
const coveredFrames = (page: Page, id?: string | null): Promise<string[]> =>
  page.evaluate((only) => {
    const panels = [...document.querySelectorAll("#frames-panel:not([hidden]), #session-strip")].map((panel) => panel.getBoundingClientRect());
    return [...document.querySelectorAll<SVGElement>(".item.frame")]
      .filter((frame) => !only || frame.dataset.id === only)
      .filter((frame) => {
        const box = frame.getBoundingClientRect();
        const under = panels.some((panel) => box.right > panel.left && box.left < panel.right && box.bottom > panel.top && box.top < panel.bottom);
        return under || box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight;
      })
      .map((frame) => frame.dataset.id!);
  }, id);

people("Fit and every move to a frame keep clear of the open Frames panel and the strip", async ({ session: { host, guest } }) => {
  await guest.setViewportSize({ width: 1180, height: 820 });
  for (const page of [host, guest]) {
    await page.locator("#frames-toggle").click();
    await expect(page.locator("#frames-panel")).toBeVisible();
  }
  const fit = host.locator('[data-action="fit"]');
  await fit.click();
  await expect.poll(() => coveredFrames(host)).toEqual([]);
  await moderate(host);
  await start(await guide(host, "timer"));
  await expect(host.locator("#timer")).toBeVisible();
  await fit.click();
  await expect.poll(() => coveredFrames(host)).toEqual([]);

  const entry = host.locator("#frames-list button[data-id]").nth(2);
  const id = await entry.getAttribute("data-id");
  await entry.click();
  await expect.poll(() => coveredFrames(host, id)).toEqual([]);
  await expect(entry).toHaveAttribute("aria-current", "location");

  await host.locator("#frames-bring button").click();
  await expect(guest.locator("#toast")).toHaveText("Fay brought everyone here");
  await expect.poll(() => coveredFrames(guest, id)).toEqual([]);

  const other = await host.locator("#frames-list button[data-id]").nth(5).getAttribute("data-id");
  const writing = await guide(host, "writing");
  await writing.locator('[name="frame"]').selectOption(other!);
  await start(writing);
  await expect(guest.locator("#writing")).toBeVisible();
  await expect.poll(() => coveredFrames(guest, other)).toEqual([]);
  await host.locator("#writing-end").click();

  await copyStep(host);
  await expect.poll(() => coveredFrames(host, other)).toEqual([]);

  await host.locator("#boards-button").click();
  await host.locator('#boards-menu [data-action="new-board"]').click();
  await host.locator("#template-list button").filter({ hasText: "Brainstorm" }).click();
  await expect(host.locator("#new-dialog")).toBeHidden();
  await expect(host.locator("#frames-list li")).toHaveCount(8);
  await expect.poll(() => coveredFrames(host)).toEqual([]);
});

people("joining a board leaves room for a Frames panel that was left open", async ({ pages: { host, guest } }) => {
  const link = await share(host);
  await guest.setViewportSize({ width: 900, height: 820 });
  await visit(guest, addressOf(relay));
  await guest.locator("#frames-toggle").click();
  await expect(guest.locator("#frames-panel")).toBeVisible();
  await guest.goto("about:blank");
  await join(guest, link);
  await expect(guest.locator("#frames-panel")).toBeVisible();
  const current = guest.locator("#frames-list [aria-current]");
  await expect(current).toHaveCount(1);
  expect(await coveredFrames(guest, await current.getAttribute("data-id"))).toEqual([]);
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
  for (let i = 0; i < 11; i++) {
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
  await expect(boardList.locator('[role="menuitemradio"]')).toHaveCount(12);
  expect(await boardList.evaluate((list) => list.scrollHeight > list.clientHeight)).toBe(true);
  await boardList.locator('[role="menuitemradio"]').last().scrollIntoViewIfNeeded();
  await expect(boardList.locator('[role="menuitemradio"]').last()).toBeInViewport({ ratio: 1 });
  await page.locator('#boards-menu [data-action="new-board"]').scrollIntoViewIfNeeded();
  await expect(page.locator('#boards-menu [data-action="new-board"]')).toBeInViewport({ ratio: 1 });
  await context.close();
});

const PHONES = [[360, 640], [375, 667], [375, 812]] as const;
const SIDEWAYS = [[667, 375], [734, 331], [568, 264]] as const;
const TABLETS = [[820, 1180], [1180, 820]] as const;

for (const language of ["en", "de"]) {
  for (const [device, sizes] of [["phones", PHONES], ["phones held sideways", SIDEWAYS], ["tablets", TABLETS]] as const) {
    people(`private writing and the timer cover no control of a selected note on ${device}, in ${language}`, async ({ session: { host, guest } }) => {
      await startPrivateWriting(host);
      await expect(guest.locator("#writing")).toBeVisible();
      await reloadIn(guest, language);
      await expect(guest.locator("#writing")).toBeVisible();
      for (const [width, height] of sizes) {
        await guest.setViewportSize({ width, height });
        await test.step(`${width} × ${height}`, async () => {
          await addNote(guest, { x: width / 2, y: height * 0.6 }, "A note");
          const bar = guest.locator(".contextbar");
          await expect(bar).toBeVisible();
          await allPressable(bar);
          await allPressable(guest.locator(".toolbar"));
          await allPressable(guest.locator(".zoombar"));
          await expect(guest.locator("#session-strip")).toBeInViewport({ ratio: 1 });
          if (Math.min(width, height) < 500) expect((await bar.boundingBox())!.height, "one row").toBeLessThanOrEqual(62);
          if (await guest.locator("#bar-color").isVisible()) {
            await guest.locator("#bar-color").tap();
            await allPressable(bar.locator(".swatches").first());
            await guest.locator("#bar-color").tap();
          }
          await guest.locator('.contextbar [data-action="delete"]').tap();
          await expect(bar).toBeHidden();
        });
      }
    });
  }
}

people("a finger votes with large buttons, one item's − and + at a time", async ({ session: { host, guest } }) => {
  await addNote(guest, { x: 200, y: 330 }, "Pairing");
  await addNote(guest, { x: 200, y: 560 }, "Demos");
  await expect(host.getByText("Demos")).toBeAttached();
  await startVoting(host, 2);
  const left = guest.locator("#votes-left-text");
  await expect(left).toHaveText("2 votes left");
  await expect(guest.locator("#votes-dots .used")).toHaveCount(0);

  const idOf = (text: string): Promise<string | null> => guest.locator(".item.sticky", { hasText: text }).getAttribute("data-id");
  const [pairing, demos] = [await idOf("Pairing"), await idOf("Demos")];
  const part = (id: string | null, name: "add" | "remove" | "open"): Locator => guest.locator(`[data-vote-${name}="${id}"]`);
  const size = (await part(pairing, "add").boundingBox())!;
  expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44);

  await part(pairing, "add").tap();
  await expect(left).toHaveText("1 vote left");
  await expect(part(pairing, "remove")).toBeVisible();
  await part(demos, "add").tap();
  await expect(left).toHaveText("All votes used");
  await expect(guest.locator("#votes-dots .used")).toHaveCount(2);
  await expect(part(pairing, "remove")).toHaveCount(0);
  await expect(part(pairing, "open")).toHaveText("1");
  await expect(guest.locator(".vote-remove")).toHaveCount(1);

  await part(pairing, "open").tap();
  await expect(left).toHaveText("All votes used");
  await part(pairing, "remove").tap();
  await expect(left).toHaveText("1 vote left");
  await expect(part(pairing, "add")).toBeVisible();
});

people("a phone opens the Frames panel beside the tools, and scrolls it to its end", async ({ session: { host, guest } }) => {
  await startVoting(host, 3);
  const frames = guest.locator("#frames-panel");
  const button = framesButton(guest);
  await expect(guest.locator("#votes-left")).toBeVisible();
  for (const [width, height] of [[360, 640], [375, 812], [667, 375], [568, 264]] as const) {
    await guest.setViewportSize({ width, height });
    await test.step(`${width} × ${height}`, async () => {
      await button.tap();
      await expect(frames).toBeVisible();
      await allPressable(frames);
      await allPressable(guest.locator(".panel-rail"));
      await frames.locator("[data-close-panel]").tap();
      await expect(frames).toBeHidden();
    });
  }
  await guest.setViewportSize(PHONE);
  await button.tap();
  await guest.locator("#frames-list button[data-id]").first().tap();
  await expect(frames).toBeHidden();

  await addNote(guest, { x: 200, y: 500 }, "Selected");
  await expect(guest.locator(".contextbar")).toBeVisible();
  await button.tap();
  await expect(guest.locator(".contextbar")).toBeHidden();
  await expect(frames).toBeVisible();
});

/** Every part of the strip that shows is whole, and all are in one row. Systems differ in their font, so test with a wide one. */
async function oneRow(page: Page, moment: string): Promise<void> {
  const strip = page.locator("#session-strip");
  await expect(strip).toBeInViewport({ ratio: 1 });
  expect.soft((await strip.boundingBox())!.height, moment).toBeLessThanOrEqual(52);
  const cut = await strip.evaluate((el) => [...el.querySelectorAll<HTMLElement>("span, button")].filter((part) => part.offsetParent && part.scrollWidth > part.clientWidth + 1 && getComputedStyle(part).display !== "inline").map((part) => part.textContent));
  expect.soft(cut, moment).toEqual([]);
}

for (const language of ["en", "de"]) {
  people(`the strip is one row for a moderator on a tablet or desktop and a participant on a phone, in ${language}`, async ({ session: { host, guest } }) => {
    for (const page of [host, guest]) {
      await reloadIn(page, language);
      await expect(live(page)).toBeAttached();
      await page.evaluate(() => (document.body.style.fontFamily = "Verdana, 'DejaVu Sans', sans-serif"));
    }
    const fits = async (moment: string): Promise<void> => {
      for (const [width, height] of [[834, 1194], [1194, 834], [1201, 800], [1440, 900]] as const) {
        await host.setViewportSize({ width, height });
        await oneRow(host, `${moment}, moderator, ${width}`);
      }
      await oneRow(guest, `${moment}, participant`);
    };
    await startVoting(host, 5);
    await start(await guide(host, "timer"));
    await expect(guest.locator("#timer")).toBeVisible();
    await fits("timer and vote");
    await host.locator("#voting-end").click();
    await expect(guest.locator("#ranking-button")).toBeVisible();
    await fits("timer and ended vote");
    await start(await guide(host, "writing"));
    await expect(guest.locator("#writing")).toBeVisible();
    await expect(host.locator("#vote")).toBeHidden();
    await fits("private writing with a limit");
  });
}
