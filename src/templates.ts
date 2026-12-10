import { readBoard, type ImportedBoard } from "./io";
import { boardName } from "./sanitize";

const files = import.meta.glob<{ name?: unknown }>("../templates/*.tafel.json", { eager: true, import: "default" });

export type Template = { file: string; name: string; load: () => Promise<ImportedBoard> };

/** Board templates bundled from `templates/`, in file name order. `load` validates like an import. */
export const templates: Template[] = Object.keys(files)
  .sort()
  .map((path) => ({
    file: path.slice(path.lastIndexOf("/") + 1, -".tafel.json".length),
    name: boardName(files[path].name, path),
    load: () => readBoard(files[path], path),
  }));

/** The board every browser starts with: a hands-on tour of Tafel. */
export const welcome = templates.find((template) => template.file === "00-welcome")!;
