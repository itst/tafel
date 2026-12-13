import { de } from "./locales/de";
import { read, write } from "./storage";

/**
 * The interface's languages. English is the source: its texts stand in the code and in `index.html` and are the keys
 * of every other language's dictionary (`src/locales/`), so a text without a translation shows in English.
 */
export const LANGUAGES = [
  { code: "en", name: "English" },
  { code: "de", name: "Deutsch" },
] as const;

export type Language = (typeof LANGUAGES)[number]["code"];

/** A text that depends on a count, by plural category of the language; `other` is required. */
export type Plural = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

/** English text → its translation. Texts passed to `tn` are filed under their English plural form. */
export type Dictionary = Readonly<Record<string, string | Plural>>;

export type Values = Readonly<Record<string, string | number>>;

export type Translator = {
  /** `text` in the translator's language, with every `{name}` replaced by `values.name`. */
  t: (text: string, values?: Values) => string;
  /** `one` or `other` by `count`, in the translator's language; `{count}` and `values` are filled in. */
  tn: (count: number, one: string, other: string, values?: Values) => string;
};

const DICTIONARIES: Record<Language, Dictionary> = { en: {}, de };

const LANGUAGE_KEY = "tafel:language";

const isLanguage = (code: string | undefined): code is Language => LANGUAGES.some((language) => language.code === code);

const primary = (tag: string): string => tag.toLowerCase().split("-")[0];

/** The language someone chose before, else the first of the browser's `preferred` languages Tafel speaks, else English. */
export function pickLanguage(stored: string | undefined, preferred: readonly string[]): Language {
  if (isLanguage(stored)) return stored;
  return preferred.map(primary).find(isLanguage) ?? "en";
}

/** The browser's own variant of `language` (`de-AT` for `de`), so dates and numbers look the way the person set them. */
export function pickLocale(language: Language, preferred: readonly string[]): string {
  return preferred.find((tag) => primary(tag) === language) ?? language;
}

/** `text` with every `{name}` replaced by `values.name`; unknown names stay as written. */
export function fill(text: string, values: Values = {}): string {
  return text.replace(/\{(\w+)\}/g, (placeholder, name: string) => (name in values ? String(values[name]) : placeholder));
}

/** The names of the `{placeholders}` in `text`, sorted. */
export function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
}

export function translator(language: Language, dictionary: Dictionary = DICTIONARIES[language]): Translator {
  const rules = new Intl.PluralRules(language);
  const english = new Intl.PluralRules("en");
  return {
    t: (text, values) => {
      const entry = dictionary[text];
      return fill(typeof entry === "string" ? entry : (entry?.other ?? text), values);
    },
    tn: (count, one, other, values) => {
      const entry = dictionary[other];
      const text =
        entry === undefined ? (english.select(count) === "one" ? one : other)
        : typeof entry === "string" ? entry
        : (entry[rules.select(count)] ?? entry.other);
      return fill(text, { count, ...values });
    },
  };
}

const preferred: readonly string[] = typeof navigator === "undefined" ? [] : (navigator.languages ?? [navigator.language]);

/** The language of this page load. It never changes while the page is open: choosing another reloads. */
export const language: Language = pickLanguage(read(LANGUAGE_KEY), preferred);

/** The locale for dates and numbers shown inside the interface's texts. */
export const locale: string = pickLocale(language, preferred);

export const { t, tn } = translator(language);

/** Remembers `chosen` for the next page load. */
export function rememberLanguage(chosen: Language): void {
  write(LANGUAGE_KEY, chosen);
}
