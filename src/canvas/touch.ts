import type { Point, View } from "../board/model";

/** A completed tap: where (client px) and when (ms) it ended, and with what kind of pointer. */
export type Tap = { time: number; x: number; y: number; pointerType: string };

export const DOUBLE_TAP_MS = 350;
export const DOUBLE_TAP_DISTANCE = 24;
/** How long a finger must rest on empty canvas before dragging selects instead of panning. */
export const LONG_PRESS_MS = 500;

const MOUSE_DRAG_THRESHOLD = 3;
const TOUCH_DRAG_THRESHOLD = 8;

/** Screen px a press may move before it counts as a drag; fingers wobble more than a mouse or pen. */
export const dragThreshold = (pointerType: string): number =>
  pointerType === "touch" ? TOUCH_DRAG_THRESHOLD : MOUSE_DRAG_THRESHOLD;

/** Whether `current` completes a double tap after `previous`: same kind of pointer, soon after, close by. */
export function isDoubleTap(previous: Tap | undefined, current: Tap): boolean {
  return (
    previous !== undefined &&
    previous.pointerType === current.pointerType &&
    current.time - previous.time <= DOUBLE_TAP_MS &&
    Math.hypot(current.x - previous.x, current.y - previous.y) <= DOUBLE_TAP_DISTANCE
  );
}

const midpoint = ([a, b]: [Point, Point]): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distance = ([a, b]: [Point, Point]): number => Math.hypot(b.x - a.x, b.y - a.y);

/**
 * The view after two fingers moved from `from` to `to` (canvas px, starting at `view`): zoomed by the change in
 * their distance, within `minZoom`..`maxZoom`, so that the board point under their first midpoint is under their
 * current midpoint.
 */
export function pinchView(
  view: View,
  from: [Point, Point],
  to: [Point, Point],
  minZoom: number,
  maxZoom: number,
): View {
  const start = distance(from);
  const factor = start > 0 ? distance(to) / start : 1;
  const zoom = Math.min(maxZoom, Math.max(minZoom, view.zoom * factor));
  const before = midpoint(from);
  const after = midpoint(to);
  const world = { x: (before.x - view.x) / view.zoom, y: (before.y - view.y) / view.zoom };
  return { x: after.x - world.x * zoom, y: after.y - world.y * zoom, zoom };
}

/**
 * How far to move content vertically (screen px, positive = down) so that the span `top`..`bottom` lies within
 * `bandTop`..`bandBottom`; 0 if it already does. A span taller than the band is aligned with the band's top.
 */
export function shiftIntoBand(top: number, bottom: number, bandTop: number, bandBottom: number): number {
  if (top < bandTop || bottom - top > bandBottom - bandTop) return bandTop - top;
  if (bottom > bandBottom) return bandBottom - bottom;
  return 0;
}

/** Appends `point` to a stroke unless it is closer than `minStep` to the last point kept, which keeps strokes small. */
export function addStrokePoint(points: Point[], point: Point, minStep: number): void {
  const last = points[points.length - 1];
  if (!last || Math.hypot(point.x - last.x, point.y - last.y) >= minStep) points.push(point);
}
