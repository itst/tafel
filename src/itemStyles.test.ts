import { expect, it } from "vitest";
import { ITEM_STYLES } from "./itemStyles";

it("never positions or transforms HTML in a foreignObject: WebKit then paints it without the board's pan and zoom", () => {
  expect(ITEM_STYLES).not.toMatch(/[{;\s](position|transform|will-change|opacity)\s*:/);
});
