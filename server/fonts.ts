import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { BUILT_IN_FONTS, FONT_STYLES, HANDWRITING, type FontStyle, type ServedFont } from "../shared/protocol.ts";

const TYPES: Record<string, string> = { ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf" };

/** The fonts offered to browsers, and the files they are made of by their names in addresses. */
export type Fonts = { offered: ServedFont[]; files: FontFiles };
type FontFiles = Map<string, { path: string; type: string }>;

const styleOf = (file: string): FontStyle | undefined => {
  const extension = extname(file).toLowerCase();
  return Object.hasOwn(TYPES, extension) ? FONT_STYLES.find((style) => `${style}${extension}` === file.toLowerCase()) : undefined;
};

/** The font made of the files in `dir`, which are added to `files`; throws if there is no regular style. */
async function readFont(name: string, dir: string, files: FontFiles, ignored: (file: string) => void): Promise<ServedFont> {
  const font: ServedFont = { name, regular: "" };
  for (const file of (await readdir(dir)).filter((entry) => !entry.startsWith(".")).sort()) {
    const style = styleOf(file);
    if (!style || font[style]) {
      ignored(file);
      continue;
    }
    const path = join(dir, file);
    const extension = extname(file).toLowerCase();
    font[style] = createHash("sha256").update(await readFile(path)).digest("hex").slice(0, 16) + extension;
    files.set(font[style], { path, type: TYPES[extension] });
  }
  if (!font.regular) throw new Error("it has no regular.woff2, .woff, .ttf or .otf");
  return { name, ...Object.fromEntries(FONT_STYLES.flatMap((style) => (font[style] ? [[style, font[style]]] : []))) } as ServedFont;
}

/** The handwriting font in `dir`, part of the app; undefined where the app was set up without it. */
export const findHandwriting = (dir: string, files: FontFiles): Promise<ServedFont | undefined> =>
  readFont(HANDWRITING, dir, files, () => {}).catch(() => undefined);

/**
 * Finds the operator's fonts: each folder in `dir` is one, named like the folder, with a file for each style. Addresses
 * hold a hash of the file instead of its name, so they need no escaping and change with the file. A font that cannot be
 * used is left out with a line for the log; only a `dir` that cannot be read is an error.
 */
export async function findFonts(dir: string, log: (line: string) => void): Promise<Fonts> {
  const offered: ServedFont[] = [];
  const files: FontFiles = new Map();
  const names = await readdir(dir).catch((error: Error) => {
    throw new Error(`FONTS_DIR cannot be read: ${error.message}`);
  });
  for (const name of names.filter((entry) => !entry.startsWith(".")).sort()) {
    if (BUILT_IN_FONTS.some((font) => font === name.toLowerCase())) {
      log(`Tafel: font "${name}" left out, Tafel has one of that name`);
      continue;
    }
    try {
      offered.push(await readFont(name, join(dir, name), files, (file) => log(`Tafel: ignored "${file}" of font "${name}"`)));
    } catch (error) {
      log(`Tafel: font "${name}" left out, ${(error as Error).message}`);
    }
  }
  log(`Tafel: ${offered.length === 0 ? "no fonts" : `fonts ${offered.map((font) => `"${font.name}"`).join(", ")}`} from ${dir}`);
  return { offered, files };
}
