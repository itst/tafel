import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../test/relay";
import { addressOf, visit } from "./board";

/**
 * Formatting text with the browser's own editing commands, which unit tests cannot run and which differ between
 * engines. What a label shows after Escape is drawn from the stored item, so the checks read that.
 */
const MOD = process.platform === "darwin" ? "Meta" : "Control";
const BOLD = `${MOD}+b`;
const ITALIC = `${MOD}+i`;
const STRIKE = `${MOD}+Shift+x`;
const UNDO = `${MOD}+z`;
const PASSWORD = "a workshop password";

let relay: Relay;
test.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../dist/server.js") });
});
test.afterAll(async () => {
  await relay.stop();
});

const label = (page: Page) => page.locator(".sticky .label").last();

/** Selects characters `from` to `to` of the label being edited, counted over its text nodes. */
async function select(page: Page, from: number, to = from): Promise<void> {
  await page.evaluate(
    ([start, end]) => {
      const range = document.createRange();
      const texts = document.createTreeWalker(document.activeElement!, NodeFilter.SHOW_TEXT);
      let at = 0;
      let started = false;
      for (let node = texts.nextNode() as Text | null; node; node = texts.nextNode() as Text | null) {
        if (!started && start <= at + node.length) {
          range.setStart(node, start - at);
          started = true;
        }
        if (end <= at + node.length) {
          range.setEnd(node, end - at);
          break;
        }
        at += node.length;
      }
      getSelection()!.removeAllRanges();
      getSelection()!.addRange(range);
    },
    [from, to],
  );
}

/** A new board with a note reading "Ship it on Friday", which is being edited; `bold` sets its last word in bold. */
async function openNote(page: Page, bold = false): Promise<void> {
  await visit(page, addressOf(relay));
  await page.locator("#boards-button").click();
  await page.locator('#boards-menu [data-action="new-board"]').click();
  await page.locator('#new-dialog button[value="blank"]').click();
  await page.keyboard.press("Escape");
  await page.locator('[data-tool="sticky"]').click();
  await page.mouse.click(640, 400);
  await page.keyboard.type("Ship it on Friday");
  if (!bold) return;
  await select(page, 11, 17);
  await page.keyboard.press(BOLD);
}

async function expectStored(page: Page, html: string): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page.locator("[contenteditable]")).toHaveCount(0);
  expect(await label(page).innerHTML()).toBe(html);
}

/** Pastes as if from another app. Not with a `ClipboardEvent`, whose data Firefox hides from the page. */
const paste = (page: Page, text: string, html = ""): Promise<void> =>
  page.evaluate(
    ([plain, rich]) => {
      const clipboardData = { files: [], items: [], getData: (type: string) => (type === "text/plain" ? plain : type === "text/html" ? rich : "") };
      const event = Object.defineProperty(new Event("paste", { bubbles: true, cancelable: true }), "clipboardData", { value: clipboardData });
      document.activeElement!.dispatchEvent(event);
    },
    [text, html],
  );

test("formats words by key and by button", async ({ page }) => {
  await openNote(page);
  await select(page, 11, 17);
  await page.keyboard.press(BOLD);
  await expect(page.locator('[data-format="bold"]')).toHaveAttribute("aria-pressed", "true");
  await select(page, 8, 14);
  await page.locator('[data-format="italic"]').click();
  await select(page, 0, 4);
  await page.keyboard.press(STRIKE);
  await expect(page.locator('[data-format="bold"]')).toHaveAttribute("aria-pressed", "false");
  await expectStored(page, "<s>Ship</s> it <i>on </i><b><i>Fri</i></b><b>day</b>");
});

test("takes a format off part of a word, and types on in the format before the cursor", async ({ page }) => {
  await openNote(page, true);
  await select(page, 14, 17);
  await page.keyboard.press(BOLD);
  await expectStored(page, "Ship it on <b>Fri</b>day");
  await page.keyboard.press("Enter");
  await select(page, 14);
  await page.keyboard.type("!");
  await expectStored(page, "Ship it on <b>Fri!</b>day");
});

test("undoes and redoes formatting while editing, and the whole edit in one step after it", async ({ page }) => {
  await openNote(page);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Enter");
  await select(page, 11, 17);
  await page.keyboard.press(BOLD);
  await page.keyboard.press(UNDO);
  expect(await label(page).locator("b").count()).toBe(0);
  await page.keyboard.press(`${MOD}+Shift+z`);
  await page.keyboard.press(ITALIC);
  await expectStored(page, "Ship it on <b><i>Friday</i></b>");
  await page.keyboard.press(UNDO);
  expect(await label(page).innerHTML()).toBe("Ship it on Friday");
});

test("keeps line breaks, an empty last line included, through several edits", async ({ page }) => {
  await openNote(page, true);
  await select(page, 14);
  await page.keyboard.press("Enter");
  await expectStored(page, "Ship it on <b>Fri\nday</b>");
  await page.keyboard.press("Enter");
  await select(page, 18);
  await page.keyboard.press("Enter");
  const height = (): Promise<number> => label(page).evaluate((element) => element.getBoundingClientRect().height);
  const edited = await height();
  await expectStored(page, "Ship it on <b>Fri\nday\n</b><br>");
  expect(await height()).toBe(edited);
  await page.keyboard.press("Enter");
  await expectStored(page, "Ship it on <b>Fri\nday\n</b><br>");
});

test("pasted text keeps its own formats and nothing else", async ({ page }) => {
  await openNote(page, true);
  await select(page, 14);
  await paste(page, "a b", "<h1 style='color:red'>a <em>b</em></h1><script>document.title = 'run'</script>");
  await expectStored(page, "Ship it on <b>Fri</b>a <i>b</i><b>day</b>");

  await openNote(page, true);
  await page.keyboard.press(`${MOD}+a`);
  await paste(page, "one\n\ntwo\n", "<p>one</p><p><s>two</s></p>");
  await expectStored(page, "one\n\n<s>two</s>\n<br>");
});

test("text pasted without formats takes those at the cursor", async ({ page }) => {
  await openNote(page, true);
  await select(page, 14);
  await paste(page, "<i>1</i>\n2");
  await expectStored(page, "Ship it on <b>Fri&lt;i&gt;1&lt;/i&gt;\n2day</b>");
});

test("typing goes on after a pasted line break", async ({ page }) => {
  await openNote(page, true);
  await select(page, 14);
  await paste(page, "a\nb\n", "<p><i>a</i></p><p>b</p>");
  await page.keyboard.type("!");
  await page.keyboard.press("Escape");
  expect(await label(page).evaluate((element) => element.textContent)).toBe("Ship it on Fria\nb\n!day");
});

test("text with very many formats is pasted plain, and quickly", async ({ page }) => {
  await openNote(page);
  await select(page, 17);
  const started = Date.now();
  await paste(page, "ab".repeat(1000), "<b>a</b>b".repeat(1000));
  expect(Date.now() - started).toBeLessThan(3000);
  await expectStored(page, `Ship it on Friday${"ab".repeat(1000)}`);
});

test("one undo removes pasted text", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "Playwright's WebKit undoes separate edits as one");
  await openNote(page, true);
  await select(page, 14);
  await paste(page, "1\n2");
  await page.keyboard.press(UNDO);
  await expectStored(page, "Ship it on <b>Friday</b>");
});

test("text copied from a note and pasted into it keeps its formats", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "only headless Chromium has a clipboard of its own");
  await openNote(page, true);
  await select(page, 8, 14);
  await page.keyboard.press(`${MOD}+c`);
  await select(page, 0);
  await page.keyboard.press(`${MOD}+v`);
  await expectStored(page, "on <b>Fri</b>Ship it on <b>Friday</b>");
});

test("text copied from a web page keeps its formats around an image", async ({ page, context, browserName }) => {
  test.skip(browserName !== "chromium", "only headless Chromium has a clipboard of its own");
  const source = await context.newPage();
  await source.setContent("<h2>Kites</h2><p>Some <img alt='A red kite' src='data:image/gif;base64,R0lGODlhAQABAAAAACw='> <b>sunny</b> days</p>");
  await source.keyboard.press(`${MOD}+a`);
  await source.keyboard.press(`${MOD}+c`);
  await openNote(page);
  await page.keyboard.press(`${MOD}+a`);
  await page.keyboard.press(`${MOD}+v`);
  await page.keyboard.press("Escape");
  await expect(label(page)).toContainText("A red kite");
  await expect(label(page).locator("b")).toHaveText("sunny");
});

test("text from Pages keeps its line through, on the board and in a note", async ({ page }) => {
  const html = '<style type="text/css">span.s1 {text-decoration: line-through}</style><p class="p1"><span class="s1">one</span> <span class="s1">two</span></p>';
  await openNote(page);
  await select(page, 0, 10);
  await paste(page, "one two", html);
  await expectStored(page, "<s>one</s> <s>two</s> Friday");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await paste(page, "one two", html);
  await expect(page.locator(".sticky .label")).toHaveCount(2);
  expect(await label(page).innerHTML()).toBe("<s>one</s> <s>two</s>");
});

test("text pasted onto the board becomes a note with its formats, by key and by button", async ({ page }) => {
  await openNote(page);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await paste(page, "one two", "<p>one <b>two</b></p>");
  await expect(page.locator(".sticky .label")).toHaveCount(2);
  expect(await label(page).innerHTML()).toBe("one <b>two</b>");
  await page.evaluate(() => {
    const blob = (type: string, text: string): [string, Blob] => [type, new Blob([text], { type })];
    const blobs = new Map([blob("text/plain", "three four"), blob("text/html", "<i>three</i> four")]);
    const item = { types: [...blobs.keys()], getType: async (type: string) => blobs.get(type)! };
    Object.defineProperty(navigator, "clipboard", { value: { read: async () => [item] } });
  });
  await page.locator('[data-action="paste"]').dispatchEvent("click");
  await expect(page.locator(".sticky .label")).toHaveCount(3);
  expect(await label(page).innerHTML()).toBe("<i>three</i> four");
});

test("shows formats to others, and formats whole notes", async ({ browser }) => {
  const [host, guest] = await Promise.all([browser.newContext(), browser.newContext()].map(async (context) => (await context).newPage()));
  await openNote(host, true);
  await host.keyboard.press("Escape");
  await host.locator("#share-button").click();
  const setup = host.locator('#share-dialog [data-step="setup"]');
  await setup.locator('[name="name"]').fill("Fay");
  await setup.locator('[name="password"]').fill(PASSWORD);
  await setup.locator('button[value="share"]').click();
  await expect(host.locator('#share-dialog [name="link"]')).toHaveValue(/#board=/);
  const link = await host.locator('#share-dialog [name="link"]').inputValue();
  await host.locator('#share-dialog button[value="done"]').click();
  await visit(guest, link);
  await guest.locator('#join-dialog [name="name"]').fill("Pat");
  await guest.locator('#join-dialog [name="password"]').fill(PASSWORD);
  await guest.locator('#join-dialog button[value="join"]').click();
  await expect(label(guest).locator("b")).toHaveText("Friday");
  await label(host).click();
  await host.locator('[data-format="strike"]').click();
  await expect(label(guest).locator("s")).toHaveText(["Ship it on ", "Friday"]);
  await host.context().close();
  await guest.context().close();
});
