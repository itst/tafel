import { expect, it } from "vitest";
import { familyOf, fontFaces } from "./relayFonts";

it("quotes any name, so it cannot end the style it is in", () => {
  expect(familyOf("Company Sans")).toBe('"Company Sans"');
  expect(familyOf('a"; x: \\b\n')).toBe('"a\\22 ; x: \\5c b\\a "');
  expect(familyOf("</style>")).toBe('"\\3c /style\\3e "');
});

it("declares a face for each style a font has", () => {
  const css = fontFaces({ name: "Company Sans", regular: "a.woff2", "bold-italic": "b.ttf" }, (file) => `fonts/${file}`);
  expect(css.match(/@font-face/g)).toHaveLength(2);
  expect(css).toContain('font-family: "Company Sans"; font-weight: 400; font-style: normal; src: url("fonts/a.woff2")');
  expect(css).toContain('font-weight: 700; font-style: italic; src: url("fonts/b.ttf")');
});
