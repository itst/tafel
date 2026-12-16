import { describe, expect, it } from "vitest";
import { createBoxItem, type ShapeItem, type StickyItem } from "./model";
import { fitFontSizes, MIN_FIT_SIZE, sameFitInput } from "./textFit";

/** The size found for a single label. */
function fitOne(preferred: number, fits: (size: number) => boolean): number {
  let applied = 0;
  return fitFontSizes([preferred], (_index, size) => (applied = size), () => fits(applied))[0];
}

describe("fitFontSizes for one label", () => {
  it("keeps the preferred size when it fits", () => {
    expect(fitOne(18, () => true)).toBe(18);
  });
  it("steps down through FONT_SIZES to the largest size that fits", () => {
    expect(fitOne(18, (size) => size <= 14)).toBe(14);
  });
  it("starts below a preferred size that is not in FONT_SIZES", () => {
    expect(fitOne(22, (size) => size <= 20)).toBe(20);
  });
  it("never goes below the minimum", () => {
    expect(fitOne(48, () => false)).toBe(MIN_FIT_SIZE);
  });
  it("never grows above the preferred size", () => {
    const tried: number[] = [];
    fitOne(16, (size) => (tried.push(size), false));
    expect(Math.max(...tried)).toBe(16);
  });
  it("returns a preferred size below the minimum unchanged", () => {
    expect(fitOne(8, () => false)).toBe(8);
  });
});

describe("fitFontSizes", () => {
  it("picks and applies the size of each entry on its own", () => {
    const limits = [18, 14, 0];
    const sizes = new Array<number>(3);
    const result = fitFontSizes(
      [18, 18, 24],
      (index, size) => (sizes[index] = size),
      (index) => sizes[index] <= limits[index],
    );
    expect(result).toEqual([18, 14, MIN_FIT_SIZE]);
    expect(sizes).toEqual([18, 14, MIN_FIT_SIZE]);
  });
  it("writes every unresolved entry before reading any in each round", () => {
    const log: string[] = [];
    fitFontSizes(
      [18, 18],
      (index) => log.push(`w${index}`),
      (index) => (log.push(`r${index}`), false),
    );
    const firstRead = log.findIndex((entry) => entry.startsWith("r"));
    expect(log.slice(0, firstRead)).toEqual(["w0", "w1"]);
    for (let i = 0; i < log.length - 1; i++) {
      if (log[i].startsWith("r") && log[i + 1].startsWith("w")) expect(log[i + 1]).toBe("w0");
    }
  });
});

describe("sameFitInput", () => {
  const note = createBoxItem("sticky", { x: 0, y: 0, w: 160, h: 160 }, "hello") as StickyItem;
  it("ignores position and colour", () => {
    expect(sameFitInput(note, { ...note, x: 50, y: 70, color: "#ffffff" })).toBe(true);
  });
  it("notices another font", () => {
    const item = createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 }, "A");
    expect(sameFitInput(item, { ...item, typeface: "serif" } as typeof item)).toBe(false);
  });

  it("notices text, size and font size", () => {
    expect(sameFitInput(note, { ...note, text: "bye" })).toBe(false);
    expect(sameFitInput(note, { ...note, w: 200 })).toBe(false);
    expect(sameFitInput(note, { ...note, h: 200 })).toBe(false);
    expect(sameFitInput(note, { ...note, fontSize: 24 })).toBe(false);
  });
  it("notices formats, since bold text is wider, but only those that are shown", () => {
    const bold = (insert: string): StickyItem => ({ ...note, runs: [{ insert, attributes: { bold: true } }] });
    expect(sameFitInput(note, bold("hello"))).toBe(false);
    expect(sameFitInput(bold("hello"), bold("hello"))).toBe(true);
    expect(sameFitInput(note, bold("stale"))).toBe(true);
  });
  it("notices a change of kind or shape", () => {
    const rect = createBoxItem("rect", { x: 0, y: 0, w: 160, h: 160 }, "hello") as ShapeItem;
    expect(sameFitInput(rect, { ...rect, shape: "ellipse" })).toBe(false);
    expect(sameFitInput(note, { ...rect, fontSize: 18 })).toBe(false);
  });
});
