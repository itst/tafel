import { FONT_SIZES, type Item, type ShapeItem, type StickyItem } from "./model";
import { contentOf, runsOf, sameContent } from "./runs";

export const MIN_FIT_SIZE = 10;

const candidatesFor = (preferred: number): number[] => [
  preferred,
  ...FONT_SIZES.filter((size) => size < preferred && size >= MIN_FIT_SIZE).reverse(),
];

/** The largest size, starting at `preferred` and stepping down through `FONT_SIZES` to `MIN_FIT_SIZE`, for which `fits` holds. */
export function fitFontSize(preferred: number, fits: (size: number) => boolean): number {
  return candidatesFor(preferred).find(fits) ?? Math.min(preferred, MIN_FIT_SIZE);
}

/**
 * Fits many labels at once, in rounds: each round first `apply`s the next candidate size to every unresolved entry,
 * then reads `fits` for all of them, so the browser lays out once per round instead of once per entry and step.
 * Leaves every entry at its result and returns the results.
 */
export function fitFontSizes(
  preferred: number[],
  apply: (index: number, size: number) => void,
  fits: (index: number) => boolean,
): number[] {
  const candidates = preferred.map(candidatesFor);
  const result = preferred.map((size) => Math.min(size, MIN_FIT_SIZE));
  const step = preferred.map(() => 0);
  let pending = preferred.map((_, index) => index);
  while (pending.length > 0) {
    for (const index of pending) apply(index, candidates[index][step[index]]);
    pending = pending.filter((index) => {
      if (fits(index)) {
        result[index] = candidates[index][step[index]];
        return false;
      }
      step[index] += 1;
      return step[index] < candidates[index].length;
    });
  }
  candidates.forEach((list, index) => {
    if (step[index] === list.length) apply(index, result[index]);
  });
  return result;
}

/** True when `a` and `b` would fit their text to the same size: same kind, shape, text and formats, size, font size and font. Position and colour do not matter. */
export function sameFitInput(a: Item, b: Item): boolean {
  const fitted = (item: Item): item is StickyItem | ShapeItem => item.kind === "sticky" || item.kind === "shape";
  if (!fitted(a) || !fitted(b) || a.kind !== b.kind) return false;
  if (a.kind === "shape" && b.kind === "shape" && a.shape !== b.shape) return false;
  return sameContent(contentOf(runsOf(a)), contentOf(runsOf(b))) && a.w === b.w && a.h === b.h && a.fontSize === b.fontSize && a.font === b.font && a.typeface === b.typeface;
}
