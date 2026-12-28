import { containsBox, isBoxItem, type Item } from "../board/model";

const NONE: ReadonlySet<string> = new Set();

/** The ids in `hidden` that name a frame on the board. */
export function hiddenFrameIds(items: Item[], hidden: ReadonlySet<string>): ReadonlySet<string> {
  if (hidden.size === 0) return NONE;
  return new Set(items.filter((item) => item.kind === "frame" && hidden.has(item.id)).map((item) => item.id));
}

/**
 * What a guided person does not get to see: every box item lying fully inside a hidden frame, locked or not, and
 * every connector with such an end. The hidden frames themselves stay, drawn as covers.
 */
export function concealedIds(items: Item[], hidden: ReadonlySet<string>): ReadonlySet<string> {
  const frames = items.filter((item) => item.kind === "frame" && hidden.has(item.id));
  if (frames.length === 0) return NONE;
  const concealed = new Set<string>();
  for (const item of items) {
    if (isBoxItem(item) && frames.some((frame) => frame.id !== item.id && isBoxItem(frame) && containsBox(frame, item))) concealed.add(item.id);
  }
  for (const item of items) {
    if (item.kind === "connector" && (concealed.has(item.from) || concealed.has(item.to))) concealed.add(item.id);
  }
  return concealed;
}
