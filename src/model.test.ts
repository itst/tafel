import { describe, expect, it } from "vitest";
import { CONNECTOR_COLOR, createConnector, isCreatableKind, MORE_FILL_COLORS } from "./model";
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
