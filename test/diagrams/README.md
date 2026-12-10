# Real-world diagrams as Tafel stress tests

29 well-known diagrams (UML, BPMN, ER, org charts, network/protocol figures, science sketches), each picked because it pushes Tafel's renderer somewhere uncomfortable. Every board's header names its source and what it stresses; [boards.md](boards.md) lists them all.

- `node generate.mjs` rebuilds `boards/*.tafel.json` (deterministic ids `<slug>-<n>`, so findings below can name items).
- Import them with **Import** (several files at once work). Use a separate origin, e.g. the `tafel-dev-frames` launch config, to keep them out of your own boards.
- They are built the way a person would build them in Tafel: diamonds and stick figures are ink, lifelines are 2 px rectangles, joints and lifeline points are zero-size items.

## Findings

Fixes, acceptance criteria and before/after results: [FIXES.md](FIXES.md). Finding 8 (export cut-off) did not reproduce.

Checked two ways: every connector was routed headlessly with `src/route.ts` (crossings, zero-length paths, parallel edges, label collisions), and every board was opened in the dev build (Chrome) and checked through the DOM and screenshots.

### Bugs and visible defects

1. **Self-loops collapse to nothing** (02 DFA, connectors `dfa-div3-c-8/13/21/26/34/39`). A connector whose `from` equals `to` renders as `M55 55L55 55` with an empty arrowhead. *straight*: the label sits at the item's centre, hidden under the shape (connectors are drawn below items). *angled/rounded*: `containsBox(to, from)` is true for the same box, so `nestedPath` puts the label on the item's top edge. The UI can't create these (`boxItemUnder` skips the source), but import, paste and peers can, and state machines need them.
2. **Connectors between touching boxes** (13 OSI, `osi-tcpip-c-26…31`). Boxes stacked with gap 0, which snapping makes easy, give straight connectors of zero length, so no line and no arrow. Angled ones become six C-shaped detours (`M-540 30L-514 30L-514 90L-540 90`, …) that merge into one bracket line with arrowheads pointing back into the boxes.
3. **Arrowhead longer than its line** (09 git-flow, `git-flow-c-30`). With a 4 px gap the 14 px arrowhead overshoots past the source. Same family as 2: nothing guards `arrowHead` when the last segment is shorter than `ARROW_LENGTH`.
4. **Parallel and bidirectional connectors are indistinguishable** (01, 02, 04, 06, 07, 10, 11). Two connectors on the same pair get identical paths, so the labels sit exactly on top of each other. In Königsberg the two bridges A–B show as one line with one readable label. A→B plus B→A reads as one double-headed arrow with a single label. All three route styles are affected.
5. **Label padding swallows small items** (23 TCP header `tcp-header-39…44`, 09 git-flow tags). `.cell` has a fixed 12 px padding, so a 28 px-wide shape leaves 4 px for text and URG/ACK/… break into single letters that are clipped even at the 10 px minimum. A 26 px-tall sticky leaves 2 px, so the tags "0.1"/"1.0" are invisible. Padding should probably scale down with the item size.
6. **Zero-height (or zero-width) ink is invisible** (14 Feynman time axis, 17 Ishikawa spine, 22 Darwin crossbars). `vh: 0` gives `viewBox="0 0 860 0"`, which disables rendering. The pen pads its boxes so it never makes these, but import and peers can, and `isValidItem` accepts `vw`/`vh` = 0.
7. **Fit to content can show an empty screen** (24 solar system). The board is about 10 M px wide. At `MIN_ZOOM` 0.1, fitting centres on its middle, where there is nothing, and gives no hint. Exporting it gives a **16384 × 4 px** PNG/PDF (`rasterScale` caps the long side), which is unusable.
8. **Connector labels overflow their 200 × 60 box** (05 OAuth: 200 × 144, 06 TLS, 01 TCP). The box has `overflow: visible`, so the text is drawn but may cover neighbouring items. Long URLs wrap anywhere, which is fine, but export bounds ignore labels (`exportBounds` uses box items only), so a label near the board's edge can be cut off in SVG/PNG/PDF.

### Limits a real diagram runs into (not bugs, but worth knowing)

- **Only arrowed connectors.** Undirected edges (Königsberg, Hasse, Petri, use-case associations, circuit wires, fishbone bones) all get arrowheads. Bones and wires drawn through zero-size joints get an arrowhead at every joint (17, 26).
- **No connector-to-connector**, so UML association classes and BPMN message flows that attach to a flow can't be drawn.
- **Opaque fills only** (12 Venn). The overlaps the diagram is about can't be shown. Dark fills with light text (C4's house style) aren't possible because labels are always dark.
- **Connectors attach to bounding boxes.** Diamonds and stick figures are ink, so connectors stop at the box corners or mid-edges. Ink is not an obstacle, so routes may cut through it.
- **Text has no monospace option**, so the RFC 8446 ASCII art (06) loses its columns.
- **Bidi:** labels have no `dir="auto"` and text items are always `text-align: left`. A label starting with Arabic (25: "المادة ٧ · Art. 7") is laid out with an LTR base direction, and Arabic text items are left-aligned.
- **Tight frame nesting** (28, right copy). Inner title bands sit on the parent's, so eight titles overprint into one smudge. The frames panel handles identical frames correctly (siblings).
- **All four ports covered.** In an early org-chart layout a box covered by another on all sides made the router give up and use the obstacle-ignoring Z path straight through three departments. A target covered on only some sides is handled well (routes to a free port).

### Checked and fine

- Text at x = 9 999 000 renders crisply at zoom 1, with no float jitter.
- Out-of-range items are skipped on import with a toast ("1 item … could not be imported") for Voyager 1 at 24.9 M px.
- 118 periodic-table labels fit, with no clipping. Long names shrink correctly.
- CJK, Cyrillic, combining marks, ZWJ emoji and flags render. An Arabic frame title fits.
- Headless routing of every board takes ≤ 5 ms in total, about 1 ms for the slowest connector (Unix history).
- Nested frames 4 deep (Kubernetes), shapes inside shapes (Bitcoin) and connectors from a frame to its own content all route as expected.
