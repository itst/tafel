import { fontOf, type Box, type BoxItem, type TextItem } from "./model";

const PADDING = 4;
const MONO_WIDTH = 0.62;
const TAB = "\t";
const NARROW = /[\sfijlrtI.,:;'’!|()[\]]/u;
const BROAD = /[mwMW@%—]/u;
const FULL_WIDTH = /[\p{Extended_Pictographic}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}　-〿＀-｠]/u;
const UPPERCASE = /\p{Lu}/u;
const LETTER = /\p{L}/u;
const RIGHT_TO_LEFT = /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/** Roughly how wide `character` is in a proportional font, in multiples of the font size; rather too wide than too narrow. */
function widthOf(character: string): number {
  if (character === TAB) return 2.5;
  if (FULL_WIDTH.test(character)) return 1.1;
  if (NARROW.test(character)) return 0.4;
  if (BROAD.test(character)) return 0.95;
  return UPPERCASE.test(character) ? 0.75 : 0.62;
}

function measure(item: TextItem): Box {
  const mono = fontOf(item) === "mono";
  const lines = item.text.split("\n").map((line) => {
    const width = [...line].reduce((sum, character) => sum + (mono && !FULL_WIDTH.test(character) && character !== TAB ? MONO_WIDTH : widthOf(character)), 0);
    return width * item.fontSize;
  });
  const w = Math.min(item.w, Math.ceil(Math.max(...lines)) + 2 * PADDING);
  const first = LETTER.exec(item.text)?.[0] ?? "";
  return { x: RIGHT_TO_LEFT.test(first) ? item.x + item.w - w : item.x, y: item.y, w, h: item.h };
}

const measured = new WeakMap<BoxItem, Box>();

/**
 * The part of `item`'s box that shows something: for text, whose box is often far wider than its words, about the
 * width of its longest line, at the side where it starts. The width is estimated from the characters and not measured,
 * so that every client gets the same box whatever its fonts; every other item fills its box.
 */
export function visibleBox(item: BoxItem): Box {
  if (item.kind !== "text") return item;
  const known = measured.get(item);
  if (known) return known;
  const box = measure(item);
  measured.set(item, box);
  return box;
}
