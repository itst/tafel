import type { Format, Run } from "./model";
import { contentOf, FORMATS, normalizeRuns, type LabelContent, type LooseRun } from "./runs";

type Around = Partial<Record<Format, boolean>>;

/** The tag each format is drawn with. Tags, not classes, so text copied out of a label takes its formats along. */
export const FORMAT_TAGS: Record<Format, "b" | "i" | "s"> = { bold: "b", italic: "i", strike: "s" };

/** Elements that start on a line of their own. */
const BLOCK = /^(DIV|P|LI|UL|OL|H[1-6]|BLOCKQUOTE|PRE)$/;
const NOT_SHOWN = /^(STYLE|SCRIPT|TITLE)$/;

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

/**
 * The formats inside `element`, given those `around` it, from its tag and inline styles: browsers use both, and so do
 * the pages text is copied from. A line through text cannot be taken off by an element inside.
 */
function formatsIn(element: HTMLElement, around: Around): Around {
  const { fontWeight, fontStyle, textDecoration, textDecorationLine } = element.style;
  const tag = element.tagName;
  const bold = fontWeight ? fontWeight === "bold" || fontWeight === "bolder" || Number(fontWeight) >= 600 : /^(B|STRONG)$/.test(tag) || around.bold;
  const italic = fontStyle ? fontStyle !== "normal" : /^(I|EM)$/.test(tag) || around.italic;
  const strike = around.strike || /^(S|STRIKE|DEL)$/.test(tag) || /line-through/.test(`${textDecoration} ${textDecorationLine}`);
  return { bold, italic, strike };
}

/** The text in `node` with its formats, every line break included. */
export function readRuns(node: Node): Run[] {
  const runs: LooseRun[] = [];
  let last = "";
  const add = (insert: string, attributes: Around): void => {
    if (insert === "") return;
    runs.push({ insert, attributes });
    last = insert;
  };
  const walk = (parent: Node, around: Around): void => {
    for (const child of parent.childNodes) {
      if (child instanceof Text) add(child.data, around);
      else if (child instanceof HTMLBRElement) add("\n", around);
      else if (child instanceof HTMLElement) {
        if (BLOCK.test(child.tagName) && last !== "" && !last.endsWith("\n")) add("\n", around);
        walk(child, formatsIn(child, around));
      }
    }
  };
  walk(node, {});
  return normalizeRuns(runs);
}

/** The content of a label, without the line break browsers add at the end to show an empty last line. */
export function readLabel(label: HTMLElement): LabelContent {
  const runs = readRuns(label);
  const last = runs.at(-1);
  return contentOf(last?.insert.endsWith("\n") ? normalizeRuns([...runs.slice(0, -1), { ...last, insert: last.insert.slice(0, -1) }]) : runs);
}

/**
 * `text` with the formats `html` gives it. The plain text decides letters, spaces and lines. The HTML, which nothing
 * loads or runs, is only asked how each letter is formatted; undefined if the two do not hold the same letters.
 */
export function pastedRuns(text: string, html: string): Run[] | undefined {
  const letters: { letter: string; formats: Around }[] = [];
  const walk = (parent: Node, around: Around): void => {
    for (const child of parent.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        for (const letter of (child as Text).data) if (letter.trim() !== "") letters.push({ letter, formats: around });
      } else if (child.nodeType === Node.ELEMENT_NODE && !NOT_SHOWN.test((child as HTMLElement).tagName)) {
        const element = child as HTMLElement;
        walk(element, element.style ? formatsIn(element, around) : around);
      }
    }
  };
  walk(new DOMParser().parseFromString(html, "text/html").body, {});
  const runs: LooseRun[] = [];
  let index = 0;
  for (const char of text) {
    if (char.trim() !== "") {
      if (letters[index]?.letter !== char) return undefined;
      runs.push({ insert: char, attributes: letters[index++].formats });
      continue;
    }
    // Space has a format only between two letters that both have it.
    const [before, after] = [letters[index - 1]?.formats, letters[index]?.formats];
    runs.push({ insert: char, attributes: Object.fromEntries(FORMATS.map((format) => [format, before?.[format] === true && after?.[format] === true])) });
  }
  return index === letters.length ? normalizeRuns(runs) : undefined;
}

export const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Inserts pasted text at the cursor of `label`, which is being edited, as one step of the browser's undo. Text copied
 * with formatting keeps its own formats, whatever surrounds it; other text takes those at the cursor, as typing does.
 */
export function insertPasted(label: HTMLElement, pasted: string, html: string): void {
  const text = pasted.replace(/\r\n?/g, "\n");
  const selection = window.getSelection();
  if (text === "" || !selection || selection.rangeCount === 0) return;
  if (html === "" && !text.includes("\n")) {
    document.execCommand("insertText", false, text);
    return;
  }
  const here = { bold: document.queryCommandState("bold"), italic: document.queryCommandState("italic"), strike: document.queryCommandState("strikeThrough") };
  const runs: LooseRun[] = html === "" ? [{ insert: text, attributes: here }] : (pastedRuns(text, html) ?? [{ insert: text }]);
  const range = selection.getRangeAt(0);
  const rest = document.createRange();
  rest.selectNodeContents(label);
  rest.setStart(range.endContainer, range.endOffset);
  const atEnd = rest.toString() === "";
  // Both styles are always given, or the text would take on the formats around it.
  const markup = runs.map(({ insert, attributes }) => {
    const lines = escapeHtml(insert).replace(/\n/g, "<br>");
    const style = `font-weight:${attributes?.bold ? 700 : 400};font-style:${attributes?.italic ? "italic" : "normal"}`;
    return `<span style="${style}">${attributes?.strike ? `<s>${lines}</s>` : lines}</span>`;
  });
  document.execCommand("insertHTML", false, markup.join(""));
  // Firefox adds the <br> that shows an empty last line itself, other browsers do not.
  if (atEnd && text.endsWith("\n") && !readLabel(label).text.endsWith(text)) label.append(document.createElement("br"));
}
