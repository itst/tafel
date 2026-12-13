import { language } from "./i18n";
import { readBoard, type ImportedBoard } from "./io";
import { boardName } from "./sanitize";

type TemplateFile = { name?: unknown };

const english = import.meta.glob<TemplateFile>("../templates/*.tafel.json", { eager: true, import: "default" });
const translated = import.meta.glob<TemplateFile>("../templates/*/*.tafel.json", { eager: true, import: "default" });

export type Template = { file: string; name: string; load: () => Promise<ImportedBoard> };

const fileOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1, -".tafel.json".length);

/** The languages that have translated templates, and the files each one has: the folders of `templates/`. */
export const translatedTemplates: ReadonlyMap<string, readonly string[]> = Object.keys(translated).reduce((byLanguage, path) => {
  const folder = path.split("/").at(-2)!;
  return byLanguage.set(folder, [...(byLanguage.get(folder) ?? []), fileOf(path)]);
}, new Map<string, string[]>());

/**
 * The templates offered in `language`, in file name order. The English ones in `templates/` say which templates
 * there are; each is taken from `templates/<language>/` where a file of the same name exists there, else in English.
 * `load` validates like an import.
 */
export function templatesFor(language: string): Template[] {
  return Object.keys(english)
    .sort()
    .map((path) => {
      const file = fileOf(path);
      const own = `../templates/${language}/${file}.tafel.json`;
      const [source, board] = own in translated ? [own, translated[own]] : [path, english[path]];
      return { file, name: boardName(board.name, source), load: () => readBoard(board, source) };
    });
}

/** Board templates bundled from `templates/`, in this page load's language. */
export const templates: Template[] = templatesFor(language);

/** The board every browser starts with: a hands-on tour of Tafel. */
export const welcome = templates.find((template) => template.file === "00-welcome")!;
