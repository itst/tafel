import { describe, expect, it } from "vitest";
import { MIN_PASSWORD_LENGTH } from "./crypto";
import { LANGUAGES } from "../i18n";
import { generatePhrase, PHRASE_WORDS, randomIndex, wordList, type Random } from "./passphrase";

/** A `Random` that hands out `values` one by one and counts how many it gave. */
function sequence(...values: number[]): Random & { drawn: number } {
  const random = Object.assign(
    (into: Uint32Array<ArrayBuffer>) => {
      into[0] = values[random.drawn++];
      return into;
    },
    { drawn: 0 },
  );
  return random;
}

describe("randomIndex", () => {
  it("draws again while the number is at or above the largest multiple of the count", () => {
    const random = sequence(2 ** 32 - 1, 2 ** 32 - 4, 7);
    expect(randomIndex(6, random)).toBe(1);
    expect(random.drawn).toBe(3);
  });

  it("keeps the highest number below the limit", () => {
    expect(randomIndex(6, sequence(2 ** 32 - 5))).toBe((2 ** 32 - 5) % 6);
  });
});

describe("generatePhrase", () => {
  const words = ["alpha", "bravo", "charlie"];

  it("joins words from the list in lower case with hyphens", () => {
    expect(generatePhrase(words, sequence(0, 1, 2, 4))).toBe("alpha-bravo-charlie-bravo");
  });

  it("may repeat a word", () => {
    expect(generatePhrase(words, sequence(2, 2, 2, 2))).toBe("charlie-charlie-charlie-charlie");
  });

  it("gives a different phrase each time with the browser's random numbers", () => {
    const phrase = generatePhrase(wordList("en"));
    expect(phrase.split("-")).toHaveLength(PHRASE_WORDS);
    expect(generatePhrase(wordList("en"))).not.toBe(phrase);
  });
});

describe.each(LANGUAGES.map(({ code }) => code))("the %s word list", (language) => {
  const list = wordList(language);

  it("has enough distinct words of lower-case letters for 51.7 bits", () => {
    expect(new Set(list).size).toBe(list.length);
    expect(PHRASE_WORDS * Math.log2(list.length)).toBeGreaterThan(51.6);
    expect(list.filter((word) => !/^[a-z]{3,}$/.test(word))).toEqual([]);
  });

  it("makes phrases that meet the minimum password length", () => {
    const shortest = Math.min(...list.map((word) => word.length));
    expect(PHRASE_WORDS * shortest + PHRASE_WORDS - 1).toBeGreaterThanOrEqual(MIN_PASSWORD_LENGTH);
  });
});
