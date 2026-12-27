import { describe, expect, it } from "vitest";
import { colorName } from "./colorNames";
import { INK_COLORS, MORE_FILL_COLORS, MORE_INK_COLORS, STICKY_COLORS } from "./model";

describe("colorName", () => {
  it("says a color in words", () => {
    expect(colorName("#fff176")).toBe("Yellow");
    expect(colorName("#b71c1c")).toBe("Dark red");
  });

  it.each([
    ["fill", [...STICKY_COLORS, ...MORE_FILL_COLORS]],
    ["line", [...INK_COLORS, ...MORE_INK_COLORS]],
  ])("tells all %s colors apart, none by its code", (_, colors) => {
    const names = colors.map(colorName);
    expect(names.filter((name) => name.includes("#"))).toEqual([]);
    expect(names.filter((name, at) => names.indexOf(name) !== at)).toEqual([]);
  });
});
