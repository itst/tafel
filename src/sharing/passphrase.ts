import english from "../wordlists/en.txt?raw";
import german from "../wordlists/de.txt?raw";
import type { Language } from "../i18n";

/** How many words a suggested password has: 51.7 bits from a list of 7,772 or more. */
export const PHRASE_WORDS = 4;

const RANGE = 2 ** 32;

export type Random = (into: Uint32Array<ArrayBuffer>) => unknown;

const secureRandom: Random = (into) => crypto.getRandomValues(into);

const parse = (text: string): readonly string[] => text.split("\n").filter((word) => word !== "");

const LISTS: Record<Language, readonly string[]> = { en: parse(english), de: parse(german) };

/** The words suggested passwords are made of, for the interface `language`. */
export function wordList(language: Language): readonly string[] {
  return LISTS[language];
}

/**
 * A uniformly random index below `count`. A 32-bit number at or above the largest multiple of `count` below 2³² is
 * drawn again, so no index is likelier than another.
 */
export function randomIndex(count: number, random: Random = secureRandom): number {
  const limit = RANGE - (RANGE % count);
  const value = new Uint32Array(1);
  for (;;) {
    random(value);
    if (value[0] < limit) return value[0] % count;
  }
}

/** `PHRASE_WORDS` words drawn independently and uniformly from `words`, in lower case, joined by hyphens. */
export function generatePhrase(words: readonly string[], random: Random = secureRandom): string {
  return Array.from({ length: PHRASE_WORDS }, () => words[randomIndex(words.length, random)]).join("-");
}
