import { fromBase64, toBase64 } from "./base64";
import { hasText, type Item } from "./model";
import { isValidItem } from "./sanitize";

/**
 * Copied Tafel items travel in `text/html`, the one format every browser and Safari's async Clipboard API accept: the
 * items' JSON, base64 encoded, in a `data-tafel` attribute around their text, one paragraph per item. Other apps
 * paste the paragraphs (rich text) or `text` (plain text).
 */
const MARKER = /data-tafel="([A-Za-z0-9+/=]*)"/;

const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export type ClipboardContent = { html: string; text: string };

/** `items` for the clipboard: `html` carries them for Tafel, `text` their texts, one line per item, for everything else. */
export function clipboardContent(items: Item[]): ClipboardContent {
  const texts = items.filter(hasText).map((item) => item.text);
  const paragraphs = texts.map((text) => `<p>${escapeHtml(text).replace(/\n/g, "<br>")}</p>`).join("");
  const data = toBase64(new TextEncoder().encode(JSON.stringify(items)));
  return { html: `<div data-tafel="${data}">${paragraphs}</div>`, text: texts.join("\n") };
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
