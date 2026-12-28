import { expect, it } from "vitest";
import { createBoxItem } from "../board/model";
import { itemLabel } from "./ranking";

it("names items without text by what they are", () => {
  expect(itemLabel({ id: "i", kind: "icon", x: 0, y: 0, w: 200, h: 100, path: "M0 0h20v10z", evenOddPath: "", vx: 5, vy: 6, vw: 20, vh: 10, color: "#000000" })).toBe("Icon");
  expect(itemLabel(createBoxItem("sticky", { x: 0, y: 0, w: 100, h: 100 }))).toBe("Sticky note");
});
