/** @vitest-environment happy-dom */
import { describe, expect, it } from "vitest";
import { frameItems } from "./frameIndex";
import { LANGUAGES } from "./i18n";
import { isValidItem } from "./sanitize";
import { templates, templatesFor, translatedTemplates, welcome } from "./templates";

type RawItem = { id?: unknown; kind?: unknown };

const files = import.meta.glob<{ items?: RawItem[] }>(["../templates/*.tafel.json", "../templates/*/*.tafel.json"], { eager: true, import: "default" });
const rawItems = (file: string, folder = ""): RawItem[] => files[`../templates/${folder}${file}.tafel.json`].items ?? [];
const shape = (items: RawItem[]): string[] => items.map((item) => `${String(item.kind)} ${String(item.id)}`);

const english = templatesFor("en");
const listed = (list: { file: string; name: string }[]): string[] => list.map((template) => `${template.file}: ${template.name}`);
const perLanguage = [...translatedTemplates].flatMap(([language, own]) => templatesFor(language).map((template) => [language, template.file, template, own.includes(template.file)] as const));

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
