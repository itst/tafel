import type { Box, BoxItem, FrameItem, Item, Placed, Point } from "./model";

/** Whether `item` can have an angle: everything with a box except frames. */
export const canRotate = (item: Item): item is Exclude<BoxItem, FrameItem> => item.kind !== "frame" && item.kind !== "connector";

/** The cosine and sine of `degrees`, exact for multiples of 90, so that those turns leave no rounding errors. */
function direction(degrees: number): [cos: number, sin: number] {
  switch (((degrees % 360) + 360) % 360) {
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
  const angle = ((degrees % 360) + 360) % 360;
  if (angle === (item.angle ?? 0)) return item;
  if (angle !== 0) return { ...item, angle };
  const { angle: _angle, ...straight } = item;
  return straight as unknown as T;
}
