import { arrangeGrid, GRID_GAP, spreadInFrame } from "./arrange";
import {
  boundsOf,
  containsBox,
  createBoxItem,
  DEFAULT_SIZES,
  frameBox,
  intersects,
  isBoxItem,
  isLocked,
  type Box,
  type BoxItem,
  type FrameItem,
  type Item,
  type StickyItem,
  type TextItem,
} from "./model";
import { outerBox } from "./rotation";
import type { Run } from "../../shared/boardItems";
import { contentOf, normalizeRuns, runsOf, withContent } from "./runs";

/** From this many lines on, a note can be split. */
export const MIN_LINES = 3;

const LIST_MARK = /^\s*(?:(?:[-*•–]|\d+[.)])\s+)?(?:\[[ xX]?\]\s+)?/;

export type SplittableItem = StickyItem | TextItem;

/** The lines of `runs` with their formats, without list marks and empty lines. */
export function linesOfRuns(runs: Run[]): Run[][] {
  const lines: Run[][] = [[]];
  for (const run of runs) {
    run.insert.split("\n").forEach((part, index) => {
      if (index > 0) lines.push([]);
      lines.at(-1)!.push({ ...run, insert: part });
    });
  }
  return lines.flatMap((line) => {
    const text = line.map((run) => run.insert).join("");
    if (!text.trim()) return [];
    const mark = LIST_MARK.exec(`${text} `)![0].length;
    let skip = mark < text.length ? mark : 0;
    let keep = text.trimEnd().length - skip;
    const kept = line.map((run) => {
      const start = Math.min(skip, run.insert.length);
      skip -= start;
      const insert = run.insert.slice(start, start + keep);
      keep -= insert.length;
      return { ...run, insert };
    });
    return [normalizeRuns(kept)];
  });
}

/** The one selected note that can be split into its lines, if there is one. */
export function splittable(items: Item[], selection: ReadonlySet<string>): SplittableItem | undefined {
  if (selection.size !== 1) return undefined;
  const item = items.find(({ id }) => selection.has(id));
  if (!item || (item.kind !== "sticky" && item.kind !== "text") || isLocked(item)) return undefined;
  return linesOfRuns(runsOf(item)).length >= MIN_LINES ? item : undefined;
}

/**
 * How far the box has to move right or down, whichever is nearer, to lie clear of `others`. Each step goes past
 * something that is in the way, so it ends.
 */
function clearOffset(box: Box, others: Box[]): { dx: number; dy: number } {
  const along = (axis: "x" | "y", size: "w" | "h"): number => {
    const place = { ...box };
    for (;;) {
      const inWay = others.filter((other) => intersects(place, other));
      if (inWay.length === 0) return place[axis] - box[axis];
      place[axis] = Math.max(...inWay.map((other) => other[axis] + other[size])) + GRID_GAP;
    }
  };
  const [dx, dy] = [along("x", "w"), along("y", "h")];
  return dx < dy ? { dx, dy: 0 } : { dx: 0, dy };
}

/** A frame with its title, any other item as the room it takes up. */
const roomOf = (item: BoxItem): Box => (item.kind === "frame" ? frameBox(item) : outerBox(item));

/**
 * The board with `note` replaced by one sticky note per line: in rows inside its frame, else as a grid where it was,
 * or beside what is in the way there. What the note lies on as a whole is not in the way. Its arrows go to the first
 * of the new notes.
 */
export function splitNote(items: Item[], note: SplittableItem): { items: Item[]; notes: Set<string> } {
  const size = note.kind === "sticky" ? { w: note.w, h: note.h } : DEFAULT_SIZES.sticky;
  const notes = linesOfRuns(runsOf(note)).map((line, index) => {
    const box = { x: note.x, y: note.y + index * size.h, ...size };
    const plain = createBoxItem("sticky", box) as StickyItem;
    const look = note.kind === "sticky" ? { color: note.color, fontSize: note.fontSize } : {};
    return withContent({ ...plain, ...look, ...(note.font ? { font: note.font } : {}) }, contentOf(line));
  });
  const ids = new Set(notes.map(({ id }) => id));
  const end = (id: string): string => (id === note.id ? notes[0].id : id);
  const rest = items.flatMap((item): Item[] => {
    if (item.id === note.id) return [];
    if (item.kind !== "connector" || (item.from !== note.id && item.to !== note.id)) return [item];
    return [{ ...item, from: end(item.from), to: end(item.to) }];
  });
  const middle: Box = { x: note.x + note.w / 2, y: note.y + note.h / 2, w: 0, h: 0 };
  const frame = items
    .filter((item): item is FrameItem => item.kind === "frame" && containsBox(frameBox(item), middle))
    .sort((a, b) => a.w * a.h - b.w * b.h)[0];
  if (frame) return { items: spreadInFrame([...rest, ...notes], ids, frame.id), notes: ids };
  const grid = arrangeGrid(notes, ids).filter(isBoxItem);
  const others = rest.filter(isBoxItem).map(roomOf).filter((room) => !containsBox(room, outerBox(note)));
  const { dx, dy } = clearOffset(boundsOf(grid)!, others);
  return { items: [...rest, ...grid.map((item) => ({ ...item, x: item.x + dx, y: item.y + dy }))], notes: ids };
}
