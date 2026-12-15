import { hasText, textOf, type ConnectorItem, type Format, type Formats, type Item, type Run, type ShapeItem, type StickyItem, type TextItem } from "./model";

/** Every format text can have, in the order their tags are nested, outermost first. */
export const FORMATS: readonly Format[] = ["bold", "italic", "strike"];

/** A label's text and, if any of it is formatted, the runs that say how. */
export type LabelContent = { text: string; runs?: Run[] };
/** A run whose formats may also be set to false, as they are while text is being read. */
export type LooseRun = { insert: string; attributes?: Partial<Record<Format, boolean>> };

/** The items whose text can be formatted: all with text but frames, whose titles appear as plain text in lists. */
export type FormattableItem = StickyItem | TextItem | ShapeItem | ConnectorItem;
export const isFormattable = (item: Item): item is FormattableItem => item.kind === "connector" || (hasText(item) && item.kind !== "frame");

const has = (run: LooseRun, format: Format): boolean => run.attributes?.[format] === true;
const sameFormats = (a: LooseRun, b: LooseRun): boolean => FORMATS.every((format) => has(a, format) === has(b, format));
const joined = (runs: LooseRun[]): string => runs.map((run) => run.insert).join("");

/** `runs` with equal neighbors merged and without empty runs and formats that are unknown or not set. */
export function normalizeRuns(runs: LooseRun[]): Run[] {
  const result: Run[] = [];
  for (const run of runs) {
    if (run.insert === "") continue;
    const last = result.at(-1);
    if (last && sameFormats(last, run)) {
      result[result.length - 1] = { ...last, insert: last.insert + run.insert };
      continue;
    }
    const attributes: Formats = Object.fromEntries(FORMATS.filter((format) => has(run, format)).map((format) => [format, true]));
    result.push(Object.keys(attributes).length > 0 ? { insert: run.insert, attributes } : { insert: run.insert });
  }
  return result;
}

/** The content of a label that shows `runs`, which are normalized. */
export const contentOf = (runs: Run[]): LabelContent =>
  runs.some((run) => run.attributes) ? { text: joined(runs), runs } : { text: joined(runs) };

const normalized = new WeakMap<Run[], Run[]>();

/**
 * What the label of `item` shows. Its plain text is the truth: runs that belong to another text are ignored, since
 * pages that do not know them change the text and leave them behind.
 */
export function runsOf(item: Item): Run[] {
  const text = textOf(item);
  if (text === "") return [];
  const stored = isFormattable(item) ? item.runs : undefined;
  if (!stored || joined(stored) !== text) return [{ insert: text }];
  let runs = normalized.get(stored);
  if (!runs) normalized.set(stored, (runs = normalizeRuns(stored)));
  return runs;
}

/** `item` with the text and formats of `content`. */
export function withContent<T extends FormattableItem>(item: T, { text, runs }: LabelContent): T {
  const { runs: _previous, ...rest } = item;
  return { ...rest, ...(item.kind === "connector" ? { label: text } : { text }), ...(runs ? { runs } : {}) } as T;
}

const sameRuns = (a: Run[], b: Run[]): boolean =>
  a === b || (a.length === b.length && a.every((run, index) => run.insert === b[index].insert && sameFormats(run, b[index])));

export const sameContent = (a: LabelContent, b: LabelContent): boolean => a.text === b.text && sameRuns(a.runs ?? [], b.runs ?? []);

/** `runs` with `format` set or taken off throughout. */
export const formatAll = (runs: Run[], format: Format, on: boolean): Run[] =>
  normalizeRuns(runs.map((run) => ({ insert: run.insert, attributes: { ...run.attributes, [format]: on } })));

/** Whether there is text and all of it has `format`. */
export const allHave = (runs: Run[], format: Format): boolean => runs.length > 0 && runs.every((run) => has(run, format));
