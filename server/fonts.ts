import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { BUILT_IN_FONTS, FONT_STYLES, type FontStyle, type ServedFont } from "../shared/protocol.ts";

const TYPES: Record<string, string> = { ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf" };

/** The fonts offered to browsers, and the files they are made of by their names in addresses. */
export type Fonts = { offered: ServedFont[]; files: ReadonlyMap<string, { path: string; type: string }> };

const styleOf = (file: string): FontStyle | undefined => {
  const extension = extname(file).toLowerCase();
  return Object.hasOwn(TYPES, extension) ? FONT_STYLES.find((style) => `${style}${extension}` === file.toLowerCase()) : undefined;
};

/**
 * Finds the operator's fonts: each folder in `dir` is one, named like the folder, with a file for each style. Addresses
 * hold a hash of the file instead of its name, so they need no escaping and change with the file. A font that cannot be
 * used is left out with a line for the log; only a `dir` that cannot be read is an error.
 */
export async function findFonts(dir: string, log: (line: string) => void): Promise<Fonts> {
  const offered: ServedFont[] = [];
  const files = new Map<string, { path: string; type: string }>();
  const names = await readdir(dir).catch((error: Error) => {
    throw new Error(`FONTS_DIR cannot be read: ${error.message}`);
  });
  for (const name of names.filter((entry) => !entry.startsWith(".")).sort()) {
    if (BUILT_IN_FONTS.some((font) => font === name.toLowerCase())) {
      log(`Tafel: font "${name}" left out, Tafel has one of that name`);
      continue;
    }
    try {
      const font: ServedFont = { name, regular: "" };
      for (const file of (await readdir(join(dir, name))).filter((entry) => !entry.startsWith(".")).sort()) {
        const style = styleOf(file);
        if (!style || font[style]) {
          log(`Tafel: ignored "${file}" of font "${name}"`);
          continue;
        }
        const path = join(dir, name, file);
        const extension = extname(file).toLowerCase();
        font[style] = createHash("sha256").update(await readFile(path)).digest("hex").slice(0, 16) + extension;
        files.set(font[style], { path, type: TYPES[extension] });
      }
      if (!font.regular) throw new Error("it has no regular.woff2, .woff, .ttf or .otf");
      offered.push({ name, ...Object.fromEntries(FONT_STYLES.flatMap((style) => (font[style] ? [[style, font[style]]] : []))) } as ServedFont);
    } catch (error) {
      log(`Tafel: font "${name}" left out, ${(error as Error).message}`);
    }
  }
  log(`Tafel: ${offered.length === 0 ? "no fonts" : `fonts ${offered.map((font) => `"${font.name}"`).join(", ")}`} from ${dir}`);
  return { offered, files };
}
