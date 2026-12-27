import { describe, expect, it } from "vitest";
import { CONNECTOR_COLOR, createConnector, INK_COLORS, isCreatableKind, MORE_FILL_COLORS, MORE_INK_COLORS, STICKY_COLORS } from "./model";
import { isValidItem } from "./sanitize";

describe("createConnector", () => {
  it("joins two items in the connector color, storing only routes other than straight", () => {
    const straight = createConnector("a", "b");
    expect(straight).toMatchObject({ kind: "connector", from: "a", to: "b", color: CONNECTOR_COLOR });
    expect("route" in straight).toBe(false);
    expect(createConnector("a", "b", "rounded").route).toBe("rounded");
    expect(isValidItem(straight)).toBe(true);
  });

  it("uses a color from the palette", () => {
    expect(MORE_FILL_COLORS).toContain(CONNECTOR_COLOR);
  });
});

describe("isCreatableKind", () => {
  it("is true for tools that draw a box item", () => {
    expect(isCreatableKind("sticky")).toBe(true);
    expect(isCreatableKind("frame")).toBe(true);
    expect(isCreatableKind("select")).toBe(false);
    expect(isCreatableKind("pen")).toBe(false);
    expect(isCreatableKind("connector")).toBe(false);
  });
});

describe("the panel of more colors", () => {
  /** The hue in degrees; undefined for black, white and gray. */
  const hueOf = (color: string): number | undefined => {
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
    const max = Math.max(r, g, b);
    const range = max - Math.min(r, g, b);
    if (range === 0) return undefined;
    const sixths = max === r ? (g - b) / range : max === g ? 2 + (b - r) / range : 4 + (r - g) / range;
    return (sixths * 60 + 360) % 360;
  };
  const apart = (a: number, b: number): number => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

  it.each([
    ["fills", STICKY_COLORS, MORE_FILL_COLORS],
    ["lines", INK_COLORS, MORE_INK_COLORS],
  ])("lists related %s in the column below their main color", (_, main, more) => {
    expect(new Set(more).size).toBe(32);
    const strays = more.filter((color, at) => {
      const [hue, heading] = [hueOf(color), hueOf(main[at % main.length])];
      return heading !== undefined && (hue === undefined || apart(hue, heading) > 35);
    });
    expect(strays).toEqual([]);
  });
});
