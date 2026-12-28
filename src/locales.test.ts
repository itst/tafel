/** @vitest-environment happy-dom */
import { describe, expect, it } from "vitest";
import html from "../index.html?raw";
import { LANGUAGES, placeholders, type Dictionary } from "./i18n";
import { localize, pageMessages, tagsOf } from "./localize";
import { de } from "./locales/de";
import { sourceMessages } from "./messages";

const sources = import.meta.glob<string>(["./**/*.ts", "!./**/*.test.ts", "!./locales/**", "!./i18n.ts", "!./messages.ts"], { query: "?raw", import: "default", eager: true });
const inSource = Object.values(sources).map(sourceMessages);
const texts = inSource.flatMap((found) => found.texts);
const plurals = inSource.flatMap((found) => found.plurals);
const pageBody = html.match(/<body>([^]*)<script/)![1];

const pageTexts = (): string[] => {
  document.body.innerHTML = pageBody;
  return pageMessages(document.body);
};

const dictionaries: Record<string, Dictionary> = { de };
const formsOf = (entry: Dictionary[string]): string[] => (typeof entry === "string" ? [entry] : Object.values(entry));

describe("the texts in the source", () => {
  it("are plain literals, so they can be found and translated as whole sentences", () => {
    expect(inSource.flatMap((found) => found.unreadable)).toEqual([]);
  });

  it("are found at all", () => {
    expect(texts.length).toBeGreaterThan(100);
    expect(plurals.length).toBeGreaterThan(3);
    expect(pageTexts().length).toBeGreaterThan(250);
  });

  it("name the same placeholders in both plural forms, apart from the count", () => {
    for (const { one, other } of plurals) {
      expect(placeholders(other).filter((name) => name !== "count"), other).toEqual(placeholders(one).filter((name) => name !== "count"));
    }
  });
});

describe.each(Object.entries(dictionaries))("the dictionary %s", (code, dictionary) => {
  const needed = (): string[] => [...new Set([...pageTexts(), ...texts, ...plurals.map((plural) => plural.other)])];

  it("belongs to a language the picker offers", () => {
    expect(LANGUAGES.map((language) => language.code)).toContain(code);
  });

  it("translates every text of the page and the source", () => {
    expect(needed().filter((text) => !(text in dictionary))).toEqual([]);
  });

  it("holds nothing the page and the source no longer use", () => {
    const used = new Set(needed());
    expect(Object.keys(dictionary).filter((text) => !used.has(text))).toEqual([]);
  });

  it("keeps every placeholder and every tag of the English text", () => {
    for (const [text, entry] of Object.entries(dictionary)) {
      for (const form of formsOf(entry)) {
        expect(placeholders(form).filter((name) => name !== "count"), text).toEqual(placeholders(text).filter((name) => name !== "count"));
        expect(tagsOf(form), text).toEqual(tagsOf(text));
      }
    }
  });

  it("gives plural forms only to texts that depend on a count, with the form for everything else", () => {
    const counted = new Set(plurals.map((plural) => plural.other));
    for (const [text, entry] of Object.entries(dictionary)) {
      if (typeof entry !== "string") expect(counted.has(text), text).toBe(true);
    }
  });

  it("leaves no English behind on the page", () => {
    document.body.innerHTML = pageBody;
    const identical = new Set(Object.entries(dictionary).flatMap(([text, entry]) => (entry === text ? [text] : [])));
    localize(document.body, (text) => {
      const entry = dictionary[text];
      return typeof entry === "string" ? entry : text;
    });
    const stillEnglish = pageMessages(document.body).filter((text) => text in dictionary && !identical.has(text) && !Object.values(dictionary).includes(text));
    expect(stillEnglish).toEqual([]);
  });
});
