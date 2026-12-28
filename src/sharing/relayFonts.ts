import { HANDWRITING, type ServedFont } from "../../shared/protocol";
import { toBase64 } from "../base64";
import { Listeners } from "../listeners";
import { type Item, servedFontOf } from "../board/model";

const FACES = [
  { style: "regular", weight: 400, slant: "normal" },
  { style: "bold", weight: 700, slant: "normal" },
  { style: "italic", weight: 400, slant: "italic" },
  { style: "bold-italic", weight: 700, slant: "italic" },
] as const;

let offered: readonly ServedFont[] = [];
let declared: readonly ServedFont[] = [];
const changes = new Listeners();

/** The fonts of the relay this page comes from; none in the local version, and none until the relay has answered. */
export const relayFonts = (): readonly ServedFont[] => offered;

export const onRelayFonts = (listener: () => void): (() => void) => changes.add(listener);

/** `name` as a CSS string. Names come from other people's boards too, so whatever could end the string is escaped. */
export const familyOf = (name: string): string =>
  `"${name.replace(/["\\<>\p{Cc}]/gu, (char) => `\\${char.charCodeAt(0).toString(16)} `)}"`;

/** The `@font-face` rules for `font`; `address` says where a file is. Browsers imitate the styles without a file. */
export const fontFaces = (font: ServedFont, address: (file: string) => string): string =>
  FACES.flatMap(({ style, weight, slant }) => {
    const file = font[style];
    return file
      ? [`@font-face { font-family: ${familyOf(font.name)}; font-weight: ${weight}; font-style: ${slant}; src: url("${address(file)}"); font-display: swap; }`]
      : [];
  }).join("\n");

const addressOf = (file: string): string => new URL(`fonts/${file}`, location.href).href;

/**
 * Makes the relay's fonts known to the page: those for the menu, and the one it brings along for Handwriting. A browser loads a file only once some text on the page
 * uses it.
 */
export function offerRelayFonts(fonts: readonly ServedFont[], handwriting?: ServedFont): void {
  offered = fonts;
  declared = handwriting ? [...fonts, { ...handwriting, name: HANDWRITING }] : fonts;
  const style = document.createElement("style");
  style.textContent = declared.map((font) => fontFaces(font, addressOf)).join("\n");
  document.head.append(style);
  changes.emit();
}

/**
 * The relay's fonts that `items` use as `@font-face` rules with the files inside, for drawing an image of the board:
 * such an image can load nothing. A font that cannot be loaded is left out, and its text gets the standard font.
 */
export async function embeddedFonts(items: Item[]): Promise<string> {
  const used = new Set(items.map(servedFontOf));
  const rules = declared
    .filter((font) => used.has(font.name))
    .map(async (font) => {
      const data = new Map<string, string>();
      for (const { style } of FACES) {
        const file = font[style];
        if (!file) continue;
        const response = await fetch(addressOf(file));
        if (!response.ok) throw new Error(`Font file ${file} answered ${response.status}`);
        data.set(file, `data:font/${file.split(".")[1]};base64,${toBase64(new Uint8Array(await response.arrayBuffer()))}`);
      }
      return fontFaces(font, (file) => data.get(file)!);
    });
  const results = await Promise.allSettled(rules);
  for (const result of results) if (result.status === "rejected") console.warn("Tafel exports without a font", result.reason);
  return results.flatMap((result) => (result.status === "fulfilled" ? [result.value] : [])).join("\n");
}
