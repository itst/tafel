import { fromBase64, toBase64 } from "../base64";
import { escapeHtml, FORMAT_TAGS } from "../canvas/labelDom";
import { hasText, type Item, type Run } from "./model";
import { FORMATS, runsOf } from "./runs";
import { isValidItem } from "./sanitize";

/**
 * Copied Tafel items travel in `text/html`, the one format every browser and Safari's async Clipboard API accept: the
 * items' JSON, base64 encoded, in a `data-tafel` attribute around their text, one paragraph per item. Other apps
 * paste the paragraphs (rich text) or `text` (plain text).
 */
const MARKER = /data-tafel="([A-Za-z0-9+/=]*)"/;

/** A run as HTML, its formats as tags. */
export function runHtml({ insert, attributes }: Run): string {
  const tags = FORMATS.filter((format) => attributes?.[format]).map((format) => FORMAT_TAGS[format]);
  const open = tags.map((tag) => `<${tag}>`).join("");
  const close = [...tags].reverse().map((tag) => `</${tag}>`).join("");
  return `${open}${escapeHtml(insert).replace(/\n/g, "<br>")}${close}`;
}

export type ClipboardContent = { html: string; text: string };

/** `items` for the clipboard: `html` carries them for Tafel, `words` (else their texts, one line per item) is for everything else. */
export function clipboardContent(items: Item[], words?: ClipboardContent): ClipboardContent {
  const labelled = items.filter(hasText);
  const paragraphs = labelled.map((item) => `<p>${runsOf(item).map(runHtml).join("")}</p>`).join("");
  const data = toBase64(new TextEncoder().encode(JSON.stringify(items)));
  return { html: `<div data-tafel="${data}">${words?.html ?? paragraphs}</div>`, text: words?.text ?? labelled.map((item) => item.text).join("\n") };
}

/** The JSON that `clipboardContent` put into `html`, or undefined if `html` carries none. */
export function itemsFromHtml(html: string): string | undefined {
  const match = MARKER.exec(html);
  if (!match) return undefined;
  try {
    return new TextDecoder().decode(fromBase64(match[1]));
  } catch {
    return undefined;
  }
}

/** The valid items in `json` (copied from a Tafel board); none if it is not a JSON array. */
export function itemsFromJson(json: string): Item[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  return Array.isArray(parsed) ? parsed.filter(isValidItem) : [];
}
