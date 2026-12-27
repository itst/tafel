import { expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { startRelay, type Relay } from "../../test/relay";

/**
 * The guide's screenshots, taken from the bundled app against a local relay, in every language the guide has. Each
 * one is saved as `guide/public/shots/<language>/<name>.jpg` and embedded by the pages under that name; run
 * `npm run screenshots` after a change to what they show.
 */

const OUT = resolve(import.meta.dirname, "../public/shots");
const VIEWPORT = { width: 1280, height: 800 };
const TEMPLATES = [
  "check-in",
  "brainstorm",
  "retrospective",
  "lean-coffee",
  "impact-effort",
  "now-next-later",
  "journey-map",
  "root-cause",
  "pre-mortem",
  "decision",
  "stakeholder-map",
];

type Language = "en" | "de";

/** The demo board's words in each language. */
const WORDS = {
  en: {
    board: "Team offsite",
    title: "Team offsite",
    ideas: "Ideas",
    flow: "How we decide",
    notes: ["Shorter meetings", "Shared notes", "Fewer tools", "Walk and talk"],
    start: "Start",
    collect: "Collect ideas",
    enough: "Enough ideas?",
    vote: "Dot voting",
    done: "Done",
    yes: "yes",
    no: "no",
    turned: "Walk and talk",
    fonts: ["Standard", "Serif", "Handwriting", "Mono"],
    outlines: ["Thick", "Dashed", "None"],
    host: "Fay",
    guest: "Pat",
    phrase: "cactus-lantern-velvet-banjo",
  },
  de: {
    board: "Team-Offsite",
    title: "Team-Offsite",
    ideas: "Ideen",
    flow: "So entscheiden wir",
    notes: ["Kürzere Meetings", "Gemeinsame Notizen", "Weniger Tools", "Gehen und reden"],
    start: "Start",
    collect: "Ideen sammeln",
    enough: "Genug Ideen?",
    vote: "Punktabstimmung",
    done: "Fertig",
    yes: "ja",
    no: "nein",
    turned: "Gehen und reden",
    fonts: ["Standard", "Serif", "Handschrift", "Mono"],
    outlines: ["Dick", "Gestrichelt", "Keine"],
    host: "Fay",
    guest: "Pat",
    phrase: "kaktus-laterne-pinsel-insel",
  },
} as const;

/** A small board with what most shots need: a frame of notes, and a flow of shapes joined by arrows. */
function demoBoard(language: Language): object {
  const w = WORDS[language];
  const note = (n: number, x: number, y: number, color: string) => ({ id: `note-${n}`, kind: "sticky", x, y, w: 160, h: 160, text: w.notes[n], color, fontSize: 18 });
  const shape = (id: string, shape: string, x: number, y: number, text: string, color: string) => ({ id, kind: "shape", shape, x, y, w: 170, h: 80, text, color, fontSize: 18 });
  const arrow = (id: string, from: string, to: string, label?: string) => ({ id, kind: "connector", from, to, color: "#757575", route: "angled", ...(label ? { label } : {}) });
  return {
    format: "tafel",
    version: 1,
    name: w.board,
    items: [
      { id: "title", kind: "text", x: 0, y: -110, w: 900, h: 60, text: w.title, color: "#212121", fontSize: 40 },
      { id: "ideas", kind: "frame", x: 0, y: 0, w: 420, h: 460, text: w.ideas, color: "#fff8e1", fillOpacity: 1 },
      note(0, 30, 40, "#fff176"),
      note(1, 230, 40, "#90caf9"),
      note(2, 30, 240, "#a5d6a7"),
      note(3, 230, 240, "#f48fb1"),
      { id: "flow", kind: "frame", x: 500, y: 0, w: 560, h: 460, text: w.flow, color: "#eceff1", fillOpacity: 1 },
      shape("start", "ellipse", 530, 40, w.start, "#a5d6a7"),
      shape("collect", "rect", 530, 190, w.collect, "#90caf9"),
      shape("enough", "diamond", 530, 340, w.enough, "#ffcc80"),
      shape("vote", "rect", 860, 340, w.vote, "#90caf9"),
      shape("done", "ellipse", 860, 190, w.done, "#a5d6a7"),
      arrow("a1", "start", "collect"),
      arrow("a2", "collect", "enough"),
      arrow("a3", "enough", "vote", w.yes),
      arrow("a4", "enough", "collect", w.no),
      arrow("a5", "vote", "done"),
    ],
  };
}

/** A board of a few items for a picture of one panel of the bar, small enough to be shown at full size below it. */
const smallBoard = (name: string, items: object[]): object => ({ format: "tafel", version: 1, name, items });

/** One note that is turned a little. */
const turnedBoard = (language: Language): object =>
  smallBoard("Turned", [{ id: "turned", kind: "sticky", x: 0, y: 0, w: 160, h: 160, text: WORDS[language].turned, color: "#90caf9", fontSize: 20, angle: 15 }]);

/** Four notes, each in the font its text names. */
function fontsBoard(language: Language): object {
  const looks = [{}, { typeface: "serif" }, { typeface: "hand" }, { font: "mono" }];
  const colors = ["#fff176", "#90caf9", "#a5d6a7", "#f48fb1"];
  return smallBoard(
    "Fonts",
    looks.map((look, i) => ({ id: `font-${i}`, kind: "sticky", x: (i % 2) * 180, y: Math.floor(i / 2) * 120, w: 160, h: 100, text: WORDS[language].fonts[i], color: colors[i], fontSize: 22, ...look })),
  );
}

/** Three shapes: a thick outline in a color, a dashed one, and none. */
function outlinesBoard(language: Language): object {
  const looks = [{ lineWidth: 6, lineColor: "#1565c0" }, { lineWidth: 3, lineStyle: "dashed", lineColor: "#c62828" }, { lineWidth: 0 }];
  const colors = ["#90caf9", "#ffcc80", "#a5d6a7"];
  return smallBoard(
    "Outlines",
    looks.map((look, i) => ({ id: `outline-${i}`, kind: "shape", shape: ["rect", "ellipse", "rect"][i], x: i * 170, y: 0, w: 150, h: 90, text: WORDS[language].outlines[i], color: colors[i], fontSize: 18, ...look })),
  );
}

let relay: Relay;
let base: string;

test.beforeAll(async () => {
  relay = await startRelay({ server: resolve(import.meta.dirname, "../../dist/server.js") });
  base = `http://127.0.0.1:${relay.port}/`;
});

test.afterAll(async () => {
  await relay.stop();
});

/** A fresh browser profile in `language`, as on someone's first visit. */
async function newPage(browser: Browser, language: Language): Promise<Page> {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 2, locale: language === "de" ? "de-DE" : "en-US" });
  await context.addInitScript((code) => localStorage.setItem("tafel:language", code), language);
  const page = await context.newPage();
  await page.goto(base);
  await expect(page.locator("#help-button")).toBeVisible();
  return page;
}

/** Waits for the page to settle, then saves the whole view, or the area around `around` with some margin. */
async function shoot(page: Page, language: Language, name: string, around?: Locator[]): Promise<void> {
  await page.mouse.move(VIEWPORT.width - 2, VIEWPORT.height / 2);
  await page.waitForTimeout(400);
  const path = `${OUT}/${language}/${name}.jpg`;
  if (!around) {
    await page.screenshot({ path, type: "jpeg", quality: 82, animations: "disabled" });
    return;
  }
  const boxes = await Promise.all(around.map(async (locator) => (await locator.boundingBox())!));
  const margin = 16;
  const left = Math.max(0, Math.min(...boxes.map((b) => b.x)) - margin);
  const top = Math.max(0, Math.min(...boxes.map((b) => b.y)) - margin);
  const right = Math.min(VIEWPORT.width, Math.max(...boxes.map((b) => b.x + b.width)) + margin);
  const bottom = Math.min(VIEWPORT.height, Math.max(...boxes.map((b) => b.y + b.height)) + margin);
  await page.screenshot({ path, type: "jpeg", quality: 82, animations: "disabled", clip: { x: left, y: top, width: right - left, height: bottom - top } });
}

/** Scrolls the board until `items` start a little below `panel`. */
async function panBelow(page: Page, panel: Locator, items: Locator[]): Promise<void> {
  const tops = await Promise.all(items.map(async (locator) => (await locator.boundingBox())!.y));
  const { y, height } = (await panel.boundingBox())!;
  await page.mouse.move(VIEWPORT.width - 100, VIEWPORT.height / 2);
  await page.mouse.wheel(0, Math.min(...tops) - (y + height + 24));
  await page.waitForTimeout(200);
}

const item = (page: Page, id: string): Locator => page.locator(`svg.canvas g.item[data-id="${id}"]`).first();

/** Clicks a point on a connector's line, where a click selects it. */
async function clickConnector(page: Page, id: string): Promise<void> {
  const point = await page.evaluate((connectorId) => {
    const path = document.querySelector<SVGPathElement>(`g.item.connector[data-id="${connectorId}"] path`)!;
    const at = path.getPointAtLength(path.getTotalLength() * 0.3);
    const screen = new DOMPoint(at.x, at.y).matrixTransform(path.getScreenCTM()!);
    return { x: screen.x, y: screen.y };
  }, id);
  await page.mouse.click(point.x, point.y);
}

async function importBoard(page: Page, board: object, file: string): Promise<void> {
  await page.locator("#import-input").setInputFiles({ name: file, mimeType: "application/json", buffer: Buffer.from(JSON.stringify(board)) });
  await expect(page.locator("#board-title")).toContainText((board as { name: string }).name);
}

/** Closes any menu or picker and clears the selection, with the select tool, so the click adds nothing. */
async function closeMenus(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await page.locator('.toolbar [data-tool="select"]').click();
  await page.mouse.click(VIEWPORT.width - 40, VIEWPORT.height - 120);
}

for (const language of ["en", "de"] as const) {
  test(`screenshots of the bar's panels in ${language}`, async ({ browser }) => {
    await mkdir(`${OUT}/${language}`, { recursive: true });
    const page = await newPage(browser, language);
    for (const { name, board, selected, toggle, panel } of [
      { name: "rotate", board: turnedBoard(language), selected: "turned", toggle: "#bar-more", panel: ".bar-menu" },
      { name: "fonts", board: fontsBoard(language), selected: "font-2", toggle: "#font-toggle", panel: ".font-panel" },
      { name: "outline", board: outlinesBoard(language), selected: "outline-1", toggle: "#outline-toggle", panel: ".outline-panel" },
    ]) {
      await importBoard(page, board, `${name}.tafel.json`);
      await item(page, selected).click();
      await page.locator("#zoom-label").click();
      await page.locator(toggle).click();
      await expect(page.locator(panel)).toBeVisible();
      const items = [...(await page.locator("svg.canvas g.item").all()), page.locator('circle[data-handle="rotate"]').last()];
      await panBelow(page, page.locator(panel), items);
      await shoot(page, language, name, [page.locator(toggle), page.locator(panel), ...items]);
    }
    await page.context().close();
  });

  test(`screenshots in ${language}`, async ({ browser }) => {
    await mkdir(`${OUT}/${language}`, { recursive: true });
    const w = WORDS[language];
    const host = await newPage(browser, language);

    await test.step("the welcome board", async () => {
      await shoot(host, language, "welcome");
    });

    await test.step("the demo board", async () => {
      await importBoard(host, demoBoard(language), "demo.tafel.json");

      await item(host, "note-1").click();
      await expect(host.locator(".contextbar")).toBeVisible();
      await shoot(host, language, "overview");

      await item(host, "note-0").click();
      await item(host, "note-1").click({ modifiers: ["Shift"] });
      await item(host, "note-2").click({ modifiers: ["Shift"] });
      await host.locator("#arrange-toggle").click();
      await expect(host.locator(".arrange-panel")).toBeVisible();
      await shoot(host, language, "arrange");
      await closeMenus(host);

      await clickConnector(host, "a3");
      await expect(host.locator(".connector-route")).toBeVisible();
      await shoot(host, language, "arrows");
      await closeMenus(host);

      await host.locator("#shape-tool-button").click();
      const picker = host.locator("#shape-tool-picker");
      await expect(picker).toBeVisible();
      await shoot(host, language, "shapes", [host.locator(".toolbar"), picker]);
      await closeMenus(host);

      await host.locator("#frames-toggle").click();
      await expect(host.locator("#frames-panel")).toBeVisible();
      await shoot(host, language, "frames");
      await host.locator("#frames-toggle").click();

      await host.locator("#help-button").click();
      await expect(host.locator("#help-menu")).toBeVisible();
      await shoot(host, language, "help-menu", [host.locator("#share-button"), host.locator("#help-button"), host.locator("#help-menu")]);
      await closeMenus(host);

      await host.locator("#boards-button").click();
      await expect(host.locator("#boards-menu")).toBeVisible();
      await host.locator('#boards-menu [data-action="new-board"]').click();
      const newDialog = host.locator("#new-dialog");
      await expect(newDialog).toBeVisible();
      await shoot(host, language, "new-board", [newDialog]);
      await newDialog.locator('button[value="cancel"]').click();
    });

    await test.step("sharing, joining, timer and voting", async () => {
      await host.locator("#share-button").click();
      const setup = host.locator('#share-dialog [data-step="setup"]');
      await setup.locator('[name="name"]').fill(w.host);
      await expect(setup.locator('[name="password"]')).not.toHaveValue("");
      await setup.locator('[name="password"]').fill(w.phrase);
      await host.locator("#share-phrase-hint").evaluate((hint) => ((hint as HTMLElement).hidden = false));
      await shoot(host, language, "share", [host.locator("#share-dialog")]);
      await setup.locator('button[value="share"]').click();
      const linkField = host.locator('#share-dialog [name="link"]');
      await expect(linkField).toBeVisible();
      await expect(host.locator('#share-dialog [name="shared-password"]')).toHaveValue(w.phrase);
      await shoot(host, language, "share-link", [host.locator("#share-dialog")]);
      const link = await linkField.inputValue();
      await host.locator('#share-dialog button[value="done"]').click();
      await expect(host.locator('#sync-status[data-status="online"]')).toBeAttached();

      const guest = await newPage(browser, language);
      await guest.goto(link);
      const join = guest.locator("#join-dialog");
      await expect(join).toBeVisible();
      await join.locator('[name="name"]').fill(w.guest);
      await join.locator('[name="password"]').fill(w.phrase);
      await shoot(guest, language, "join", [join]);
      await join.locator('button[value="join"]').click();
      await expect(guest.locator('#sync-status[data-status="online"]')).toBeAttached();

      await host.locator("#moderation-button").click();
      const start = async (activity: "timer" | "writing" | "vote"): Promise<Locator> => {
        await host.locator("#guide-button").click();
        await host.locator(`#start-${activity}`).click();
        const dialog = host.locator(`#${activity}-dialog`);
        await expect(dialog).toBeVisible();
        return dialog;
      };
      const timer = await start("timer");
      await shoot(host, language, "timer", [timer]);
      await timer.locator('button[value="cancel"]').click();

      const writing = await start("writing");
      await shoot(host, language, "private-writing", [writing]);
      await writing.locator('button[value="cancel"]').click();

      const vote = await start("vote");
      await vote.locator('[name="scope"]').selectOption("");
      await shoot(host, language, "start-voting", [vote]);
      await vote.locator('button[value="start"]').click();

      for (const [page, ids] of [
        [guest, ["note-1", "note-1", "note-3"]],
        [host, ["note-1", "note-2", "note-3"]],
      ] as const) {
        await expect(page.locator(".vote-add").first()).toBeAttached();
        for (const id of ids) await page.locator(`.vote-add[data-vote-add="${id}"]`).click();
      }
      await host.locator("#voting-end").click();
      await host.locator("#ranking-button").click();
      await expect(host.locator("#ranking .ranked li").first()).toBeVisible();
      await shoot(host, language, "voting-results");
      await host.locator("#ranking-close").click();
      await guest.context().close();
    });

    await test.step("the Boards menu with a shared and a local board", async () => {
      await host.locator("#boards-button").click();
      await expect(host.locator("#board-list .shared-mark[role=img]")).toHaveCount(1);
      await shoot(host, language, "boards-menu", [host.locator("#boards-button"), host.locator("#boards-menu")]);
      await closeMenus(host);
    });

    await test.step("the templates", async () => {
      for (const [index, name] of TEMPLATES.entries()) {
        await host.locator("#boards-button").click();
        await host.locator('#boards-menu [data-action="new-board"]').click();
        await host.locator("#template-list button").nth(index + 1).click();
        await expect(host.locator("#new-dialog")).toBeHidden();
        await shoot(host, language, `template-${name}`);
      }
    });

    await host.context().close();
  });
}
