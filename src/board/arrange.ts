import { boundsOf, containsBox, intersects, isBoxItem, isLocked, keepsAspect, MIN_SIZE, type Box, type BoxItem, type Item, type Point } from "./model";
import { withFrameContents } from "./ops";
import { outerBox } from "./rotation";

export type AlignEdge = "left" | "center" | "right" | "top" | "middle" | "bottom";
export type ArrangeAction = { align: AlignEdge } | { distribute: "x" | "y" } | "grid" | "same-size";

export const GRID_GAP = 20;

type Offset = { dx: number; dy: number };

/** Selected unlocked box items that are not inside another selected frame; each moves as one unit, a frame with its contents. */
export function arrangeUnits(items: Item[], ids: ReadonlySet<string>): BoxItem[] {
  const selected = items.filter((item): item is BoxItem => isBoxItem(item) && ids.has(item.id) && !isLocked(item));
  const frames = selected.filter((item) => item.kind === "frame");
  return selected.filter((item) => !frames.some((frame) => frame.id !== item.id && containsBox(frame, item)));
}

/** An arrange unit, or two or more selected units of one group joined into their bounding box. */
type Block = Box & { members: BoxItem[] };

function arrangeBlocks(items: Item[], ids: ReadonlySet<string>): Block[] {
  const units = arrangeUnits(items, ids);
  const byGroup = new Map<string, BoxItem[]>();
  for (const unit of units) {
    if (unit.group === undefined) continue;
    const members = byGroup.get(unit.group);
    if (members) members.push(unit);
    else byGroup.set(unit.group, [unit]);
  }
  const blocks: Block[] = [];
  const done = new Set<string>();
  for (const unit of units) {
    const members = unit.group === undefined ? [unit] : byGroup.get(unit.group)!;
    if (members.length < 2) {
      const { x, y, w, h } = outerBox(unit);
      blocks.push({ x, y, w, h, members: [unit] });
    } else if (!done.has(unit.group!)) {
      done.add(unit.group!);
      blocks.push({ ...boundsOf(members)!, members });
    }
  }
  return blocks;
}

function moveBlocks(items: Item[], offsets: Map<Block, Offset>): Item[] {
  const byId = new Map<string, Offset>();
  for (const [block, offset] of offsets) {
    if (offset.dx === 0 && offset.dy === 0) continue;
    for (const unit of block.members) {
      const members = unit.kind === "frame" ? withFrameContents(items, new Set([unit.id])) : [unit.id];
      for (const id of members) if (!byId.has(id)) byId.set(id, offset);
    }
  }
  if (byId.size === 0) return items;
  return items.map((item) => {
    const offset = byId.get(item.id);
    return offset && isBoxItem(item) ? { ...item, x: item.x + offset.dx, y: item.y + offset.dy } : item;
  });
}

function placeBlocks(items: Item[], blocks: Block[], place: (block: Block) => { x: number; y: number }): Item[] {
  return moveBlocks(
    items,
    new Map(
      blocks.map((block) => {
        const target = place(block);
        return [block, { dx: target.x - block.x, dy: target.y - block.y }];
      }),
    ),
  );
}

export function alignItems(items: Item[], ids: ReadonlySet<string>, edge: AlignEdge): Item[] {
  const units = arrangeBlocks(items, ids);
  const bounds = boundsOf(units);
  if (units.length < 2 || !bounds) return items;
  const x = (unit: Block): number =>
    edge === "left" ? bounds.x : edge === "center" ? bounds.x + (bounds.w - unit.w) / 2 : edge === "right" ? bounds.x + bounds.w - unit.w : unit.x;
  const y = (unit: Block): number =>
    edge === "top" ? bounds.y : edge === "middle" ? bounds.y + (bounds.h - unit.h) / 2 : edge === "bottom" ? bounds.y + bounds.h - unit.h : unit.y;
  return placeBlocks(items, units, (unit) => ({ x: x(unit), y: y(unit) }));
}

/** Equal gaps between neighbours along `axis`, ordered by start; the outermost start and end stay in place. */
export function distributeItems(items: Item[], ids: ReadonlySet<string>, axis: "x" | "y"): Item[] {
  const units = arrangeBlocks(items, ids);
  if (units.length < 3) return items;
  const size = axis === "x" ? "w" : "h";
  const sorted = [...units].sort((a, b) => a[axis] - b[axis] || a[axis] + a[size] - b[axis] - b[size]);
  const start = Math.min(...units.map((unit) => unit[axis]));
  const end = Math.max(...units.map((unit) => unit[axis] + unit[size]));
  const used = sorted.reduce((sum, unit) => sum + unit[size], 0);
  const gap = (end - start - used) / (sorted.length - 1);
  const starts = new Map<Block, number>();
  let cursor = start;
  for (const unit of sorted) {
    starts.set(unit, cursor);
    cursor += unit[size] + gap;
  }
  return placeBlocks(items, units, (unit) => (axis === "x" ? { x: starts.get(unit)!, y: unit.y } : { x: unit.x, y: starts.get(unit)! }));
}

/** Rows first: a unit whose top lies below the current row's middle starts a new row; each row runs left to right. */
export function readingOrder<T extends Box>(units: readonly T[]): T[] {
  const rows: T[][] = [];
  let middle = -Infinity;
  for (const unit of [...units].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows[rows.length - 1];
    if (row && unit.y <= middle) {
      row.push(unit);
    } else {
      rows.push([unit]);
      middle = unit.y + unit.h / 2;
    }
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
}

/** Reading order (rows, then left to right), ⌈√n⌉ columns, cells as large as the largest unit, anchored at the selection's top-left. */
export function arrangeGrid(items: Item[], ids: ReadonlySet<string>, gap = GRID_GAP): Item[] {
  const units = arrangeBlocks(items, ids);
  const bounds = boundsOf(units);
  if (units.length < 2 || !bounds) return items;
  const sorted = readingOrder(units);
  const columns = Math.ceil(Math.sqrt(sorted.length));
  const cellW = Math.max(...units.map((unit) => unit.w)) + gap;
  const cellH = Math.max(...units.map((unit) => unit.h)) + gap;
  const index = new Map(sorted.map((unit, i) => [unit, i]));
  return placeBlocks(items, units, (unit) => {
    const i = index.get(unit)!;
    return { x: bounds.x + (i % columns) * cellW, y: bounds.y + Math.floor(i / columns) * cellH };
  });
}

/**
 * Reading order, in rows as wide as the frame, from its top-left or, at its left side, from the height `top`. Places where a heading or another note lies are left
 * free. Notes that find no place inside the frame continue below it in the same columns.
 */
export function spreadInFrame(items: Item[], ids: ReadonlySet<string>, frameId: string, gap = GRID_GAP, top?: number): Item[] {
  const frame = items.find((item): item is BoxItem => item.id === frameId && isBoxItem(item));
  const units = arrangeBlocks(items, ids);
  if (!frame || units.length === 0) return items;
  const cellW = Math.max(...units.map((unit) => unit.w)) + gap;
  const cellH = Math.max(...units.map((unit) => unit.h)) + gap;
  const columns = Math.max(1, Math.floor((frame.w - gap) / cellW));
  const taken = items.filter((item): item is BoxItem => (item.kind === "sticky" || item.kind === "text") && !ids.has(item.id));
  const places = new Map<Block, { x: number; y: number }>();
  const start = (top ?? frame.y) + gap;
  let cell = 0;
  for (const unit of readingOrder(units)) {
    let place: Box;
    do {
      place = { x: frame.x + gap + (cell % columns) * cellW, y: start + Math.floor(cell / columns) * cellH, w: unit.w, h: unit.h };
      cell++;
    } while (taken.some((item) => intersects(place, item)));
    places.set(unit, place);
  }
  return placeBlocks(items, units, (unit) => places.get(unit)!);
}

/** `item` with the size `w` × `h`, moved so that the box around it starts at `at`. */
function sizedAt(item: BoxItem, w: number, h: number, at: Point): BoxItem {
  const sized = { ...item, w, h };
  const outer = outerBox(sized);
  return { ...sized, x: item.x - outer.x + at.x, y: item.y - outer.y + at.y };
}

function sizedLike(item: BoxItem, target: Box): BoxItem {
  const start = outerBox(item);
  if (!keepsAspect(item) || item.h === 0) return item.w === target.w && item.h === target.h ? item : sizedAt(item, target.w, target.h, start);
  const ratio = item.w / item.h;
  return item.w >= item.h ? sizedAt(item, target.w, target.w / ratio, start) : sizedAt(item, target.h * ratio, target.h, start);
}

/** Gives every unit except frames the size of the largest by area; images and icons match only their larger dimension and keep their aspect ratio. */
export function makeSameSize(items: Item[], ids: ReadonlySet<string>): Item[] {
  const units = arrangeUnits(items, ids).filter((unit) => unit.kind !== "frame");
  if (units.length < 2) return items;
  const largest = units.reduce((best, unit) => (unit.w * unit.h > best.w * best.h ? unit : best));
  const unitIds = new Set(units.map((unit) => unit.id));
  return items.map((item) => (isBoxItem(item) && unitIds.has(item.id) ? sizedLike(item, largest) : item));
}

/** Maps every unit (and a frame's contents) linearly from `from` to `to`; sides stay at least `MIN_SIZE` and items stay inside `to` where they fit, images, icons and turned items keep their aspect ratio around their mapped centre, font sizes are unchanged. */
export function scaleItems(items: Item[], ids: ReadonlySet<string>, from: Box, to: Box): Item[] {
  const units = arrangeUnits(items, ids);
  const members = withFrameContents(items, new Set(units.map((unit) => unit.id)));
  const sx = from.w === 0 ? 1 : to.w / from.w;
  const sy = from.h === 0 ? 1 : to.h / from.h;
  const inside = (start: number, size: number, min: number, room: number): number => Math.max(min, Math.min(start, min + room - size));
  return items.map((item) => {
    if (!isBoxItem(item) || !members.has(item.id)) return item;
    const outer = outerBox(item);
    const x = to.x + (outer.x - from.x) * sx;
    const y = to.y + (outer.y - from.y) * sy;
    if (!keepsAspect(item) && !item.angle) {
      const w = Math.max(MIN_SIZE, item.w * sx);
      const h = Math.max(MIN_SIZE, item.h * sy);
      return { ...item, x: inside(x, w, to.x, to.w), y: inside(y, h, to.y, to.h), w, h };
    }
    const smaller = Math.min(item.w, item.h);
    const factor = Math.max(Math.min(sx, sy), smaller === 0 ? 0 : MIN_SIZE / smaller);
    const w = outer.w * factor;
    const h = outer.h * factor;
    return sizedAt(item, item.w * factor, item.h * factor, {
      x: inside(x + (outer.w * sx - w) / 2, w, to.x, to.w),
      y: inside(y + (outer.h * sy - h) / 2, h, to.y, to.h),
    });
  });
}
