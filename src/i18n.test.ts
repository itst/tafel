import { describe, expect, it } from "vitest";
import { fill, pickLanguage, pickLocale, placeholders, translator, type Dictionary } from "./i18n";

describe("pickLanguage", () => {
  it("prefers what someone chose over the browser's languages", () => {
    expect(pickLanguage("de", ["en-US"])).toBe("de");
    expect(pickLanguage("en", ["de-DE"])).toBe("en");
  });

  it("takes the first browser language Tafel speaks, whatever its region", () => {
    expect(pickLanguage(undefined, ["fr-FR", "de-AT", "en"])).toBe("de");
    expect(pickLanguage(undefined, ["DE"])).toBe("de");
  });

  it("falls back to English for unknown languages and unknown stored values", () => {
    expect(pickLanguage(undefined, ["fr", "ja"])).toBe("en");
    expect(pickLanguage(undefined, [])).toBe("en");
    expect(pickLanguage("tlh", ["de"])).toBe("de");
  });
});

describe("pickLocale", () => {
  it("keeps the browser's region of the language", () => {
    expect(pickLocale("de", ["en-US", "de-CH"])).toBe("de-CH");
  });

  it("is the plain language when the browser does not list it", () => {
    expect(pickLocale("en", ["fr-FR"])).toBe("en");
  });
});

describe("fill", () => {
  it("replaces every named placeholder and leaves unknown ones", () => {
    expect(fill("{a} of {b}, {a} again, {c}", { a: 1, b: "two" })).toBe("1 of two, 1 again, {c}");
  });

  it("does not read placeholders out of the values it fills in", () => {
    expect(fill("{name} left", { name: "{count}", count: 3 })).toBe("{count} left");
  });
});

describe("placeholders", () => {
  it("lists the names sorted", () => {
    expect(placeholders("{used} of {total}")).toEqual(["total", "used"]);
  });
});

describe("translator", () => {
  const dictionary: Dictionary = {
    "Delete": "Löschen",
    "Delete the board “{name}”?": "Das Board „{name}“ löschen?",
    "{count} votes": { one: "1 Stimme", other: "{count} Stimmen" },
    "{count} items": "{count} Elemente",
  };
  const german = translator("de", dictionary);
  const english = translator("en");

  it("translates and fills in values", () => {
    expect(german.t("Delete")).toBe("Löschen");
    expect(german.t("Delete the board “{name}”?", { name: "Retro" })).toBe("Das Board „Retro“ löschen?");
  });

  it("shows the English text when a translation is missing", () => {
    expect(german.t("Unknown {thing}", { thing: "x" })).toBe("Unknown x");
    expect(german.tn(1, "1 frame", "{count} frames")).toBe("1 frame");
    expect(german.tn(4, "1 frame", "{count} frames")).toBe("4 frames");
  });

  it("chooses the plural form by the language's rules", () => {
    expect(german.tn(1, "1 vote", "{count} votes")).toBe("1 Stimme");
    expect(german.tn(0, "1 vote", "{count} votes")).toBe("0 Stimmen");
    expect(german.tn(7, "1 vote", "{count} votes")).toBe("7 Stimmen");
  });

  it("uses a single translation for every count when a language needs no forms", () => {
    expect(german.tn(1, "1 item", "{count} items")).toBe("1 Elemente");
  });

  it("leaves English as written", () => {
    expect(english.t("Delete")).toBe("Delete");
    expect(english.tn(1, "1 vote", "{count} votes")).toBe("1 vote");
    expect(english.tn(2, "1 vote", "{count} votes", { extra: "x" })).toBe("2 votes");
  });
});
