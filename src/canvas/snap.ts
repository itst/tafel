import { center, containsBox, MIN_SIZE, type Box, type Placed } from "../board/model";
import { rotatePoint } from "../board/rotation";

type Axis = "x" | "y";

/** A guide line at `at` on `axis` ("x" = vertical line), spanning `from`..`to` on the other axis. */
export type Guide = { axis: Axis; at: number; from: number; to: number };

/** A gap of equal size to another gap: runs `from`..`to` along `axis`, drawn at `at` on the other axis. */
export type Spacing = { axis: Axis; from: number; to: number; at: number };

/** Which edge a resize drags on an axis; an axis without one keeps its size. */
export type ResizeEdges = { x?: "start" | "end"; y?: "start" | "end" };

/** "move" snaps all edges, centers and equal spacing; a resize snaps only the dragged edges. */
export type SnapMode = "move" | ResizeEdges;

export type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export const RESIZE_HANDLES: Record<ResizeHandle, ResizeEdges> = {
  nw: { x: "start", y: "start" },
  n: { y: "start" },
  ne: { x: "end", y: "start" },
  e: { x: "end" },
  se: { x: "end", y: "end" },
  s: { y: "end" },
  sw: { x: "start", y: "end" },
  w: { x: "start" },
};

export const isResizeHandle = (value: string | undefined): value is ResizeHandle =>
  value !== undefined && Object.hasOwn(RESIZE_HANDLES, value);

export type SnapResult = { box: Box; guides: Guide[]; spacings: Spacing[] };

type Keys = { start: "x" | "y"; size: "w" | "h"; crossStart: "x" | "y"; crossSize: "w" | "h" };
type Gap = { before: Box; after: Box; size: number };

const KEYS: Record<Axis, Keys> = {
  x: { start: "x", size: "w", crossStart: "y", crossSize: "h" },
  y: { start: "y", size: "h", crossStart: "x", crossSize: "w" },
};

const EQUAL_EPSILON = 0.5;

/** An edge or the center of target `box` at `at`; `order` counts them through all targets. */
type Anchor = { at: number; order: number; box: Box };

/** What an item can snap to while it is dragged, with the edges and centers sorted once, so each move looks only at those nearby. */
export class SnapTargets {
  private readonly sorted: Record<Axis, Anchor[]>;

  constructor(readonly boxes: Box[]) {
    const along = ({ start, size }: Keys): Anchor[] =>
      boxes.flatMap((box, i) => anchors(box[start], box[size]).map((at, j) => ({ at, order: 3 * i + j, box }))).sort((a, b) => a.at - b.at);
    this.sorted = { x: along(KEYS.x), y: along(KEYS.y) };
  }

  /** The edges and centers at most `distance` from any of `positions`, in the order of the targets. */
  near(axis: Axis, positions: number[], distance: number): Anchor[] {
    const sorted = this.sorted[axis];
    const found = new Set<Anchor>();
    for (const position of positions) {
      let [low, high] = [0, sorted.length];
      while (low < high) {
        const middle = (low + high) >> 1;
        if (sorted[middle].at < position - distance) low = middle + 1;
        else high = middle;
      }
      for (let i = low; i < sorted.length && sorted[i].at <= position + distance; i++) found.add(sorted[i]);
    }
    return [...found].sort((a, b) => a.order - b.order);
  }
}

const anchors = (start: number, size: number): number[] => [start, start + size / 2, start + size];
const end = (box: Box, k: Keys): number => box[k.start] + box[k.size];
const crossEnd = (box: Box, k: Keys): number => box[k.crossStart] + box[k.crossSize];
const sameSize = (a: number, b: number): boolean => Math.abs(a - b) < EQUAL_EPSILON;

function overlapsAcross(a: Box, b: Box, k: Keys): boolean {
  return a[k.crossStart] < crossEnd(b, k) && b[k.crossStart] < crossEnd(a, k);
}

/** Neighbours in the same row (axis "x") or column (axis "y"); boxes enclosing `box`, like its frame, are skipped. */
function rowOf(box: Box, targets: Box[], k: Keys): Box[] {
  return targets.filter((t) => overlapsAcross(box, t, k) && !containsBox(t, box));
}

/** Empty stretches along the axis, each between the furthest-reaching box so far and the next box. */
function gapsAlong(boxes: Box[], k: Keys): Gap[] {
  const gaps: Gap[] = [];
  let reach: Box | undefined;
  for (const box of [...boxes].sort((a, b) => a[k.start] - b[k.start])) {
    if (reach && box[k.start] > end(reach, k)) gaps.push({ before: reach, after: box, size: box[k.start] - end(reach, k) });
    if (!reach || end(box, k) > end(reach, k)) reach = box;
  }
  return gaps;
}

function ownAnchors(box: Box, axis: Axis, mode: SnapMode): number[] {
  const k = KEYS[axis];
  if (mode === "move") return anchors(box[k.start], box[k.size]);
  const edge = mode[axis];
  if (!edge) return [];
  return [edge === "start" ? box[k.start] : end(box, k)];
}

function alignmentOffsets(box: Box, targets: SnapTargets, axis: Axis, mode: SnapMode, threshold: number): number[] {
  return ownAnchors(box, axis, mode).flatMap((own) => targets.near(axis, [own], threshold).map(({ at }) => at - own));
}

/** Offsets that make the box's gap to a neighbour equal an existing gap, or center it between two neighbours. */
function spacingOffsets(box: Box, row: Box[], k: Keys): number[] {
  const middle = box[k.start] + box[k.size] / 2;
  const left = row
    .filter((t) => end(t, k) <= middle)
    .reduce<Box | undefined>((best, t) => (!best || end(t, k) > end(best, k) ? t : best), undefined);
  const right = row
    .filter((t) => t[k.start] >= middle)
    .reduce<Box | undefined>((best, t) => (!best || t[k.start] < best[k.start] ? t : best), undefined);
  const gaps = gapsAlong(row, k)
    .filter((gap) => !(gap.before === left && gap.after === right))
    .map((gap) => gap.size);
  const positions: number[] = [];
  if (left) positions.push(...gaps.map((size) => end(left, k) + size));
  if (right) positions.push(...gaps.map((size) => right[k.start] - size - box[k.size]));
  if (left && right && right[k.start] - end(left, k) >= box[k.size]) {
    positions.push(end(left, k) + (right[k.start] - end(left, k) - box[k.size]) / 2);
  }
  return positions.map((position) => position - box[k.start]);
}

function closest(offsets: number[], threshold: number): number {
  let best = 0;
  let distance = threshold;
  for (const offset of offsets) {
    if (Math.abs(offset) >= distance) continue;
    best = offset;
    distance = Math.abs(offset);
  }
  return best;
}

function guidesFor(axis: Axis, box: Box, targets: SnapTargets): Guide[] {
  const k = KEYS[axis];
  const own = anchors(box[k.start], box[k.size]);
  const byPosition = new Map<number, Guide>();
  for (const { at, box: target } of targets.near(axis, own, EQUAL_EPSILON)) {
    if (!own.some((a) => sameSize(a, at))) continue;
    const from = Math.min(box[k.crossStart], target[k.crossStart]);
    const to = Math.max(crossEnd(box, k), crossEnd(target, k));
    const key = Math.round(at);
    const existing = byPosition.get(key);
    byPosition.set(
      key,
      existing ? { ...existing, from: Math.min(existing.from, from), to: Math.max(existing.to, to) } : { axis, at, from, to },
    );
  }
  return [...byPosition.values()];
}

function spacingsFor(axis: Axis, box: Box, row: Box[]): Spacing[] {
  const k = KEYS[axis];
  const gaps = gapsAlong([...row, box], k);
  const own = gaps.filter((gap) => gap.before === box || gap.after === box);
  const matching = new Set<Gap>();
  for (const gap of own) {
    const equal = gaps.filter((other) => sameSize(other.size, gap.size));
    if (equal.length > 1) equal.forEach((other) => matching.add(other));
  }
  return [...matching].map(({ before, after }) => ({
    axis,
    from: end(before, k),
    to: after[k.start],
    at: (Math.max(before[k.crossStart], after[k.crossStart]) + Math.min(crossEnd(before, k), crossEnd(after, k))) / 2,
  }));
}

function resizeBy(box: Box, edges: ResizeEdges, dx: number, dy: number): Box {
  return {
    x: edges.x === "start" ? box.x + dx : box.x,
    y: edges.y === "start" ? box.y + dy : box.y,
    w: edges.x === "start" ? box.w - dx : box.w + dx,
    h: edges.y === "start" ? box.h - dy : box.h + dy,
  };
}

/**
 * Moves or resizes `box` so it aligns with nearby edges and centers of `targets`, or (when moving)
 * so its gaps to neighbours in the same row or column equal existing gaps. `threshold` is in world units.
 */
export function snapBox(box: Box, targets: SnapTargets, threshold: number, mode: SnapMode): SnapResult {
  const offsetFor = (axis: Axis): number =>
    closest(
      [
        ...alignmentOffsets(box, targets, axis, mode, threshold),
        ...(mode === "move" ? spacingOffsets(box, rowOf(box, targets.boxes, KEYS[axis]), KEYS[axis]) : []),
      ],
      threshold,
    );
  const dx = offsetFor("x");
  const dy = offsetFor("y");
  const snapped = mode === "move" ? { ...box, x: box.x + dx, y: box.y + dy } : resizeBy(box, mode, dx, dy);
  return {
    box: snapped,
    guides: [...guidesFor("x", snapped, targets), ...guidesFor("y", snapped, targets)],
    spacings:
      mode === "move"
        ? [
            ...spacingsFor("x", snapped, rowOf(snapped, targets.boxes, KEYS.x)),
            ...spacingsFor("y", snapped, rowOf(snapped, targets.boxes, KEYS.y)),
          ]
        : [],
  };
}

/** Moves the dragged edges by `dx`/`dy`; the opposite edges stay put and no side gets shorter than `MIN_SIZE`. */
export function resizeBox(box: Box, edges: ResizeEdges, dx: number, dy: number): Box {
  const right = box.x + box.w;
  const bottom = box.y + box.h;
  const x = edges.x === "start" ? Math.min(box.x + dx, right - MIN_SIZE) : box.x;
  const y = edges.y === "start" ? Math.min(box.y + dy, bottom - MIN_SIZE) : box.y;
  return {
    x,
    y,
    w: edges.x === "start" ? right - x : edges.x === "end" ? Math.max(MIN_SIZE, box.w + dx) : box.w,
    h: edges.y === "start" ? bottom - y : edges.y === "end" ? Math.max(MIN_SIZE, box.h + dy) : box.h,
  };
}

/** `original` scaled to width `w`, keeping its aspect ratio and the corner opposite the dragged one in place. */
function scaledFromCorner(original: Box, edges: ResizeEdges, w: number): Box {
  const scale = Math.max(w / original.w, MIN_SIZE / original.w, MIN_SIZE / original.h);
  const width = original.w * scale;
  const height = original.h * scale;
  return {
    x: edges.x === "start" ? original.x + original.w - width : original.x,
    y: edges.y === "start" ? original.y + original.h - height : original.y,
    w: width,
    h: height,
  };
}

/** Corner resize that keeps the aspect ratio: takes the larger of the two sizes the pointer implies, then snaps one axis. */
export function resizeKeepingAspect(
  original: Box,
  edges: ResizeEdges,
  dx: number,
  dy: number,
  targets: SnapTargets,
  threshold: number,
): SnapResult {
  const free = resizeBox(original, edges, dx, dy);
  const fitted = scaledFromCorner(original, edges, Math.max(free.w, (free.h * original.w) / original.h));
  const snapped = snapBox(fitted, targets, threshold, edges).box;
  const byWidth = snapped.w - fitted.w;
  const byHeight = ((snapped.h - fitted.h) * original.w) / original.h;
  const useWidth = byWidth !== 0 && (byHeight === 0 || Math.abs(byWidth) <= Math.abs(byHeight));
  const box = scaledFromCorner(original, edges, fitted.w + (useWidth ? byWidth : byHeight));
  return { box, guides: snapBox(box, targets, 0, edges).guides, spacings: [] };
}

/**
 * Resizes a turned item by dragging `edges`, which lie on its own sides, by `dx`/`dy` on the board. Changing its size
 * moves the middle it turns around, so the box is placed where the opposite side or corner stays put on the board.
 */
export function resizeTurned(item: Placed, edges: ResizeEdges, dx: number, dy: number, keepAspect: boolean): Box {
  const { angle = 0, ...original } = item;
  const box: Box = { x: original.x, y: original.y, w: original.w, h: original.h };
  const own = rotatePoint({ x: dx, y: dy }, { x: 0, y: 0 }, -angle);
  const sized = keepAspect ? resizeKeepingAspect(box, edges, own.x, own.y, new SnapTargets([]), 0).box : resizeBox(box, edges, own.x, own.y);
  const middle = rotatePoint(center(sized), center(box), angle);
  return { x: middle.x - sized.w / 2, y: middle.y - sized.h / 2, w: sized.w, h: sized.h };
}

/** Whether `edges` belong to a corner handle (both axes dragged). */
export const isCorner = (edges: ResizeEdges): boolean => edges.x !== undefined && edges.y !== undefined;
