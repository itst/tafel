# SVG icons: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Single-color SVGs arrive on a board as sharp, recolorable icons; all other drawable SVGs arrive as PNG pictures.

**Architecture:** A strict text reader (`svgIcon.ts`) extracts path data and one color from an SVG, or declines. Accepted data becomes a new flat `icon` item that the renderer draws from checked fields; a declined file is drawn through `<img>` and re-encoded as PNG like any upload. Placement, validation and commands extend the code that handles images and pen strokes.

**Tech stack:** TypeScript, Vite, Vitest (happy-dom), Yjs. No new dependencies.

**Spec:** `docs/svg-icons.md`

## Global constraints

- No SVG markup from a file, peer or clipboard is stored on a board or put into the page.
- The relay's CSP and Trusted Types rules stay unchanged: no `DOMParser`, `innerHTML` or similar.
- Item fields are plain values, never objects or arrays.
- Colors are stored as `#rrggbb`.
- No comments in source files; names, types and docstrings (`AGENTS.md`).
- Work in `app/`. Run one test file with `npx vitest run src/<file>`, everything with `npm run check`.
- The sample Noun Project files are not ours to publish: tests use hand-written SVGs only.
- Commit messages follow the existing style (plain sentence, body where useful) and end with the `Co-Authored-By` line. No pull requests.

## Review focus

1. An icon with an invisible `fill="none"` background rectangle path (Material icons): still an icon, trimmed to what is visible. Task 1.
2. Path data broken over several lines: stays one path. Task 1.
3. A 24 × 24 icon: placed at a usable size, not 24 px. Task 3.
4. An SVG that fits the rule but draws nothing (a zero-width path): takes the picture route, no error. Task 3.
5. Several files dropped at once, one of them broken: the others are added, one notice names the broken one. Task 4.

## Files

| File | Role |
|---|---|
| `src/svgIcon.ts` (new) | Pure text functions: `readIcon`, `sizedSvg` |
| `src/model.ts` | `IconItem`, `keepsAspect`, `STROKE_KINDS` |
| `src/sanitize.ts` | Validation and size of icons |
| `src/render.ts`, `src/itemStyles.ts` | Drawing |
| `src/arrange.ts`, `src/controller.ts`, `src/route.ts`, `src/voting.ts`, `src/votingUi.ts` | Proportions, connectors, voting |
| `src/images.ts` | Browser part: measuring, drawing to PNG, `importImage` |
| `src/imageImport.ts` | Accepting SVGs, placing icons |
| `src/io.ts` | Uses the shared `drawSvg` |

---

### Task 1: Read an SVG as text

**Files:** create `src/svgIcon.ts`, `src/svgIcon.test.ts`

**Produces:**

```ts
export const SVG_TYPE = "image/svg+xml";
export const MAX_ICON_PATH = 200_000;
export const MAX_ICON_PATHS = 500;
export type IconSource = { path: string; evenOddPath: string; color: string; viewBox?: Box };
export const isIconPath: (value: unknown) => value is string;
export function readIcon(source: string): IconSource | undefined;
export function sizedSvg(source: string, side: number): string | undefined;
```

**Rules for `isIconPath`:** at most `MAX_ICON_PATH` characters and `MAX_ICON_PATHS` lines. Empty is valid; otherwise every line starts with `M` or `m` and holds only `MmLlHhVvCcSsQqTtAaZz0-9eE.,+-` and spaces. The regex must run in linear time.

**Rules for `readIcon`:** scan the text front to back with sticky regexes and a stack of open elements; return `undefined` at the first thing not listed here.

- Skip a byte order mark, one XML declaration, comments, and whitespace between tags.
- One root `svg`; below it only `g` and `path`, correctly closed. No nested `svg`.
- Attributes without effect on the drawing are ignored: `xmlns`, `xmlns:*`, `version`, `id`, `class`, `role`, `focusable`, `clip-rule`, `data-*`, `aria-*`; on the root also `x` and `y`. `stroke` is allowed only as `none`. Any other attribute not named below, or one given twice, declines the file.
- `fill` and `fill-rule` (`nonzero`, `evenodd`) are inherited through `svg` and `g`. Fill: `#rgb`, `#rrggbb`, `black`, `currentColor` (black), `none`. Default black and `nonzero`.
- A path with fill `none` or an empty `d` is skipped. The rest must share one color, and at least one must remain.
- In `d`, every run of whitespace becomes one space and the ends are trimmed, so line breaks only separate paths. The results must pass `isIconPath`.
- `viewBox` comes from the attribute (four numbers, positive size), else from `width` and `height` as `0 0 w h`, else it is absent. Lengths may end in `px` or `pt`; a percentage counts as absent.

**Rules for `sizedSvg`:** finds the root tag after any prolog (here a doctype is allowed too) and returns the source with `width` and `height` replaced so the longer side is `side`, in the proportions of the `viewBox`, else of `width` and `height`, in which case a matching `viewBox` is added. Everything else stays as it was. `undefined` when there is no root tag or neither gives a size.

- [ ] **Step 1: Write the failing tests**

```ts
const svg = (body: string, attrs = 'viewBox="0 0 100 100"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`;
const SQUARE = "M0 0h10v10z";

it("reads a Noun Project style file", () => {
  const source = `<?xml version="1.0" encoding="UTF-8"?>\n<svg width="1200pt" height="1200pt" version="1.1" viewBox="0 0 1200 1200" xmlns="http://www.w3.org/2000/svg">\n <g fill="#04f258">\n  <path d="${SQUARE}"/>\n  <path d="m5 5h2v2z" fill-rule="evenodd"/>\n </g>\n</svg>`;
  expect(readIcon(source)).toEqual({ path: SQUARE, evenOddPath: "m5 5h2v2z", color: "#04f258", viewBox: { x: 0, y: 0, w: 1200, h: 1200 } });
});
it("is black without a fill and expands short colors", () => {
  expect(readIcon(svg(`<path d="${SQUARE}"/>`))?.color).toBe("#000000");
  expect(readIcon(svg(`<path fill="currentColor" d="${SQUARE}"/>`))?.color).toBe("#000000");
  expect(readIcon(svg(`<path fill="#F0a" d="${SQUARE}"/>`))?.color).toBe("#ff00aa");
});
it("skips invisible background paths", () => {
  expect(readIcon(svg(`<path d="M0 0h24v24H0z" fill="none"/><path d="${SQUARE}"/>`))?.path).toBe(SQUARE);
});
it("keeps path data broken over lines as one path, and separate paths apart", () => {
  expect(readIcon(svg(`<path d="M0 0\n\th10\n v10z"/><path d="${SQUARE}"/>`))?.path).toBe(`M0 0 h10 v10z\n${SQUARE}`);
});
it("takes the view box from width and height, ignoring percentages", () => {
  expect(readIcon(svg(`<path d="${SQUARE}"/>`, 'width="20px" height="10"'))?.viewBox).toEqual({ x: 0, y: 0, w: 20, h: 10 });
  expect(readIcon(svg(`<path d="${SQUARE}"/>`, 'width="100%" height="100%"'))?.viewBox).toBeUndefined();
});
it.each([
  ["two colors", `<path fill="#ff0000" d="${SQUARE}"/><path d="${SQUARE}"/>`],
  ["a gradient", `<path fill="url(#a)" d="${SQUARE}"/>`],
  ["a named color", `<path fill="red" d="${SQUARE}"/>`],
  ["a transform", `<g transform="scale(2)"><path d="${SQUARE}"/></g>`],
  ["a style", `<path style="fill:red" d="${SQUARE}"/>`],
  ["opacity", `<path opacity=".5" d="${SQUARE}"/>`],
  ["a stroke", `<path stroke="#000000" d="${SQUARE}"/>`],
  ["an event handler", `<path onload="alert(1)" d="${SQUARE}"/>`],
  ["a script", `<script>alert(1)</script><path d="${SQUARE}"/>`],
  ["other shapes", `<circle r="5"/><path d="${SQUARE}"/>`],
  ["text", `<text>Created by</text><path d="${SQUARE}"/>`],
  ["loose text", `hello<path d="${SQUARE}"/>`],
  ["an entity in path data", `<path d="&#77;0 0h1"/>`],
  ["foreign characters in path data", `<path d="M0 0 url(x)"/>`],
  ["path data without a start", `<path d="h10v10z"/>`],
  ["a repeated attribute", `<path d="${SQUARE}" d="${SQUARE}"/>`],
  ["an unclosed group", `<g><path d="${SQUARE}"/>`],
  ["nothing visible", `<path fill="none" d="${SQUARE}"/>`],
  ["nothing at all", ""],
])("declines %s", (_, body) => expect(readIcon(svg(body))).toBeUndefined());
it("declines what is not a lone svg element", () => {
  const icon = svg(`<path d="${SQUARE}"/>`);
  for (const source of ["", "plain text", "<html></html>", icon + icon, icon.slice(0, -6), `<!DOCTYPE svg [<!ENTITY a "b">]>${icon}`])
    expect(readIcon(source)).toBeUndefined();
});
it("declines oversized drawings", () => {
  expect(readIcon(svg(`<path d="M0 0${" h1".repeat(MAX_ICON_PATH / 3)}"/>`))).toBeUndefined();
  expect(readIcon(svg(`<path d="${SQUARE}"/>`.repeat(MAX_ICON_PATHS + 1)))).toBeUndefined();
});
it("sizes the root element by its view box or its own size", () => {
  expect(sizedSvg('<svg viewBox="0 0 10 20"><rect width="3"/></svg>', 1024)).toBe('<svg viewBox="0 0 10 20" width="512" height="1024"><rect width="3"/></svg>');
  expect(sizedSvg('<svg width="20" height="10"/>', 1024)).toBe('<svg viewBox="0 0 20 10" width="1024" height="512"/>');
  expect(sizedSvg("<svg/>", 1024)).toBeUndefined();
  expect(sizedSvg("plain text", 1024)).toBeUndefined();
});
```

- [ ] **Step 2:** `npx vitest run src/svgIcon.test.ts`: fails, module missing.
- [ ] **Step 3:** Implement `src/svgIcon.ts` by the rules above, sharing the tag and attribute scanner between both functions.
- [ ] **Step 4:** Same command: passes.
- [ ] **Step 5:** Commit "Read single-color SVG icons as plain path data".

---

### Task 2: The icon item

**Files:** modify `src/model.ts`, `src/sanitize.ts`, `src/render.ts`, `src/itemStyles.ts`, `src/arrange.ts`, `src/controller.ts` (`applyResize`), `src/route.ts` (`OBSTACLE_KINDS`), `src/voting.ts`, `src/votingUi.ts`; tests beside them, new `src/votingUi.test.ts`

**Consumes:** `isIconPath` from Task 1.

**Produces:**

```ts
export type IconItem = Boxed & {
  kind: "icon"; path: string; evenOddPath: string;
  vx: number; vy: number; vw: number; vh: number; color: string;
};
export const keepsAspect: (item: Item) => boolean;
```

`IconItem` joins `BoxItem`; `keepsAspect` is true for images and icons.

- [ ] **Step 1: Write the failing tests** with `icon = { id: "i", kind: "icon", x: 0, y: 0, w: 200, h: 100, path: "M0 0h20v10z", evenOddPath: "", vx: 5, vy: 6, vw: 20, vh: 10, color: "#000000" }`:
  - `sanitize.test.ts`: `icon` is valid, also with only `evenOddPath`. Invalid: both paths empty; `path: "M0 0<script>"`; `path: undefined`; `vw: 0`; `vh: -1`; `vx: NaN`; `color: "red"`. `itemSize` grows by the length of both paths.
  - `boardDoc.test.ts`: an icon survives `fromItems` → `encode` → `new BoardDoc`, and after a move its stored entry in `items` is unchanged, as the existing stroke test checks for ink.
  - `controller.test.ts` (happy-dom): with an icon on the board and selected, `applyColor("#e53935", "stroke")` sets its color and one undo restores it; `applyColor(…, "fill")` changes nothing. The drawn item holds an `svg` with `viewBox="5 6 20 10"` and one `path` with `d` and `fill` from the item; an icon with two lines in `path` and one in `evenOddPath` draws three paths, the last with `fill-rule="evenodd"`.
  - `controller.test.ts`: dragging the bottom-right corner of an icon keeps `w / h` at 2 (use the `pointer` helper there).
  - `arrange.test.ts`: the three existing aspect-ratio tests for images also run for an icon.
  - `route.test.ts`, `voting.test.ts`, `votingUi.test.ts`: `isObstacle(icon)` and `isVotable(icon)` are true, `itemLabel(icon)` is `"Icon"`.
- [ ] **Step 2:** `npx vitest run src`: the new tests fail.
- [ ] **Step 3: Implement.**
  - `sanitize.ts`: `case "icon"`; `vx`, `vy` within `MAX_COORDINATE`; `vw`, `vh` above 0 and at most `MAX_EXTENT`.
  - `model.ts`: add `"icon"` to `STROKE_KINDS`, so icons use the palette of text and strokes.
  - `render.ts`: a `rect` with class `icon-hit` the size of the item, then a nested `svg` (`viewBox` from `vx vy vw vh`, `preserveAspectRatio="none"`, default clipping) with one `path` per line.
  - `itemStyles.ts`: `.icon-hit { fill: none; pointer-events: all; }`.
  - Replace the `kind === "image"` checks in `sizedLike`, `scaleItems` and `applyResize` with `keepsAspect`; update their docstrings.
- [ ] **Step 4:** `npm run check`: passes.
- [ ] **Step 5:** Commit "Add icon items: recolorable drawings from path data".

---

### Task 3: Place icons and draw other SVGs

**Files:** modify `src/images.ts`, `src/imageImport.ts`, `src/io.ts`; tests `src/images.test.ts` (new, happy-dom), `src/imageImport.test.ts`

**Consumes:** `readIcon`, `sizedSvg`, `SVG_TYPE`, `IconItem`.

**Produces:**

```ts
// images.ts
export type IconDrawing = Pick<IconItem, "path" | "evenOddPath" | "vx" | "vy" | "vw" | "vh" | "color">;
export function trimIcon(icon: IconSource, drawn: Box): IconDrawing | undefined;
export async function drawSvg(source: string): Promise<Blob>;
export async function importImage(file: Blob): Promise<EncodedImage | IconDrawing | undefined>;
// imageImport.ts
export const MIN_ICON_SIZE = 96;
export type ReencodeResult = PromiseSettledResult<EncodedImage | IconDrawing | undefined>;
export function placeImages(results: ReencodeResult[], at: Point, step: number): (ImageItem | IconItem)[];
```

- [ ] **Step 1: Write the failing tests**
  - `trimIcon`: a drawing at `{ x: 10, y: 20, w: 30, h: 40 }` in view box `0 0 100 100` gives `vx 10, vy 20, vw 30, vh 40`; one reaching from -50 to 150 is cut to the view box; without a view box the drawn box is used as is; zero width, zero height or no overlap with the view box gives `undefined`.
  - `placeImages`: a 1200 × 600 icon becomes 480 × 240 centred on the point; a 24 × 24 icon becomes 96 × 96; a 200 × 100 icon stays 200 × 100. Path, color and view fields are copied and the result passes `isValidItem`. Images keep their current sizes.
  - `classifyImageFiles`: accepts `image/svg+xml`, rejects one above 4 MB with the existing notice, and the notice for other formats reads `only PNG, JPEG, GIF, WebP, AVIF and SVG images can be added.`
- [ ] **Step 2:** `npx vitest run src/images.test.ts src/imageImport.test.ts`: fails.
- [ ] **Step 3: Implement.**
  - `importImage`: files not of `SVG_TYPE` go to `reencodeImage`. For SVGs, `readIcon` the text, measure, `trimIcon`; if any of these declines, `reencodeImage(await drawSvg(sizedSvg(source, 1024) ?? source))`.
  - Measuring: build the paths with `createElementNS` in an `svg` that is in the document but invisible and takes no space (`position: fixed; visibility: hidden; width: 0; height: 0`), read `getBBox()` of their group, always remove it again.
  - `drawSvg`: the existing `rasterizeSvg` moved from `io.ts`, taking the source text, loading it as a `data:` URL (a `blob:` one taints the canvas in Chrome when it holds a `foreignObject`), scaling down to at most 2048 px and throwing when the image has no size. `io.ts` uses it for Conceptboard icons.
- [ ] **Step 4:** `npm run check`: passes, including the existing Conceptboard tests.
- [ ] **Step 5:** Commit "Turn SVG files into icons or pictures".

---

### Task 4: Let people add SVGs, verify and document

**Files:** modify `src/controller.ts` (`insertImages`), `src/controller.test.ts`, `README.md`, `AGENTS.md`, `docs/svg-icons.md`; delete this plan

**Consumes:** `importImage`, `placeImages`.

- [ ] **Step 1: Write the failing test** in `controller.test.ts`, with `./images` mocked so `importImage` returns an icon drawing for `a.svg`, a PNG for `b.png` and rejects for `c.svg`: `insertImages` adds and selects one icon and one image, and gives exactly one notice, `c.svg could not be read as an image and was not added.`
- [ ] **Step 2:** `npx vitest run src/controller.test.ts`: fails.
- [ ] **Step 3:** Call `importImage` instead of `reencodeImage` in `insertImages`. Drop, paste and the file chooser already end there.
- [ ] **Step 4:** `npm run check`: passes.
- [ ] **Step 5: Check in the built-in browser**, with `npm run build` served by the relay (`npm start`, so its CSP applies). Hand files over by dispatching a `drop` event with `File` objects; read the 12 Noun Project files from `~/Downloads` without copying them into the repository. Expected:
  - All 12 arrive as `icon` items, look like the originals and can be recolored; `noun-skill-bow-mastery` starts as `#04f258`.
  - Corner resize keeps proportions, connectors end at the trimmed box, copy and paste works, and SVG, PNG, PDF and `.tafel.json` exports show the icons in their current color.
  - A two-color SVG, one with only a `viewBox`, and one with a `foreignObject` arrive as pictures or, where the browser refuses, give the "could not be read" notice.
  - An SVG with a `<script>` setting `window.hacked` and an external `<image>` leaves `window.hacked` undefined and causes no request.
  - The console shows no CSP or Trusted Types error.
- [ ] **Step 6: Check in Safari and Firefox:** one Noun Project icon, one two-color SVG, one with only a `viewBox`. If the session cannot drive them, ask the user to drop these three and say so in the report.
- [ ] **Step 7: Document.**
  - `README.md`: images can be SVGs; single-color ones become recolorable icons, others pictures; the security section says SVGs are never stored.
  - `AGENTS.md`: `svgIcon.ts` in the file table; the `icon` item and its flat path fields under the invariants; the stored-images rule refined to "SVG files are never stored: `readIcon` keeps checked path data and one color, anything else is redrawn as PNG"; Trusted Types as the reason for the hand-written reader.
  - `docs/svg-icons.md`: status "built", with the date.
- [ ] **Step 8:** `npm run check`, then commit "Import SVGs as recolorable icons" including the removal of this plan.
