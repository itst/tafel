import type { Format, Run } from "../board/model";
import { FORMATS, normalizeRuns, type LooseRun } from "../board/runs";

/**
 * Which formats pasted HTML gives its text. It is read as text: the page's policy (`trusted-types 'none'`) lets no
 * string become HTML, and what another app put on the clipboard has no business in the document anyway.
 */

/** Formats set or taken off by the elements around some text. */
export type Around = Partial<Record<Format, boolean>>;
/** The inline styles that matter; empty where an element does not set them. */
export type FormatStyle = { fontWeight: string; fontStyle: string; textDecoration: string };

/** What a style that is set says: true for `on`, false for `off`, else undefined, e.g. for "inherit". */
const says = (value: string, on: RegExp, off: RegExp): boolean | undefined => (on.test(value) ? true : off.test(value) ? false : undefined);

/** The formats inside an element, given those `around` it. A line through text cannot be taken off by an element inside. */
export function formatsIn(tagName: string, { fontWeight, fontStyle, textDecoration }: FormatStyle, around: Around): Around {
  const tag = tagName.toUpperCase();
  return {
    bold: says(fontWeight, /^(bold|bolder|[6-9]\d\d|1000)$/, /^(normal|lighter|initial|\d+)$/) ?? ((fontWeight === "" && /^(B|STRONG)$/.test(tag)) || around.bold),
    italic: says(fontStyle, /^(italic|oblique)/, /^(normal|initial)$/) ?? ((fontStyle === "" && /^(I|EM)$/.test(tag)) || around.italic),
    strike: around.strike || tag === "S" || tag === "STRIKE" || tag === "DEL" || textDecoration.includes("line-through"),
  };
}

const VOID = /^(area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
/** Elements open at once, far beyond what any real page has; reading takes time for each of them. */
const MAX_DEPTH = 256;
/** Runs a pasted text can have. The browser formats them one by one, which takes it seconds for a few hundred. */
const MAX_RUNS = 100;
/** Elements whose content is no text of the page. */
const RAW = /^(script|style|title|textarea|template|noscript)$/;
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

/** Text with its character references resolved; browsers write only a few by name, and others are left as they are. */
const decoded = (text: string): string =>
  text.replace(/&(?:#x([0-9a-f]{1,6})|#([0-9]{1,7})|([a-z]{1,8}));/gi, (reference, hex?: string, decimal?: string, name?: string) => {
    if (name) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : reference;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code <= 0x10ffff ? String.fromCodePoint(code) : reference;
  });

/** The value of an element's attribute, or "". */
const attributeIn = (attributes: string, name: "class" | "style"): string => {
  const match = new RegExp(`(?:^|[\\s"'])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i").exec(attributes);
  return decoded(match?.[1] ?? match?.[2] ?? match?.[3] ?? "");
};

function styleOf(css: string): FormatStyle {
  const declarations = new Map(
    css
      .toLowerCase()
      .split(";")
      .map((declaration) => {
        const colon = declaration.indexOf(":");
        return [declaration.slice(0, colon).trim(), declaration.slice(colon + 1).replace("!important", "").trim()] as const;
      }),
  );
  const value = (name: string): string => declarations.get(name) ?? "";
  return { fontWeight: value("font-weight"), fontStyle: value("font-style"), textDecoration: `${value("text-decoration")} ${value("text-decoration-line")}`.trim() };
}

/** `style` with what `over` sets in its place. */
const styledOver = (style: FormatStyle, over: FormatStyle): FormatStyle => ({
  fontWeight: over.fontWeight || style.fontWeight,
  fontStyle: over.fontStyle || style.fontStyle,
  textDecoration: over.textDecoration || style.textDecoration,
});

const NO_STYLE: FormatStyle = { fontWeight: "", fontStyle: "", textDecoration: "" };
/** Styles by the selector that gives them, "span.s1" or ".s1". */
type ClassStyles = Map<string, FormatStyle>;

/**
 * Adds the rules of a style sheet that select by one class. Mac apps such as Pages write a line through text only like
 * this, as `span.s1 {text-decoration: line-through}`. Any other selector is left out.
 */
function addClassStyles(css: string, styles: ClassStyles): void {
  const [first, ...commented] = css.split("/*");
  const plain = [first, ...commented.map((part) => (part.includes("*/") ? part.slice(part.indexOf("*/") + 2) : ""))].join(" ").replace(/<!--|-->/g, " ");
  for (const rule of plain.split("}").slice(0, -1)) {
    const brace = rule.indexOf("{");
    if (brace < 0) continue;
    const style = styleOf(rule.slice(brace + 1));
    if (!style.fontWeight && !style.fontStyle && !style.textDecoration) continue;
    for (const selector of rule.slice(0, brace).split(",")) {
      const match = /^([a-z][a-z0-9]*)?\.([\w-]+)$/i.exec(selector.trim());
      if (!match) continue;
      const key = `${(match[1] ?? "").toLowerCase()}.${match[2]}`;
      styles.set(key, styledOver(styles.get(key) ?? NO_STYLE, style));
    }
  }
}

/** The style of an element: its own over that of its classes, and "span.s1" over ".s1". */
function styleIn(tag: string, attributes: string, styles: ClassStyles): FormatStyle {
  let style = NO_STYLE;
  if (styles.size > 0) {
    const classes = attributeIn(attributes, "class").split(/\s+/);
    for (const prefix of ["", tag]) for (const name of classes) style = styledOver(style, styles.get(`${prefix}.${name}`) ?? NO_STYLE);
  }
  return styledOver(style, styleOf(attributeIn(attributes, "style")));
}

/** Where the tag that starts before `from` ends: at the first `>` outside quotes, or -1. */
function tagEnd(html: string, from: number): number {
  let quote = "";
  for (let i = from; i < html.length; i++) {
    const char = html[i];
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === ">") return i;
    else if (char === '"' || char === "'") quote = char;
  }
  return -1;
}

/** A character that is no space, its formats, and those that all space just before it has; undefined without space there. */
type Letter = { letter: string; formats: Around; space?: Around };

/** The formats that are on in both. */
const shared = (a: Around, b: Around): Around => Object.fromEntries(FORMATS.map((format) => [format, a[format] === true && b[format] === true]));

/** Every character of the HTML's text that is no space, with its formats; undefined if the HTML breaks off in a tag or nests too deep. */
function lettersOf(html: string): Letter[] | undefined {
  const letters: Letter[] = [];
  const styles: ClassStyles = new Map();
  const open: { tag: string; around: Around }[] = [];
  let formats: Around = {};
  let space: Around | undefined;
  const add = (text: string): void => {
    for (const letter of decoded(text)) {
      if (letter.trim() === "") space = space === formats ? space : shared(space ?? formats, formats);
      else {
        letters.push({ letter, formats, space });
        space = undefined;
      }
    }
  };
  let at = 0;
  while (at < html.length) {
    const next = html.indexOf("<", at);
    if (next < 0) {
      add(html.slice(at));
      break;
    }
    add(html.slice(at, next));
    if (html.startsWith("<!--", next)) {
      const end = html.indexOf("-->", next + 4);
      if (end < 0) break;
      at = end + 3;
      continue;
    }
    const name = /^<(\/?)([a-z][^\s/>]*)/i.exec(html.slice(next, next + 64));
    if (!name && !/[!?/]/.test(html[next + 1] ?? "")) {
      add("<");
      at = next + 1;
      continue;
    }
    const end = tagEnd(html, next + (name?.[0].length ?? 1));
    if (end < 0) return undefined;
    at = end + 1;
    if (!name) continue;
    const tag = name[2].toLowerCase();
    if (name[1]) {
      const index = open.map((element) => element.tag).lastIndexOf(tag);
      if (index >= 0) {
        formats = open[index].around;
        open.length = index;
      }
    } else if (RAW.test(tag)) {
      const close = html.slice(at).search(new RegExp(`</${tag}[\\s/>]`, "i"));
      if (close < 0) break;
      if (tag === "style") addClassStyles(html.slice(at, at + close), styles);
      at += close;
    } else if (!VOID.test(tag)) {
      if (open.length === MAX_DEPTH) return undefined;
      open.push({ tag, around: formats });
      formats = formatsIn(tag, styleIn(tag, html.slice(next + name[0].length, end), styles), formats);
    }
  }
  return letters;
}

/** How many letters in a row must be the same for the two texts to go on together after a part that differs. */
const SURE_MATCH = 4;
/** The most letters such a part can have, in both texts together. */
const MAX_SKIP = 300;
/** Places compared for one paste, so that text made to be hard to match cannot hold up the page. */
const MAX_COMPARED = 500_000;

/**
 * For each of `letters`, the same letter in `formatted`. The two may differ in places, e.g. where browsers write an image's
 * description or a list's bullets into the plain text only; letters that `formatted` lacks get no formats. Undefined if
 * a part that differs is longer than `MAX_SKIP`, or if finding the parts takes too long.
 */
function matchedLetters(letters: string[], formatted: Letter[]): Letter[] | undefined {
  const matched: Letter[] = letters.map((letter) => ({ letter, formats: {} }));
  const goOnTogether = (i: number, j: number): boolean => {
    if (i + SURE_MATCH > letters.length || j + SURE_MATCH > formatted.length) return false;
    for (let k = 0; k < SURE_MATCH; k++) if (letters[i + k] !== formatted[j + k].letter) return false;
    return true;
  };
  let compared = 0;
  const nextMatch = (i: number, j: number): [number, number] | undefined => {
    for (let skipped = 1; skipped <= MAX_SKIP && compared < MAX_COMPARED; skipped++) {
      compared += skipped + 1;
      for (let a = 0; a <= skipped; a++) if (goOnTogether(i + a, j + skipped - a)) return [i + a, j + skipped - a];
    }
    return undefined;
  };
  let i = 0;
  let j = 0;
  while (i < letters.length && j < formatted.length) {
    if (letters[i] === formatted[j].letter) {
      matched[i++] = formatted[j++];
      continue;
    }
    const next = nextMatch(i, j);
    if (!next) return undefined;
    [i, j] = next;
  }
  return matched;
}

/**
 * `text` with the formats `html` gives it. The plain text decides letters, spaces and lines; the HTML is only asked how
 * each is formatted. Space has a format only between two letters that both have it, and only if the space in the HTML
 * has it too; that is not asked for line breaks, nor where it would make too many runs. Undefined if the two differ too
 * much, or if the HTML has more formats than a browser could apply in reasonable time.
 */
export function pastedRuns(text: string, html: string): Run[] | undefined {
  const formatted = lettersOf(html);
  if (!formatted) return undefined;
  const characters = [...text];
  const letters = matchedLetters(characters.filter((character) => character.trim() !== ""), formatted);
  if (!letters) return undefined;
  const runs = (askSpace: boolean): Run[] => {
    let index = 0;
    return normalizeRuns(
      characters.map((insert): LooseRun => {
        if (insert.trim() !== "") return { insert, attributes: letters[index++].formats };
        const after = letters[index];
        const around = shared(letters[index - 1]?.formats ?? {}, after?.formats ?? {});
        return { insert, attributes: askSpace && after?.space && !/[\r\n]/.test(insert) ? shared(around, after.space) : around };
      }),
    );
  };
  return [runs(true), runs(false)].find((some) => some.length <= MAX_RUNS);
}
