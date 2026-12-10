# Fixes and acceptance criteria for the diagram findings

Findings are in [README.md](README.md). Each issue below has its cause, the fix, and acceptance criteria (AC) that `acceptance.js` checks in the running app against all 29 boards. **R** marks regression criteria that must hold for every board.

## Result

`acceptance.js` run in the dev build on all 29 boards (Chrome, 1600 × 1000):

| Criterion | Before | After |
| --- | --- | --- |
| AC1 self-loops | 6 | 0 |
| AC2 touching items | 7 | 0 |
| AC3 arrowhead overshoot | 1 | 0 |
| AC4 parallel connectors (paths + labels) | 38 | 0 |
| AC5 clipped labels in small items | 9 | 0 |
| AC6 invisible 0 px ink | 18 | 0 |
| AC7 fit shows nothing / sliver export | 2 | 0 |
| AC8 export cut-off | 0 | 0 |
| AC10 RTL labels laid out LTR | 9 | 0 |
| R1 other connectors' paths changed | — | 0 |
| **Total** | **90** | **0** |

AC9 is a unit test (`route.test.ts`). R2 `npm run check`: 260 tests pass.

Still imperfect, within the criteria:
- 1-bit TCP flags fit by wrapping ("UR/G"); a single line needs a smaller minimum font.
- The routed brackets between touching OSI layers sit next to the arrows that map OSI onto TCP/IP.
- Labels of parallel connectors are separated by spreading them along the path. Very tall labels on very short parallel connectors could still touch.

## Bugs (fixed on `fix/diagram-edge-cases`)

### 1 · Self-loops draw nothing
**Cause:** `connectorEndpoints(box, box)` gives the centre twice; routed styles treat the box as containing itself (`nestedPath`).
**Fix:** `selfLoop(box, index)` in `route.ts`: an orthogonal loop over the item's top-right corner that ends with a straight run of at least `ARROW_ROOM` into the right side. Each further loop on the same item is drawn larger, so loops don't coincide.
**AC1** Every connector with `from === to` has a drawn length ≥ 4 × `ARROW_LENGTH`, its label centre lies outside the item, and two loops on one item have different paths.

### 2 · Connectors between touching or almost touching boxes
**Cause:** with a gap of 0, both edge points coincide. With a gap under 14 px, the arrowhead doesn't fit.
**Fix:** a straight connector whose straight path would be shorter than `ARROW_LENGTH` takes the orthogonal route instead (drawn with sharp corners), so it gets a visible line and arrow. Nested boxes keep their current behaviour.
**AC2** Every connector between two different, non-nested items has a drawn length ≥ `ARROW_LENGTH`.

### 3 · Arrowhead longer than its line
**Cause:** `arrowHead` always draws 14 × 14 px, whatever the length of the last segment.
**Fix:** the arrowhead's length and width scale down to the last segment's length.
**AC3** No arrowhead is longer than its connector's drawn path.

### 4 · Parallel and bidirectional connectors coincide
**Cause:** connectors on the same pair of items get identical geometry and labels.
**Fix:** connectors that join the same two items (in either direction) are spread into lanes 16 px apart. Straight connectors run parallel to the centre line and stay clipped to the boxes. Routed ones are offset with mitred corners, so they stay orthogonal and still start on the box border. With n parallel connectors, labels sit at 1/(2n), 3/(2n), … along the path (¼ and ¾ for a pair) instead of all at the middle. Lanes are computed once per render pass. When a sibling is added or removed, the others redraw.
**AC4** Within each group of parallel connectors, path midpoints are ≥ 10 px apart and non-empty labels don't overlap.

### 5 · Label padding hides text in small items
**Cause:** `.cell` padding is a fixed 12 px.
**Fix:** notes and shapes smaller than 96 px on a side get a padding of min(w, h) / 8. Anything 96 px or more keeps 12 px, so ordinary items look exactly as before.
**AC5** No note or shape label at least 24 px on each side is clipped (`scrollWidth/Height ≤ clientWidth/Height`).

### 6 · Ink 0 px tall or wide is invisible
**Cause:** `viewBox="0 0 860 0"` (or an svg height of 0) disables rendering.
**Fix:** a degenerate axis (size or view size 0) is drawn 1:1 in a 1 px band centred on the stroke.
**AC6** Every ink stroke shows on screen with a width and height > 0.

### 7 · Fit shows empty space; useless raster exports
**Cause:** `fitView` centres the content even when it can't fit at `MIN_ZOOM`. `rasterScale` shrinks a 10 M px board to 16384 × 4 px.
**Fix:** when the content can't fit at the minimum zoom on an axis, fitting shows the start of the content on that axis (top or left) instead of its middle. A raster export whose shorter side would be under 64 px fails with the existing toast ("Try Export SVG instead"), instead of downloading a sliver.
**AC7** After **Fit**, at least one item is inside the visible canvas on every board. Raster export of the solar-system board reports failure and downloads nothing.

### 8 · Export cuts off connector labels (not fixed: not reproduced)
The README suspected this because `exportBounds` uses box items only. The check found nothing outside the exported viewBox on any board, before or after the fixes (`EXPORT_PADDING` = 40 px covers labels and self-loops here), so the code is unchanged.
**AC8** The exported SVG's viewBox contains every connector path and non-empty label. It holds on all 29 boards.

### 9 · Router gives up when all ports are covered
**Cause:** when an overlapping box blocks every port of an endpoint, the search finds nothing and `fallback` ignores *every* obstacle.
**Fix:** before falling back, search again treating only the boxes that overlap the endpoints as passable.
**AC9** (unit test) With the target covered on all sides, the route still avoids an unrelated obstacle between the two items.

### 10 · Bidi
**Cause:** labels have no base direction. Text items are `text-align: left`.
**Fix:** `dir="auto"` on every label. Text items and frame titles align to `start`.
**AC10** Labels whose first strong character is Arabic or Hebrew compute to `direction: rtl`. Latin labels stay `ltr`.

### R · Regressions
**R1** Every connector not covered by fixes 1–4 has exactly the same path data (`d`) as before the change. **R2** `npm run check` passes.

## Limits

Built on the same branch: L1–L5. Not built: L6 and L7 (see below).

**Compatibility.** The new fields are optional (`ends`, `fillOpacity`, `font`), so older clients ignore them and draw the item as before. `shape: "diamond"` is a new value: an older client's `isValidItem` rejects it, so a peer that hasn't reloaded yet doesn't show diamonds. It doesn't delete them, though: `BoardDoc.apply` only removes ids it once had, and the update bar asks open pages to reload.

### L1 · Connector ends
Arrowheads were drawn on every connector. Now `ends?: "none" | "both"` (absent = arrow at `to`), with three buttons next to the route buttons. New connectors use the last choice, like the route. Routes leave `ARROW_ROOM` before a start arrowhead too.
**AC-L1** A connector with `ends: "none"` draws no arrowhead; `"both"` draws one at each end, each no longer than its segment. Connectors without `ends` look as before (R1). The Königsberg, Hasse, use-case, ER, circuit and fishbone boards use arrowless lines where the notation has no direction.

### L2 · Connectors meet the outline
Straight connectors stopped at the bounding box. Now they end on the actual outline of ellipses and diamonds. Rectangles are unchanged. (Routed connectors already end at the mid-edges, which lie on all three outlines.)
**AC-L2** Every straight connector end at an ellipse or diamond lies on its outline (within 1 px).

### L3 · Diamond shape
Diamonds had to be drawn in ink with a text item on top. Now `shape: "diamond"`, chosen with a Rectangle/Ellipse/Diamond switch for selected shapes. Its label fits the inscribed rectangle. It's a routing obstacle like any shape.
**AC-L3** BPMN gateways and ER relationships are diamond shapes with their name inside: labels aren't clipped (AC5), and no route crosses a diamond.

### L4 · Translucent fill
Fills were opaque. Now `fillOpacity?: number` (0.1–1) on shapes, with a "See-through" toggle (0.5). Labels stay opaque.
**AC-L4** The Venn circles are see-through (`fill-opacity` 0.5), so their overlaps show mixed colours.

### L5 · Monospace
There was no fixed-width font. Now `font?: "mono"` on notes, text and shapes, with a "Mono" toggle. Font fitting accounts for it.
**AC-L5** The RFC 8446 ASCII art is set in a monospace font: every character has the same advance width, so its columns line up.

### R (again)
**R1** Every connector that doesn't touch an ellipse or diamond with a straight end has the same path as before these changes, on the unchanged boards. **R2** `npm run check` passes.

### Results
Checked with `acceptance.js` on all 29 boards against the baseline taken just before L1–L5: **0 failures** (AC-L1 to AC-L5, AC1 to AC10, R1). R1 skips the BPMN and ER boards, whose ink diamonds became shapes. In the browser, the context bar's Rectangle/Ellipse/Diamond, See-through and Mono controls each change a selected shape, and three undos restore it. The arrowhead choice in the connector tool stays marked. While testing, a change to only the default arrowheads didn't redraw the bar (memoised on route but not ends); that is fixed. `npm run check`: 31 files, 270 tests passed.

### Not built
- **L6 Connector to connector** (UML association classes, BPMN attachments) needs connectors to depend on other connectors' geometry: ordering, cycles, and a way to drop onto a line. It's a change of its own.
- **L7 Tightly nested frame titles.** A title band is 30 px. With 6 px insets, eight titles can't fit wherever they are drawn, so moving them can't solve it. Options are a smaller title band for nested frames or a hint while snapping; both need a product decision.
