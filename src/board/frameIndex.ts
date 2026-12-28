import { containsBox, frameBox, type Box, type FrameItem, type Item } from "./model";
import { t } from "../i18n";

export type FrameEntry = {
  id: string;
  title: string;
  color: string;
  depth: number;
  /** The frame around it, if any. */
  parent?: string;
};

/** Something with a place on the board and in the z-order. */
type Laid = { box: Box; index: number };
type Node = Laid & { frame: FrameItem; children: Node[] };

const area = (box: Box): number => box.w * box.h;

/** The title shown for a frame: whitespace collapsed to single spaces, "Frame" (translated) when empty. */
export function frameTitle(frame: FrameItem): string {
  return frame.text.replace(/\s+/g, " ").trim() || t("Frame");
}

/** The board's frames, in z-order. */
export function frameItems(items: Item[]): FrameItem[] {
  return items.filter((item): item is FrameItem => item.kind === "frame");
}

/** True when both lists hold the same frame objects in the same order, i.e. the outline cannot have changed. */
export function sameFrames(a: readonly FrameItem[], b: readonly FrameItem[]): boolean {
  return a.length === b.length && a.every((frame, i) => frame === b[i]);
}

/**
 * Reading order of siblings: by top, grouped into rows (a sibling joins the row when its top is within half the
 * smaller height of the row's first), each row left to right, ties in z-order.
 */
export function readingOrder<T extends Laid>(nodes: T[]): T[] {
  const byTop = [...nodes].sort((a, b) => a.box.y - b.box.y || a.index - b.index);
  const rows: T[][] = [];
  for (const node of byTop) {
    const row = rows.at(-1);
    const first = row?.[0];
    if (row && first && Math.abs(node.box.y - first.box.y) < Math.min(first.box.h, node.box.h) / 2) row.push(node);
    else rows.push([node]);
  }
  return rows.flatMap((row) => row.sort((a, b) => a.box.x - b.box.x || a.index - b.index));
}

/** Siblings in the order people gave them; those without one follow, in reading order. */
function listOrder(nodes: Node[]): Node[] {
  const given = (node: Node): number => node.frame.order ?? Number.MAX_VALUE;
  return readingOrder(nodes).sort((a, b) => given(a) - given(b));
}

/**
 * The board's frames as a table of contents, in the order people gave them, else in reading order. A frame is nested under the smallest frame that
 * contains it (title bands included) and has a strictly larger area, so identical frames stay siblings.
 */
export function frameOutline(items: Item[]): FrameEntry[] {
  const nodes: Node[] = items.flatMap((item, index) =>
    item.kind === "frame" ? [{ frame: item, box: frameBox(item), index, children: [] }] : [],
  );
  const roots: Node[] = [];
  for (const node of nodes) {
    let parent: Node | undefined;
    for (const other of nodes) {
      if (area(other.box) <= area(node.box) || !containsBox(other.box, node.box)) continue;
      if (!parent || area(other.box) < area(parent.box)) parent = other;
    }
    (parent ? parent.children : roots).push(node);
  }
  const entries: FrameEntry[] = [];
  const visit = (siblings: Node[], depth: number, parent?: string): void => {
    for (const node of listOrder(siblings)) {
      entries.push({
        id: node.frame.id,
        title: frameTitle(node.frame),
        color: node.frame.color,
        depth,
        ...(parent === undefined ? {} : { parent }),
      });
      visit(node.children, depth + 1, node.frame.id);
    }
  };
  visit(roots, 0);
  return entries;
}

/**
 * The items with frame `id` listed before its sibling `before`, or last among its siblings. All siblings get their
 * place as `order`, so later moves on the board do not change the list. The same array when the list would not change
 * or `before` is no sibling.
 */
export function moveFrame(items: Item[], id: string, before: string | undefined): Item[] {
  const outline = frameOutline(items);
  const moved = outline.find((entry) => entry.id === id);
  if (!moved || before === id) return items;
  const siblings = outline.filter((entry) => entry.parent === moved.parent).map((entry) => entry.id);
  const others = siblings.filter((sibling) => sibling !== id);
  const at = before === undefined ? others.length : others.indexOf(before);
  if (at < 0 || siblings[at] === id) return items;
  const places = new Map([...others.slice(0, at), id, ...others.slice(at)].map((sibling, place) => [sibling, place]));
  return items.map((item) => {
    const order = places.get(item.id);
    return item.kind !== "frame" || order === undefined || item.order === order ? item : { ...item, order };
  });
}

/**
 * The frame a board starts with: the first in the list that holds no other frame, so a frame drawn around all
 * the others does not count. Undefined on a board without frames.
 */
export function firstFrame(items: Item[]): FrameItem | undefined {
  const outline = frameOutline(items);
  const first = outline.find((entry, index) => (outline[index + 1]?.depth ?? 0) <= entry.depth);
  return first && frameItems(items).find((frame) => frame.id === first.id);
}

/** An inner frame is "you are here" instead of its container when it fills at least this share of the view. */
export const NESTED_SHARE = 0.4;

function overlapArea(a: Box, b: Box): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/**
 * The id of the frame the user is looking at: the frame covering the largest share of `visible` (ties: the smaller
 * frame), or the smallest frame inside it that covers at least `NESTED_SHARE`. Undefined when no frame is visible.
 */
export function currentFrame(items: Item[], visible: Box): string | undefined {
  if (visible.w <= 0 || visible.h <= 0) return undefined;
  const visibleArea = area(visible);
  const shown = items.flatMap((item) => {
    if (item.kind !== "frame") return [];
    const box = frameBox(item);
    const coverage = overlapArea(box, visible) / visibleArea;
    return coverage > 0 ? [{ id: item.id, box, coverage }] : [];
  });
  let best = shown[0];
  for (const frame of shown) {
    if (frame.coverage > best.coverage || (frame.coverage === best.coverage && area(frame.box) < area(best.box))) {
      best = frame;
    }
  }
  if (!best) return undefined;
  let inner = best;
  for (const frame of shown) {
    if (frame.coverage < NESTED_SHARE || area(frame.box) >= area(inner.box)) continue;
    if (area(frame.box) < area(best.box) && containsBox(best.box, frame.box)) inner = frame;
  }
  return inner.id;
}
