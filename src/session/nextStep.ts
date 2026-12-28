import { GRID_GAP, spreadInFrame } from "../board/arrange";
import { frameOutline } from "../board/frameIndex";
import { setLocked } from "../board/groups";
import { containsBox, intersects, isBoxItem, isLocked, type Box, type BoxItem, type FrameItem, type Item } from "../board/model";
import { cloneItems, extractSubset, moveItems } from "../board/ops";
import { outerBox } from "../board/rotation";

const frameOf = (items: Item[], id: string | undefined): FrameItem | undefined =>
  items.find((item): item is FrameItem => item.id === id && item.kind === "frame");

/** Unlocked stickies lying fully inside the frame `from` and not inside the frame `to`. */
export function stickiesInFrame(items: Item[], from: string, to?: string): Set<string> {
  const source = frameOf(items, from);
  const target = frameOf(items, to);
  if (!source) return new Set();
  return new Set(
    items
      .filter((item) => item.kind === "sticky" && !isLocked(item) && containsBox(source, item) && !(target && containsBox(target, item)))
      .map((item) => item.id),
  );
}

/** Selected stickies, locked ones too, that do not lie inside the frame `to`. */
export function selectedStickies(items: Item[], selection: ReadonlySet<string>, to?: string): Set<string> {
  const target = frameOf(items, to);
  return new Set(items.filter((item) => item.kind === "sticky" && selection.has(item.id) && !(target && containsBox(target, item))).map((item) => item.id));
}

/** The frame after `frame` in the order of the Frames panel; undefined after the last. */
export function nextFrame(items: Item[], frame: string): string | undefined {
  const outline = frameOutline(items);
  const at = outline.findIndex((entry) => entry.id === frame);
  return at < 0 ? undefined : outline[at + 1]?.id;
}

/** How many stickies the button on `frame` offers to copy; 0 when there are none or no frame follows. */
export function stepButtonCount(items: Item[], frame: string | undefined): number {
  const next = frame === undefined ? undefined : nextFrame(items, frame);
  return frame === undefined || next === undefined ? 0 : stickiesInFrame(items, frame, next).size;
}

/** Screen px kept between a frame's title and the button. */
const TITLE_GAP = 12;
/** Frames narrower than this on the screen get the small button, and those narrower than the second value none. */
const MIN_WIDTH_FOR_LABEL = 240;
const MIN_WIDTH_FOR_BUTTON = 120;

/** How the button shows on a frame, all widths in screen px: with its label, as an arrow, or not at all. */
export function stepButtonForm(frameWidth: number, titleWidth: number, buttonWidth: number): "full" | "arrow" | undefined {
  if (frameWidth < MIN_WIDTH_FOR_BUTTON) return undefined;
  return frameWidth < MIN_WIDTH_FOR_LABEL || titleWidth + TITLE_GAP + buttonWidth > frameWidth ? "arrow" : "full";
}

/** `copies` are the copied stickies, without arrows; `outside` is how many of them do not lie fully inside the target. */
export type StepCopy = { items: Item[]; copies: Set<string>; outside: number };

const boxesOf = (items: Item[], ids: ReadonlySet<string>): BoxItem[] => items.filter((item): item is BoxItem => ids.has(item.id) && isBoxItem(item));

const countOutside = (items: Item[], ids: ReadonlySet<string>, to: Box): number => boxesOf(items, ids).filter((copy) => !containsBox(to, copy)).length;

/**
 * Moves the copies `ids`, which still lie on their originals, into `to`: in the same places as in `from` if nothing
 * there is in the way, else in rows, which start below the instructions at the top where more of them fit that way.
 */
function placeCopies(items: Item[], ids: ReadonlySet<string>, to: FrameItem, from: FrameItem | undefined): Item[] {
  if (from) {
    const moved = moveItems(items, ids, to.x - from.x, to.y - from.y);
    const others = moved.filter((item): item is BoxItem => isBoxItem(item) && item.kind !== "frame" && !ids.has(item.id));
    if (boxesOf(moved, ids).every((copy) => containsBox(to, copy) && !others.some((other) => intersects(copy, other)))) return moved;
  }
  const spread = spreadInFrame(items, ids, to.id);
  const outside = countOutside(spread, ids, to);
  if (outside === 0) return spread;
  const tallest = Math.max(...boxesOf(items, ids).map((copy) => outerBox(copy).h));
  const firstRow = { x: to.x, y: to.y, w: to.w, h: GRID_GAP + tallest };
  const texts = items.filter((item): item is BoxItem => item.kind === "text" && intersects(firstRow, item));
  if (texts.length === 0) return spread;
  const top = Math.max(...texts.map((text) => outerBox(text)).map((box) => box.y + box.h));
  const below = spreadInFrame(items, ids, to.id, GRID_GAP, top);
  return countOutside(below, ids, to) < outside ? below : spread;
}

/**
 * The board with the stickies `ids` and the arrows between them copied into the frame `to`, in front of everything
 * else, and the originals locked. With `from`, the copies keep their places in that frame where they can. Undefined
 * without stickies or when `to` is no frame.
 */
export function copyToFrame(items: Item[], ids: ReadonlySet<string>, to: string, from?: string): StepCopy | undefined {
  const target = frameOf(items, to);
  const stickies = new Set(items.filter((item) => item.kind === "sticky" && ids.has(item.id)).map((item) => item.id));
  if (!target || stickies.size === 0) return undefined;
  const originals = extractSubset(items, stickies);
  const clones = cloneItems(originals, 0, 0);
  const copies = new Set(clones.filter((item) => item.kind === "sticky").map((item) => item.id));
  const locked = setLocked(items, new Set(originals.map((item) => item.id)), true);
  const placed = placeCopies([...locked, ...clones], copies, target, frameOf(items, from));
  return { items: placed, copies, outside: countOutside(placed, copies, target) };
}
