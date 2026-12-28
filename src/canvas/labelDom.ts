import type { Format, Run } from "../board/model";
import { formatsIn, pastedRuns, type Around } from "./pastedHtml";
import { contentOf, FORMATS, normalizeRuns, type LabelContent } from "../board/runs";

/** The tag each format is drawn with. Tags, not classes, so text copied out of a label takes its formats along. */
export const FORMAT_TAGS: Record<Format, "b" | "i" | "s"> = { bold: "b", italic: "i", strike: "s" };

/** Elements that start on a line of their own. */
const BLOCK = /^(DIV|P|LI|UL|OL|H[1-6]|BLOCKQUOTE|PRE)$/;

/**
 * `runs` as nodes, built from text nodes only. Browsers show an empty last line only if a `<br>` follows the line
 * break, so there is one then; `readLabel` drops it.
 */
export function labelNodes(runs: Run[]): Node[] {
  const nodes = runs.map((run) => {
    let node: Node = document.createTextNode(run.insert);
    for (const format of [...FORMATS].reverse()) {
      if (!run.attributes?.[format]) continue;
      const element = document.createElement(FORMAT_TAGS[format]);
      element.append(node);
      node = element;
    }
    return node;
  });
  return runs.at(-1)?.insert.endsWith("\n") ? [...nodes, document.createElement("br")] : nodes;
}

export const drawLabel = (label: HTMLElement, runs: Run[]): void => label.replaceChildren(...labelNodes(runs));

/** A piece of a label: the text of `node`, the line break of a `<br>`, or one that only the start of a block makes. */
type Piece = { insert: string; attributes: Around; node?: Text | HTMLBRElement };

/**
 * The pieces `node` consists of, whatever a browser made of it while it was edited. Formats come from tags and inline
 * styles, since browsers use both.
 */
function piecesOf(node: Node): Piece[] {
  const pieces: Piece[] = [];
  /** Line breaks that only the start of a block makes. They are in no element, so the text around them says their formats. */
  const between: number[] = [];
  const walk = (parent: Node, around: Around): void => {
    for (const child of parent.childNodes) {
      if (child instanceof Text) {
        if (child.data !== "") pieces.push({ insert: child.data, attributes: around, node: child });
      } else if (child instanceof HTMLBRElement) pieces.push({ insert: "\n", attributes: around, node: child });
      else if (child instanceof HTMLElement) {
        const last = pieces.at(-1);
        if (BLOCK.test(child.tagName) && last && !last.insert.endsWith("\n")) {
          pieces.push({ insert: "\n", attributes: around });
          between.push(pieces.length - 1);
        }
        const { fontWeight, fontStyle, textDecoration, textDecorationLine } = child.style;
        walk(child, formatsIn(child.tagName, { fontWeight, fontStyle, textDecoration: `${textDecoration} ${textDecorationLine}` }, around));
      }
    }
  };
  walk(node, {});
  for (const index of between) {
    const [before, after] = [pieces[index - 1].attributes, pieces[index + 1]?.attributes];
    pieces[index].attributes = Object.fromEntries(FORMATS.map((format) => [format, before[format] === true && after?.[format] === true]));
  }
  return pieces;
}

/** The text in `node` with its formats, every line break included. */
export const readRuns = (node: Node): Run[] => normalizeRuns(piecesOf(node));

/** The characters `from` to `to` of a label, counted as `readRuns` does and both letters; undefined if it has no such. */
export function textRange(label: HTMLElement, from: number, to: number): Range | undefined {
  const range = document.createRange();
  let at = 0;
  let started = false;
  for (const { insert, node } of piecesOf(label)) {
    const end = at + insert.length;
    if (node instanceof Text && !started && from < end) {
      range.setStart(node, Math.max(0, from - at));
      started = true;
    }
    if (node instanceof Text && started && to <= end) {
      range.setEnd(node, Math.max(0, to - at));
      return range;
    }
    at = end;
  }
  return undefined;
}

/** The content of a label, without the line break browsers add at the end to show an empty last line. */
export function readLabel(label: HTMLElement): LabelContent {
  const runs = readRuns(label);
  const last = runs.at(-1);
  return contentOf(last?.insert.endsWith("\n") ? normalizeRuns([...runs.slice(0, -1), { ...last, insert: last.insert.slice(0, -1) }]) : runs);
}

export const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** The browser's command for each format. Deprecated, but nothing else formats text and keeps the browser's undo. */
export const FORMAT_COMMANDS: Record<Format, string> = { bold: "bold", italic: "italic", strike: "strikeThrough" };

/** Runs an editing command on the selection; false if the browser does not know it. */
export const command = (name: string, value?: string): boolean => typeof document.execCommand === "function" && document.execCommand(name, false, value);
/** Whether the selected text has `format`, or the text typed next. */
export const isOn = (format: Format): boolean => typeof document.queryCommandState === "function" && document.queryCommandState(FORMAT_COMMANDS[format]);

/** How many characters of `label`, line breaks included, are before `offset` in `node`. */
export function charactersBefore(label: HTMLElement, node: Node, offset: number): number {
  const before = document.createRange();
  before.selectNodeContents(label);
  before.setEnd(node, offset);
  return readRuns(before.cloneContents()).reduce((sum, run) => sum + run.insert.length, 0);
}

/** For each character of `runs`, whether it has `format`. */
const formatByCharacter = (runs: Run[], format: Format): boolean[] =>
  runs.flatMap((run) => Array.from({ length: run.insert.length }, () => run.attributes?.[format] === true));

/** The stretches of `text` whose letters have `shown` unlike `wanted`; line breaks between two such letters belong to them. */
function wrongStretches(text: string, shown: boolean[], wanted: boolean[]): [number, number][] {
  const stretches: [number, number][] = [];
  let isWrong = false;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\n") continue;
    const wrong = shown[i] !== wanted[i];
    if (wrong && isWrong && shown[stretches.at(-1)![1] - 1] === shown[i]) stretches.at(-1)![1] = i + 1;
    else if (wrong) stretches.push([i, i + 1]);
    isWrong = wrong;
  }
  return stretches;
}

/** Puts the cursor after `offset` characters of `label`, counted as `readRuns` does. */
function placeCursor(label: HTMLElement, offset: number): void {
  const selection = window.getSelection();
  let at = 0;
  for (const { insert, node } of piecesOf(label)) {
    if (node instanceof Text && offset <= at + insert.length) {
      selection?.collapse(node, Math.max(0, offset - at));
      return;
    }
    if (node instanceof HTMLBRElement && offset === at) {
      selection?.collapse(node.parentNode, [...node.parentNode!.childNodes].indexOf(node));
      return;
    }
    at += insert.length;
  }
  selection?.selectAllChildren(label);
  selection?.collapseToEnd();
}

/**
 * Inserts pasted text at the cursor of `label`, which is being edited. Text copied with formatting keeps its own
 * formats, whatever surrounds it; other text takes those at the cursor, as typing does. It is inserted as plain text and
 * then formatted, since the page's policy allows no HTML, so undoing it can take more than one step while the label is
 * still edited. The first format is set before inserting, which costs no step.
 */
export function insertPasted(label: HTMLElement, pasted: string, html: string): void {
  const text = pasted.replace(/\r\n?/g, "\n");
  const selection = window.getSelection();
  if (text === "" || !selection || selection.rangeCount === 0) return;
  const here: Run = { insert: text, attributes: Object.fromEntries(FORMATS.filter(isOn).map((format) => [format, true])) };
  const runs = html === "" ? [here] : (pastedRuns(text, html) ?? [{ insert: text }]);
  if (selection.isCollapsed) {
    for (const format of FORMATS) if (isOn(format) !== (runs[0].attributes?.[format] === true)) command(FORMAT_COMMANDS[format]);
  }
  const { startContainer, startOffset } = selection.getRangeAt(0);
  const start = charactersBefore(label, startContainer, startOffset);
  command("insertText", text);
  let reselected = false;
  for (const format of FORMATS) {
    const shown = formatByCharacter(readRuns(label), format).slice(start, start + text.length);
    for (const [from, to] of wrongStretches(text, shown, formatByCharacter(runs, format))) {
      const range = textRange(label, start + from, start + to);
      if (!range) continue;
      selection.removeAllRanges();
      selection.addRange(range);
      command(FORMAT_COMMANDS[format]);
      reselected = true;
    }
  }
  if (reselected) {
    placeCursor(label, start + text.length);
  }
}
