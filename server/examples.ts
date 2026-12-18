import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { CheckedBoard } from "./boardChecks.ts";

export type Example = { id: string; name: string; shows: string; languages: string[] };
export type Examples = {
  /** `mcp/guide.md`: how an assistant writes a board. */
  guide: string;
  list: Example[];
  read(id: string, language: string): CheckedBoard | undefined;
};

type Listed = { id: string; file: string; shows: string };
const FOLDERS = ["templates", "boards"] as const;
const LANGUAGES = ["en", "de"];

/** Where the guide is, and the boards that `examples.json` names by folder: all in `mcp/` beside the bundle, or at their places in the repository. */
export function exampleDirs(here: string): { mcp: string } & Record<(typeof FOLDERS)[number], string> {
  const bundled = join(here, "mcp");
  if (existsSync(bundled)) return { mcp: bundled, templates: join(bundled, "templates"), boards: join(bundled, "boards") };
  const root = resolve(here, "..");
  return { mcp: join(root, "mcp"), templates: join(root, "templates"), boards: join(root, "guide/public/boards") };
}

/** Reads guide and examples once, so that a missing file is noticed at the start. */
export async function loadExamples(dirs: ReturnType<typeof exampleDirs>): Promise<Examples> {
  const listed = JSON.parse(await readFile(join(dirs.mcp, "examples.json"), "utf8")) as Listed[];
  const boards = new Map<string, Map<string, CheckedBoard>>();
  const list: Example[] = [];
  for (const { id, file, shows } of listed) {
    const folder = FOLDERS.find((one) => one === dirname(file));
    if (!folder) throw new Error(`mcp/examples.json: ${file} must be in ${FOLDERS.join(" or ")}`);
    const name = file.slice(folder.length + 1);
    const inLanguage = new Map<string, CheckedBoard>();
    for (const language of LANGUAGES) {
      const path = join(dirs[folder], language === "en" ? "" : language, name);
      if (language !== "en" && !existsSync(path)) continue;
      const board = JSON.parse(await readFile(path, "utf8")) as CheckedBoard;
      inLanguage.set(language, { name: board.name, items: board.items });
    }
    boards.set(id, inLanguage);
    list.push({ id, name: inLanguage.get("en")!.name, shows, languages: [...inLanguage.keys()] });
  }
  return {
    guide: await readFile(join(dirs.mcp, "guide.md"), "utf8"),
    list,
    read: (id, language) => boards.get(id)?.get(language) ?? boards.get(id)?.get("en"),
  };
}
