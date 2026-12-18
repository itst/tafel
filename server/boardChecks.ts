import {
  CONNECTOR_ROUTES,
  containsBox,
  fillOpacityOf,
  isBoxItem,
  isItemId,
  isPlainObject,
  isValidItem,
  ITEM_FIELDS,
  outerBox,
  SHAPE_KINDS,
  type Box,
  type BoxItem,
  type FrameItem,
  type Item,
  type ShapeItem,
  type ShapeKind,
  type StickyItem,
  type TextItem,
} from "../shared/boardItems.ts";

export const MAX_DRAFT_ITEMS = 1000;
export const MAX_DRAFT_BYTES = 256 * 1024;
const MAX_NAME = 200;
const MAX_FINDINGS = 20;

export type CheckedBoard = { name: string; items: Item[] };
/** Errors say why a board cannot be stored, warnings what will probably not look right. Both are sentences for the assistant. */
export type CheckResult = { board: CheckedBoard; warnings: string[] } | { errors: string[] };

type Fields = Record<string, unknown>;
type Kind = keyof typeof ITEM_FIELDS;
type Rule = { optional?: true; says: string; holds: (value: unknown) => boolean };

const KINDS = Object.keys(ITEM_FIELDS).filter((kind) => kind !== "image");
const isKind = (value: unknown): value is Kind => typeof value === "string" && Object.hasOwn(ITEM_FIELDS, value);
const number = (min: number, max: number, says = `a number from ${min} to ${max}`): Rule => ({
  says: `must be ${says}`,
  holds: (value) => typeof value === "number" && value >= min && value <= max,
});
const oneOf = (values: readonly string[]): Rule => ({
  says: `must be one of ${values.map((value) => `"${value}"`).join(", ")}`,
  holds: (value) => values.some((one) => one === value),
});
const optional = (rule: Rule): Rule => ({ ...rule, optional: true });

const COLOR: Rule = { says: 'must look like "#1e88e5"', holds: (value) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) };
const TEXT: Rule = { says: "must be a text of at most 20000 characters", holds: (value) => typeof value === "string" && value.length <= 20_000 };
const PLACE = number(-10_000_000, 10_000_000, "a number");
const SIZE = number(0, 1_000_000, "a number, 0 or more");

const RULES: Record<string, Rule> = {
  x: PLACE,
  y: PLACE,
  w: SIZE,
  h: SIZE,
  vx: PLACE,
  vy: PLACE,
  vw: SIZE,
  vh: SIZE,
  text: TEXT,
  label: optional(TEXT),
  color: COLOR,
  fontSize: number(4, 400),
  shape: oneOf(SHAPE_KINDS),
  width: number(0.1, 100),
  lineColor: optional(COLOR),
  lineWidth: optional(number(0, 40)),
  fillOpacity: optional(number(0.1, 1)),
  order: optional(number(0, 1e9, "a number, 0 or more")),
  angle: optional(number(0, 360)),
  labelAt: optional(number(0, 1)),
  route: optional(oneOf(CONNECTOR_ROUTES)),
  ends: optional(oneOf(["both", "none"])),
  font: optional(oneOf(["mono"])),
  locked: optional({ says: "must be true or left out", holds: (value) => value === true }),
  group: optional({ says: "must be a text of at most 64 characters", holds: (value) => typeof value === "string" && value.length <= 64 }),
  from: { says: "must be the id of an item", holds: isItemId },
  to: { says: "must be the id of an item", holds: isItemId },
};

const INK_PATH: Rule = { says: 'must be one line with only the commands "M", "Q", "L" and "l" and numbers', holds: (value) => typeof value === "string" && /^[MQLl0-9.\-e ]*$/.test(value) };

const named = (item: Fields): string => `Item "${String(item.id)}" (${String(item.kind)})`;
const shown = (value: unknown): string => (value === undefined ? "but is missing" : `got ${JSON.stringify(value).slice(0, 80)}`);

/** Why `isValidItem` refuses `item`, whose id and kind are fine. */
function problem(item: Fields, kind: Kind): string {
  if (kind === "image") return `${named(item)}: photos are not possible in a draft.`;
  if (kind === "frame" && item.angle !== undefined) return `${named(item)}: a frame cannot have an angle.`;
  for (const field of Object.keys(ITEM_FIELDS[kind])) {
    const rule = kind === "ink" && field === "path" ? INK_PATH : RULES[field];
    if (!rule || (rule.optional && item[field] === undefined) || rule.holds(item[field])) continue;
    return `${named(item)}: ${field} ${rule.says}, ${shown(item[field])}.`;
  }
  if (kind === "icon") return `${named(item)}: path and evenOddPath must be SVG path data, one path per line, each starting with "M"; vw and vh must be more than 0.`;
  if (item.runs !== undefined) return `${named(item)}: runs must look like [{ "insert": "text", "attributes": { "bold": true } }].`;
  return `${named(item)} is not valid; see the guide.`;
}

/** The errors of `items`, taken one by one and then together. */
function findErrors(items: unknown[]): string[] {
  const errors: string[] = [];
  const seen = new Map<string, unknown>();
  items.forEach((item, index) => {
    const position = `Item number ${index + 1}`;
    if (!isPlainObject(item)) return errors.push(`${position} must be an object.`);
    if (!isItemId(item.id)) return errors.push(`${position}: id must be a text of 1 to 64 characters, ${shown(item.id)}.`);
    if (seen.has(item.id)) errors.push(`The id "${item.id}" is used twice; every item needs its own.`);
    seen.set(item.id, item.kind);
    if (!isKind(item.kind)) return errors.push(`Item "${item.id}": kind must be one of ${KINDS.join(", ")}, ${shown(item.kind)}.`);
    if (item.kind === "image" || !isValidItem(item)) errors.push(problem(item, item.kind));
  });
  for (const item of items) {
    if (!isPlainObject(item) || item.kind !== "connector") continue;
    for (const end of ["from", "to"]) {
      const id = item[end];
      if (!isItemId(id)) continue;
      if (!seen.has(id)) errors.push(`${named(item)}: ${end} is "${id}", but an item "${id}" does not exist.`);
      else if (seen.get(id) === "connector") errors.push(`${named(item)}: ${end} must be an item with a place on the board, but "${id}" is an arrow.`);
    }
  }
  return errors;
}

const DARK_TEXT = "#212121";
const OVERLAP = 4;
const PADDING = 12;
const READABLE_SIZE = 12;
const LETTER_WIDTH = 0.55;
const MONO_LETTER_WIDTH = 0.62;
const LINE_HEIGHT = 1.25;
const MIN_FILL_CONTRAST = 4.5;
const MIN_TEXT_CONTRAST = 3;
/** The part of a shape's width and height that has room for text, where that is not all of it. */
const ROOM: Partial<Record<ShapeKind, [number, number]>> = {
  diamond: [0.5, 0.5],
  triangle: [0.5, 0.5],
  star: [0.4, 0.4],
  cloud: [0.66, 0.6],
  speech: [1, 0.75],
};

type Labelled = StickyItem | TextItem | ShapeItem;

/** Roughly how many lines `text` takes at `size` in `width`, and how wide the widest is. */
function measured(item: Labelled, size: number, width: number): { lines: number; widest: number } {
  const letter = size * (item.font === "mono" ? MONO_LETTER_WIDTH : LETTER_WIDTH);
  let lines = 0;
  let widest = 0;
  for (const paragraph of item.text.split("\n")) {
    let used = 0;
    lines++;
    for (const word of paragraph.split(" ")) {
      const length = word.length * letter;
      if (used > 0 && used + letter + length > width) {
        lines++;
        used = 0;
      }
      used += (used > 0 ? letter : 0) + length;
      if (used > width) {
        lines += Math.ceil(used / width) - 1;
        widest = width;
        used %= width;
      }
      widest = Math.max(widest, used);
    }
  }
  return { lines, widest };
}

function textFits(item: Labelled): boolean {
  if (item.text.trim() === "") return true;
  if (item.kind === "text") return (measured(item, item.fontSize, item.w - 8).lines - 1) * item.fontSize * LINE_HEIGHT <= item.h;
  const [across, down] = item.kind === "shape" ? (ROOM[item.shape] ?? [1, 1]) : [1, 1];
  const size = Math.min(item.fontSize, READABLE_SIZE);
  const { lines } = measured(item, size, Math.max(item.w * across - 2 * PADDING, 1));
  return lines * size * LINE_HEIGHT <= item.h * down - 2 * PADDING;
}

/** The room `item` takes up; of a text only its letters count, since its box is often much wider. */
function roomOf(item: BoxItem): Box {
  if (item.kind !== "text" || item.angle) return outerBox(item);
  const { lines, widest } = measured(item, item.fontSize, item.w - 8);
  return { x: item.x, y: item.y, w: Math.min(item.w, widest + 8), h: lines * item.fontSize * LINE_HEIGHT };
}

const channels = (color: string): number[] => [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16) / 255);
const luminance = (rgb: number[]): number => {
  const [r, g, b] = rgb.map((value) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
function contrast(first: number[], second: number[]): number {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}
/** The color people see where `item` is filled, over a white board. */
const fillOf = (item: StickyItem | ShapeItem | FrameItem): number[] => {
  const opacity = item.kind === "sticky" ? 1 : fillOpacityOf(item);
  return channels(item.color).map((value) => value * opacity + 1 - opacity);
};

function colorWarning(item: Labelled, backgrounds: (ShapeItem | FrameItem)[]): string | undefined {
  if (item.text.trim() === "") return undefined;
  if (item.kind !== "text") {
    return contrast(channels(DARK_TEXT), fillOf(item)) < MIN_FILL_CONTRAST ? `${named(item)}: the fill ${item.color} is too dark for its dark text.` : undefined;
  }
  const room = roomOf(item);
  const behind = backgrounds.filter((one) => containsBox(one, room)).sort((a, b) => a.w * a.h - b.w * b.h)[0];
  const background = behind ? fillOf(behind) : [1, 1, 1];
  return contrast(channels(item.color), background) < MIN_TEXT_CONTRAST
    ? `${named(item)}: the letters in ${item.color} are hard to read on ${behind ? `"${behind.id}"` : "the board"}.`
    : undefined;
}

const reachesOut = (inner: Box, outer: Box): boolean =>
  inner.x < outer.x - OVERLAP || inner.y < outer.y - OVERLAP || inner.x + inner.w > outer.x + outer.w + OVERLAP || inner.y + inner.h > outer.y + outer.h + OVERLAP;

function outOfFrame(item: BoxItem, frames: FrameItem[]): string | undefined {
  const room = roomOf(item);
  const middle = { x: room.x + room.w / 2, y: room.y + room.h / 2, w: 0, h: 0 };
  const frame = frames.find((one) => one !== item && containsBox(one, middle) && one.w * one.h >= room.w * room.h && reachesOut(room, one));
  return frame && `${named(item)}: "${item.id}" sticks out of frame "${frame.id}".`;
}

const isLabelled = (item: Item): item is Labelled => item.kind === "sticky" || item.kind === "text" || item.kind === "shape";
/** Shapes without text are parts of a drawing, which may lie on each other. */
const needsRoom = (item: Item): item is Labelled => isLabelled(item) && item.text.trim() !== "";

function overlaps(items: Labelled[]): string[] {
  const placed = items.map((item) => ({ item, box: roomOf(item) })).sort((a, b) => a.box.x - b.box.x);
  const found: string[] = [];
  placed.forEach(({ item, box }, index) => {
    for (let next = index + 1; next < placed.length && placed[next].box.x < box.x + box.w - OVERLAP; next++) {
      const { item: other, box: second } = placed[next];
      if (item.group !== undefined && item.group === other.group) continue;
      const across = Math.min(box.x + box.w, second.x + second.w) - Math.max(box.x, second.x);
      const down = Math.min(box.y + box.h, second.y + second.h) - Math.max(box.y, second.y);
      if (across <= OVERLAP || down <= OVERLAP) continue;
      const inside = containsBox(box, second) || containsBox(second, box);
      if (inside && !(item.kind === "sticky" && other.kind === "sticky")) continue;
      found.push(`"${item.id}" and "${other.id}" partly cover each other.`);
    }
  });
  return found;
}

/** Fields Tafel does not know, which it would ignore without a word. */
const unknownFields = (item: Fields): string[] => Object.keys(item).filter((field) => !Object.hasOwn(ITEM_FIELDS[item.kind as Kind], field));

function findWarnings(items: Item[]): string[] {
  const frames = items.filter((item) => item.kind === "frame");
  const backgrounds = items.filter((item) => item.kind === "frame" || item.kind === "shape");
  const single = items.flatMap((item) => {
    const found = unknownFields(item).map((field) => `${named(item)}: unknown field "${field}" was ignored.`);
    if ("runs" in item && item.runs && item.runs.map((run) => run.insert).join("") !== (item.kind === "connector" ? item.label : item.text)) {
      found.push(`${named(item)}: the runs do not hold exactly its text, so the formatting is not shown.`);
    }
    if (isBoxItem(item)) found.push(...[outOfFrame(item, frames)].filter((text) => text !== undefined));
    if (isLabelled(item)) {
      if (!textFits(item)) found.push(`${named(item)}: the text probably does not fit; make the item larger or the text shorter.`);
      found.push(...[colorWarning(item, backgrounds)].filter((text) => text !== undefined));
    }
    return found;
  });
  return [...single, ...overlaps(items.filter(needsRoom))];
}

const shortened = (findings: string[]): string[] =>
  findings.length > MAX_FINDINGS ? [...findings.slice(0, MAX_FINDINGS), `And ${findings.length - MAX_FINDINGS} more.`] : findings;

/** Whether `items` make a board Tafel can show, and what is probably not as it was meant. */
export function checkBoard(name: unknown, items: unknown): CheckResult {
  if (typeof name !== "string" || name.trim() === "" || name.length > MAX_NAME) return { errors: [`name must be a text of 1 to ${MAX_NAME} characters.`] };
  if (!Array.isArray(items)) return { errors: ["items must be a list of items."] };
  if (items.length > MAX_DRAFT_ITEMS) return { errors: [`A draft can have at most ${MAX_DRAFT_ITEMS} items, got ${items.length}.`] };
  const bytes = new TextEncoder().encode(JSON.stringify({ name, items })).length;
  if (bytes > MAX_DRAFT_BYTES) return { errors: [`A draft can have at most ${MAX_DRAFT_BYTES / 1024} KB, got ${Math.ceil(bytes / 1024)} KB.`] };
  const errors = findErrors(items);
  if (errors.length > 0) return { errors: shortened(errors) };
  return { board: { name: name.trim(), items }, warnings: shortened(findWarnings(items)) };
}

export type Changes = { name?: string; add?: unknown[]; update?: Fields[]; remove?: string[] };

/** `item` with the fields of `patch`; null removes a field. */
const patched = (item: Item, patch: Fields): Fields => Object.fromEntries(Object.entries({ ...item, ...patch }).filter(([, value]) => value !== null));

/** `board` after `changes`, which are applied in the order remove, update, add; added items go on top. Arrows of a removed item go too. */
export function changeBoard(board: CheckedBoard, { name = board.name, add = [], update = [], remove = [] }: Changes): CheckResult {
  if (!Array.isArray(add)) return { errors: ["add must be a list of items."] };
  if (!Array.isArray(update) || !update.every(isPlainObject)) return { errors: ['update must be a list such as [{ "id": "boat", "color": "#2e7d32" }].'] };
  if (!Array.isArray(remove) || !remove.every(isItemId)) return { errors: ["remove must be a list of ids."] };
  const known = new Map(board.items.map((item) => [item.id, item]));
  const gone = new Set(remove);
  const left = board.items.filter((item) => !gone.has(item.id) && !(item.kind === "connector" && (gone.has(item.from) || gone.has(item.to))));
  const kept = new Map<string, unknown>(left.map((item) => [item.id, item]));
  const errors = remove.filter((id) => !known.has(id)).map((id) => `remove: there is no item "${id}".`);
  for (const patch of update) {
    const item = isItemId(patch.id) ? (kept.get(patch.id) as Item | undefined) : undefined;
    if (!item) errors.push(`update: there is no item ${JSON.stringify(patch.id)}.`);
    else if (patch.kind !== undefined && patch.kind !== item.kind) errors.push(`update: the kind of "${item.id}" cannot change; remove it and add a new item.`);
    else kept.set(item.id, patched(item, patch));
  }
  if (errors.length > 0) return { errors: shortened(errors) };
  return checkBoard(name, [...kept.values(), ...add]);
}
