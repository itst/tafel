import { language, t } from "./i18n";

/**
 * Translates the static page. `index.html` stays plain English and needs no keys: every element that holds text
 * directly is one message, named by that text. Elements inside the text appear in the message as numbered tags,
 * `<0>…</0>` with their own text and `<0/>` for those translated on their own (keys, fields, icons, anything empty),
 * so a translation can move them: `hold <0/>` becomes `<0/> gedrückt halten`. Fields and icons at either end stay
 * where they are and are left out. `translate="no"` keeps an element and everything in it as written.
 * Only text nodes are written and existing elements moved, never markup, so Trusted Types have nothing to object to.
 */

const ATTRIBUTES = ["title", "aria-label", "placeholder"] as const;
const OWN_MESSAGE_TAGS = new Set(["KBD", "INPUT", "SELECT", "TEXTAREA", "SVG", "BR", "HR", "IMG"]);
const EDGE_TAGS = new Set(["INPUT", "SELECT", "TEXTAREA", "SVG", "BR", "HR", "IMG"]);
const SKIPPED_TAGS = new Set(["SCRIPT", "STYLE", "SVG"]);
const WORD = /\p{L}{2}/u;
const TOKEN = /<(\d+)>|<\/(\d+)>|<(\d+)\/>|([^<]+)/g;

/** What needs translating is told by a word in it: "100%", "+" and single key letters are the same everywhere. */
export const hasWords = (text: string | null): boolean => WORD.test(text ?? "");

const isElement = (node: Node): node is Element => node.nodeType === 1;
const isText = (node: Node): boolean => node.nodeType === 3;
const tagOf = (element: Element): string => element.tagName.toUpperCase();
const isKept = (element: Element): boolean => element.getAttribute("translate") === "no";
const standsAlone = (element: Element): boolean => OWN_MESSAGE_TAGS.has(tagOf(element)) || isKept(element) || !hasWords(element.textContent);
const normalized = (text: string): string => text.replace(/\s+/g, " ");

/** One message of the page: `element`'s child nodes `first` to `last`, with the elements its numbered tags stand for. */
export type Unit = { key: string; element: Element; first: number; last: number; parts: Element[] };

function serialize(nodes: Node[], parts: Element[]): string {
  return nodes
    .map((node) => {
      if (isText(node)) return normalized(node.textContent ?? "");
      if (!isElement(node)) return "";
      const index = parts.push(node) - 1;
      return standsAlone(node) ? `<${index}/>` : `<${index}>${serialize([...node.childNodes], parts)}</${index}>`;
    })
    .join("");
}

function unitOf(element: Element): Unit | undefined {
  const nodes = [...element.childNodes];
  if (!nodes.some((node) => isText(node) && hasWords(node.textContent))) return undefined;
  const inMessage = (node: Node): boolean => (isText(node) ? (node.textContent ?? "").trim() !== "" : isElement(node) && !EDGE_TAGS.has(tagOf(node)));
  const first = nodes.findIndex(inMessage);
  const last = nodes.length - 1 - [...nodes].reverse().findIndex(inMessage);
  const parts: Element[] = [];
  const key = serialize(nodes.slice(first, last + 1), parts).trim();
  return { key, element, first, last, parts };
}

/** The page's messages below `root`, outermost first. */
export function unitsIn(root: Element): Unit[] {
  if (SKIPPED_TAGS.has(tagOf(root)) || isKept(root)) return [];
  const unit = unitOf(root);
  const inside = unit ? [...unit.parts.filter(standsAlone), ...[...root.children].filter((child) => !unit.parts.includes(child))] : [...root.children];
  return [...(unit ? [unit] : []), ...inside.flatMap(unitsIn)];
}

/** Every translated attribute below `root`, as the element, the attribute's name and its English text. */
export function attributesIn(root: Element): { element: Element; name: string; text: string }[] {
  return [root, ...root.querySelectorAll("*")].flatMap((element) =>
    element.closest('[translate="no"]')
      ? []
      : ATTRIBUTES.flatMap((name) => {
          const text = element.getAttribute(name);
          return text !== null && hasWords(text) ? [{ element, name, text }] : [];
        }),
  );
}

/** Every English text of the page below `root` that a dictionary has to hold. */
export function pageMessages(root: Element): string[] {
  return [...new Set([...unitsIn(root).map((unit) => unit.key), ...attributesIn(root).map((attribute) => attribute.text)])];
}

/** The numbers of the tags in a message or its translation, sorted, each tag once however it is written. */
export function tagsOf(message: string): string[] {
  return [...message.matchAll(/<(\d+)\/?>/g)].map((match) => match[1]).sort();
}

/** The child nodes `translation` describes, built from `parts`; nothing when it does not use each part exactly once, well nested. */
function build(translation: string, parts: Element[], document: Document): Node[] | undefined {
  const top: Node[] = [];
  const open: { index: number; nodes: Node[] }[] = [];
  const used = new Set<number>();
  const current = (): Node[] => open.at(-1)?.nodes ?? top;
  const take = (index: number): boolean => index < parts.length && !used.has(index) && Boolean(used.add(index));
  for (const [, opened, closed, alone, text] of translation.matchAll(TOKEN)) {
    if (text !== undefined) current().push(document.createTextNode(text));
    else if (alone !== undefined) {
      if (!take(Number(alone))) return undefined;
      current().push(parts[Number(alone)]);
    } else if (opened !== undefined) {
      if (!take(Number(opened)) || standsAlone(parts[Number(opened)])) return undefined;
      open.push({ index: Number(opened), nodes: [] });
    } else {
      const done = open.pop();
      if (!done || done.index !== Number(closed)) return undefined;
      current().push(parts[done.index]);
      parts[done.index].replaceChildren(...done.nodes);
    }
  }
  return open.length === 0 && used.size === parts.length ? top : undefined;
}

function applyUnit(unit: Unit, translate: (text: string) => string): void {
  const translation = translate(unit.key);
  if (translation === unit.key) return;
  const nodes = [...unit.element.childNodes];
  const range = nodes.slice(unit.first, unit.last + 1);
  const spaceBefore = unit.first > 0 && /^\s/.test(range[0].textContent ?? "");
  const spaceAfter = unit.last < nodes.length - 1 && /\s$/.test(range.at(-1)?.textContent ?? "");
  const snapshot = unit.parts.map((part) => [...part.childNodes]);
  const built = build(translation, unit.parts, unit.element.ownerDocument);
  if (!built) {
    unit.parts.forEach((part, index) => standsAlone(part) || part.replaceChildren(...snapshot[index]));
    return;
  }
  const after = nodes[unit.last + 1] ?? null;
  for (const node of range) if (node.parentNode === unit.element) unit.element.removeChild(node);
  const document = unit.element.ownerDocument;
  const content = [...(spaceBefore ? [document.createTextNode(" ")] : []), ...built, ...(spaceAfter ? [document.createTextNode(" ")] : [])];
  for (const node of content) unit.element.insertBefore(node, after);
}

/** Replaces every message and translated attribute below `root` with what `translate` answers for its English text. */
export function localize(root: Element, translate: (text: string) => string): void {
  for (const { element, name, text } of attributesIn(root)) {
    const translation = translate(text);
    if (translation !== text) element.setAttribute(name, translation);
  }
  for (const unit of unitsIn(root)) applyUnit(unit, translate);
}

/** Puts the page into this page load's language; English pages are left untouched. */
export function localizePage(page: Document): void {
  page.documentElement.lang = language;
  if (language === "en") return;
  localize(page.body, t);
  page.documentElement.style.setProperty("--label-hint", JSON.stringify(t("Add a label")));
}
