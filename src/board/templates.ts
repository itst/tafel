import { language } from "../i18n";
import { readBoard, type ImportedBoard } from "./io";
import { boardName } from "./sanitize";

type TemplateFile = { name?: unknown; items?: { kind?: unknown; text?: unknown }[] };

const english = import.meta.glob<TemplateFile>("../../templates/*.tafel.json", { eager: true, import: "default" });
const translated = import.meta.glob<TemplateFile>("../../templates/*/*.tafel.json", { eager: true, import: "default" });

/** `description` says what the template is for; `minutes` how long it takes, such as "20" or "45–60", if it says so. */
export type Template = { file: string; name: string; description: string; minutes?: string; load: () => Promise<ImportedBoard> };

const DURATION_SENTENCE = /^(.*\.)\s+[^.\d]*(\d+)(?:\D+(\d+))?[^.\d]*\.$/s;

/** Reads the line under a template's title, its second text: what it is for, then a sentence with the minutes it takes. */
export function describeTemplate(board: TemplateFile): Pick<Template, "description" | "minutes"> {
  const text = board.items?.filter((item) => item.kind === "text")[1]?.text;
  if (typeof text !== "string") return { description: "" };
  const [, description, from, to] = DURATION_SENTENCE.exec(text) ?? [];
  return description === undefined ? { description: text } : { description, minutes: to ? `${from}–${to}` : from };
}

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
      const own = `../../templates/${language}/${file}.tafel.json`;
      const [source, board] = own in translated ? [own, translated[own]] : [path, english[path]];
      return { file, name: boardName(board.name, source), ...describeTemplate(board), load: () => readBoard(board, source) };
    });
}

/** Board templates bundled from `templates/`, in this page load's language. */
export const templates: Template[] = templatesFor(language);

/** The board every browser starts with: a hands-on tour of Tafel. */
export const welcome = templates.find((template) => template.file === "00-welcome")!;
