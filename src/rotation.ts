import type { Box, BoxItem, FrameItem, Item, Placed, Point } from "./model";

/** Whether `item` can have an angle: everything with a box except frames. */
export const canRotate = (item: Item): item is Exclude<BoxItem, FrameItem> => item.kind !== "frame" && item.kind !== "connector";

/** `degrees` as an angle from 0 up to, but not including, 360. */
const normalized = (degrees: number): number => ((degrees % 360) + 360) % 360;

/** The cosine and sine of `degrees`, exact for multiples of 90, so that those turns leave no rounding errors. */
function direction(degrees: number): [cos: number, sin: number] {
  switch (normalized(degrees)) {
    case 0:
      return [1, 0];
    case 90:
      return [0, 1];
    case 180:
      return [-1, 0];
    case 270:
      return [0, -1];
  }
  const radians = (degrees * Math.PI) / 180;
  return [Math.cos(radians), Math.sin(radians)];
}

/** `p` turned clockwise around `around`. */
export function rotatePoint(p: Point, around: Point, degrees: number): Point {
  const [cos, sin] = direction(degrees);
  const [dx, dy] = [p.x - around.x, p.y - around.y];
  return { x: around.x + dx * cos - dy * sin, y: around.y + dx * sin + dy * cos };
}

/** The upright box around `placed` as it is shown, turned by its angle; `placed` itself when it is straight. */
export function outerBox(placed: Placed): Box {
  if (!placed.angle) return placed;
  const [cos, sin] = direction(placed.angle).map(Math.abs);
  const w = placed.w * cos + placed.h * sin;
  const h = placed.w * sin + placed.h * cos;
  return { x: placed.x + (placed.w - w) / 2, y: placed.y + (placed.h - h) / 2, w, h };
}

/** `item` turned to `degrees`, or the same object when that changes nothing or it cannot turn. */
export function withAngle<T extends Item>(item: T, degrees: number): T {
  if (!canRotate(item)) return item;
  const angle = normalized(degrees);
  if (angle === (item.angle ?? 0)) return item;
  if (angle !== 0) return { ...item, angle };
  const { angle: _angle, ...straight } = item;
  return straight as unknown as T;
}

const STEP = 45;
const EVEN_STEP = 15;

/** How a turn snaps: in even steps (Shift), not at all (`free`, Alt), or to 45° steps at most `tolerance` degrees away. */
export type TurnSnap = { even: boolean; free: boolean; tolerance: number };

/** How near to a 45° step a turn snaps: a finger or pen is less exact, and has no keys to snap with instead. */
export const turnTolerance = (pointerType: string): number => (pointerType === "mouse" ? 3 : 5);

/** The angle of an item that was at `start` when its handle was grabbed at `from`, now that the pointer is at `to`; not rounded. */
export function turnedAngle(start: number, middle: Point, from: Point, to: Point): number {
  const bearing = (p: Point): number => (Math.atan2(p.y - middle.y, p.x - middle.x) * 180) / Math.PI;
  return start + bearing(to) - bearing(from);
}

/** `degrees` as a whole angle from 0 to 359, and whether it snapped to a step. Even steps win over turning freely. */
export function snapTurn(degrees: number, { even, free, tolerance }: TurnSnap): { angle: number; snapped: boolean } {
  const step = even ? EVEN_STEP : STEP;
  const nearest = Math.round(degrees / step) * step;
  const snapped = even || (!free && Math.abs(degrees - nearest) <= tolerance);
  return { angle: normalized(snapped ? nearest : Math.round(degrees)), snapped };
}

/** The next 45° step clockwise (1) or counterclockwise (-1) from `angle`. */
export const nextStep = (angle: number, direction: 1 | -1): number =>
  normalized(direction === 1 ? (Math.floor(angle / STEP) + 1) * STEP : (Math.ceil(angle / STEP) - 1) * STEP);

/** The angle someone typed, such as "47°", "-45" or "12,5", as a whole angle from 0 to 359. */
export function parseAngle(text: string): number | undefined {
  const match = /^\s*([+\-\u2212]?)(\d{1,6}(?:[.,]\d{1,6})?)\s*°?\s*$/.exec(text);
  if (!match) return undefined;
  const degrees = Number(match[2].replace(",", "."));
  return normalized(Math.round(match[1] === "" || match[1] === "+" ? degrees : -degrees));
}
