/** @vitest-environment happy-dom */
import { describe, expect, it } from "vitest";
import { frameItems, frameOutline } from "./frameIndex";
import { LANGUAGES } from "../i18n";
import { DEFAULT_SIZES, FRAME_TITLE_HEIGHT, isBoxItem, type Box, type BoxItem } from "./model";
import { isValidItem } from "./sanitize";
import { describeTemplate, templates, templatesFor, translatedTemplates, welcome } from "./templates";

type RawItem = { id?: unknown; kind?: unknown };

const files = import.meta.glob<{ items?: RawItem[] }>(["../../templates/*.tafel.json", "../../templates/*/*.tafel.json"], { eager: true, import: "default" });
const rawItems = (file: string, folder = ""): RawItem[] => files[`../../templates/${folder}${file}.tafel.json`].items ?? [];
const shape = (items: RawItem[]): string[] => items.map((item) => `${String(item.kind)} ${String(item.id)}`);

const english = templatesFor("en");
const listed = (list: { file: string; name: string }[]): string[] => list.map((template) => `${template.file}: ${template.name}`);
const perLanguage = [...translatedTemplates].flatMap(([language, own]) => templatesFor(language).map((template) => [language, template.file, template, own.includes(template.file)] as const));

/** The frames each template has the whole group write notes into, by their place among its frames. */
const COLLECTING: Record<string, number[]> = {
  "01-check-in": [1, 2],
  "02-brainstorm": [1, 2],
  "03-retrospective": [1, 2, 3],
  "04-lean-coffee": [0, 2, 3, 4],
  "05-impact-effort": [0],
  "06-now-next-later": [0, 1, 2],
  "07-journey-map": [0, 1, 2],
  "08-root-cause": [0, 2],
  "09-pre-mortem": [0],
  "10-decision": [1, 2],
  "11-stakeholder-map": [0],
};
const NOTES_FOR_NINE_PEOPLE = 18;
const NOTE_GAP = 20;

const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** How many notes of the default size fit into `frame` side by side, beside what the template has in it. */
function freeNotes(frame: Box, items: BoxItem[]): number {
  const { w, h } = DEFAULT_SIZES.sticky;
  const taken = items.filter((item) => item.kind !== "frame" && overlap(item, frame)).map(({ x, y, w, h }): Box => ({ x, y, w, h }));
  let count = 0;
  for (let y = frame.y + NOTE_GAP; y + h <= frame.y + frame.h; y += NOTE_GAP) {
    for (let x = frame.x + NOTE_GAP; x + w <= frame.x + frame.w; x += NOTE_GAP) {
      const note = { x, y, w, h };
      if (taken.some((box) => overlap(box, note))) continue;
      taken.push({ x, y, w: w + NOTE_GAP, h: h + NOTE_GAP });
      count += 1;
    }
  }
  return count;
}

describe("templates", () => {
  it("offers the welcome board and the workshop templates", () => {
    expect(templates.length).toBeGreaterThan(5);
    expect(welcome.file).toBe("00-welcome");
  });

  it("offers the English ones on a page in English", () => {
    expect(listed(templates)).toEqual(listed(english));
  });

  it.each(english.map((template) => [template.file, template] as const))("%s loads whole: every item survives validation", async (file, template) => {
    const board = await template.load();
    expect(board.name).toBe(template.name);
    expect(board.items).toHaveLength(rawItems(file).length);
    expect(board.items.length).toBeGreaterThan(0);
    expect(board.items.every(isValidItem)).toBe(true);
    expect(new Set(board.items.map((item) => item.id)).size).toBe(board.items.length);
    expect(frameItems(board.items).length).toBeGreaterThan(0);
  });
});

describe("what the picker says about a template", () => {
  const all = [...english.map((template) => ["en", template.file, template] as const), ...perLanguage.map(([language, file, template]) => [language, file, template] as const)];

  it.each(all)("%s/%s has a description, and minutes unless it is the welcome board", (_, file, template) => {
    expect(template.description).toMatch(/^[^\d]{15,130}\.$/);
    if (file === welcome.file) expect(template.minutes).toBeUndefined();
    else expect(template.minutes).toMatch(/^\d+(–\d+)?$/);
  });

  it("takes as long in every language", () => {
    for (const [, file, template] of all) expect(template.minutes).toBe(english.find((source) => source.file === file)!.minutes);
  });

  it("reads one duration, a range or none, and copes with a board without that line", () => {
    const board = (text: string) => ({ items: [{ kind: "text", text: "Title" }, { kind: "frame", text: "1" }, { kind: "text", text }] });
    expect(describeTemplate(board("Sort ideas. About 30 minutes."))).toEqual({ description: "Sort ideas.", minutes: "30" });
    expect(describeTemplate(board("Eine Diskussion. 45 bis 60 Minuten."))).toEqual({ description: "Eine Diskussion.", minutes: "45–60" });
    expect(describeTemplate(board("Try it. It is yours."))).toEqual({ description: "Try it. It is yours." });
    expect(describeTemplate({})).toEqual({ description: "" });
  });
});

describe("the layout of the templates", () => {
  const boards = [
    ...english.map((template) => ["en", template.file, template] as const),
    ...perLanguage.map(([language, file, template]) => [language, file, template] as const),
  ];

  it.each(boards)("%s/%s leaves room for two notes each from nine people where the group writes", async (_, file, template) => {
    const items = (await template.load()).items.filter(isBoxItem);
    const frames = items.filter((item) => item.kind === "frame");
    for (const index of COLLECTING[file] ?? []) {
      expect(freeNotes(frames[index], items), frames[index].text).toBeGreaterThanOrEqual(NOTES_FOR_NINE_PEOPLE);
    }
  });

  it.each(boards)("%s/%s keeps the frames' titles clear of everything else", async (_, _file, template) => {
    const items = (await template.load()).items.filter(isBoxItem);
    for (const frame of items.filter((item) => item.kind === "frame")) {
      const title = { x: frame.x, y: frame.y - FRAME_TITLE_HEIGHT, w: frame.w, h: FRAME_TITLE_HEIGHT };
      expect(items.filter((item) => overlap(item, title)).map((item) => item.id), frame.text).toEqual([]);
    }
  });
});

describe("the order of the frames", () => {
  const collected = ["Decisions", "Actions: who / what / by when", "Parking lot"];

  const all = [...english.map((template) => ["en", template.file, template] as const), ...perLanguage.map(([language, file, template]) => [language, file, template] as const)];
  it.each(all.filter(([, file]) => file !== welcome.file))("%s/%s: what is collected along the way comes last", async (_language, file, template) => {
    const source = await english.find((candidate) => candidate.file === file)!.load();
    const ids = collected.map((title) => frameItems(source.items).find((frame) => frame.text === title)?.id);
    expect(ids).not.toContain(undefined);
    const { items } = await template.load();
    expect(frameOutline(items).slice(-3).map((entry) => entry.id)).toEqual(ids);
  });
});

describe("translated templates", () => {
  it("exist for German", () => {
    expect(translatedTemplates.get("de")).toHaveLength(english.length);
  });

  it("are in folders named after a language the interface offers", () => {
    const offered: string[] = LANGUAGES.map((language) => language.code);
    expect([...translatedTemplates.keys()].filter((folder) => !offered.includes(folder))).toEqual([]);
  });

  it("each translate an English template of the same file name, which has to exist first", () => {
    const known = english.map((template) => template.file);
    for (const [language, own] of translatedTemplates) expect(own.filter((file) => !known.includes(file)), language).toEqual([]);
  });

  it("fall back to English for a template the language lacks, and for a language without templates", () => {
    expect(listed(templatesFor("tlh"))).toEqual(listed(english));
    expect(templatesFor("de").map((template) => template.file)).toEqual(english.map((template) => template.file));
  });

  it.each(perLanguage)("%s/%s is the English board with other words", async (language, file, template, isTranslated) => {
    const board = await template.load();
    const source = english.find((candidate) => candidate.file === file)!;
    expect(board.name).toBe(template.name);
    expect(board.items.every(isValidItem)).toBe(true);
    if (!isTranslated) return expect(template.name).toBe(source.name);
    expect(shape(rawItems(file, `${language}/`))).toEqual(shape(rawItems(file)));
    expect(board.items).toHaveLength(rawItems(file).length);
    expect(template.name).not.toBe("");
  });
});
