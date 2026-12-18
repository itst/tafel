# How to write a Tafel board

Tafel is a whiteboard for workshops and diagrams. A board is a JSON list of items that you place yourself, in pixels. `x` grows to the right, `y` grows **downward**, and `x`, `y` are an item's top left corner. The board has no edges; start near 0, 0. Later items lie on top of earlier ones, so list frames and backgrounds first.

```
{ "format": "tafel", "version": 1, "name": "Board name", "items": [ … ] }
```

Write in the language of the request.

## Plan before you write

1. Decide the form: workshop, flow, architecture, matrix, timeline or map.
2. Decide the grid: the columns, the rows and one size for items of the same role.
3. Calculate every position from that grid. Do not estimate.
4. Check the list at the end of this guide.

## Items

Every item has `id` (short, unique, at most 64 characters, such as `cart`) and `kind`. All but connectors have `x`, `y`, `w`, `h`. Colors are always `#` and six hex digits. Leave out optional fields you do not need. Unknown kinds and wrong values make Tafel drop the item.

| `kind` | Required fields | Optional fields | Usual size |
| --- | --- | --- | --- |
| `sticky` | `text`, `color`, `fontSize` | `runs`, `typeface`, `font`, `angle`, `group`, `locked` | 160 × 160, `fontSize` 18 |
| `text` | `text`, `color` (of the letters), `fontSize` | as `sticky` | one line: `h` = 1.5 × `fontSize` |
| `shape` | `shape`, `text` (may be `""`), `color` (fill), `fontSize` | as `sticky`, and `fillOpacity`, `lineColor`, `lineWidth`, `lineStyle` | below |
| `frame` | `text` (title), `color` (fill) | `order`, `fillOpacity`, `lineColor`, `lineWidth`, `lineStyle`, `group`, `locked` | 920 × 440 |
| `connector` | `from`, `to` (ids), `color` | `route`, `ends`, `label`, `runs`, `labelAt`, `locked` | – |
| `icon` | `path`, `evenOddPath`, `vx`, `vy`, `vw`, `vh`, `color` | `angle`, `group`, `locked` | any |
| `ink` | `path`, `vw`, `vh`, `color`, `width` | `angle`, `group`, `locked` | any |

- **`shape`:** `rect` 180 × 110, `ellipse` 180 × 110, `triangle` 160 × 140, `diamond` 180 × 120, `cylinder` 140 × 160 (data store), `chevron` 200 × 100 (phase), `speech` 200 × 140, `cloud` 220 × 140 (outside system), `star` 170 × 160.
- **`fontSize`:** 10, 12, 14, 16, 18, 20, 24, 28, 32, 40, 48, 64, 80, 96 or larger, at most 400.
- **`runs`** format parts of a text: `[{ "insert": "Goal: ", "attributes": { "bold": true } }, { "insert": "ship it" }]`. Formats are `bold`, `italic` and `strike`. Together the runs must hold exactly the item's `text`. Markdown is not understood.
- **`typeface`:** `serif` or `hand`. For code use `"font": "mono"` instead.
- **`fillOpacity`:** 0.1 to 1. Always give frames `"fillOpacity": 1`.
- **`lineWidth`:** 0 (no line) to 40. **`lineStyle`:** `dashed`.
- **`angle`:** degrees clockwise, 0 to 360. Not for frames.
- **`group`:** items with the same short text here move together.
- **`locked`:** `true` keeps an item from being moved by accident. Good for a drawing in the background.
- **`icon`** is a drawing in one color. `path` holds SVG path data, one path per line (`\n`), each starting with `M`; `evenOddPath` is `""`. `vx`, `vy`, `vw`, `vh` are its SVG viewBox. Keep `w` : `h` equal to `vw` : `vh`.
- **`ink`** is a pen line. Its `path` is **one line without `\n`**, with only the commands `M`, `Q`, `L` and `l`; start each further stroke with another `M`. `vw`, `vh` are normally `w`, `h`.
- Photos are not possible. At most 1,000 items and 256 KB.

## What Tafel does by itself

- **Arrows** connect two items by id and follow them. Give only the two ends, never coordinates. `"route": "angled"` or `"rounded"` goes **around** items in the way. Without `route` an arrow is a straight line **through** whatever lies between. Use `angled` for flows and architecture.
- `ends` is `both` or `none`; without it there is an arrowhead at `to`.
- **Arrow labels** are placed automatically. Keep them to one to three words, such as `yes`.
- **Text in stickies and shapes** is centered, wraps, and shrinks to fit. Give it room.
- **Text items** do not shrink. They start at the top left, wrap at `w`, and run on below `h` if it is too small.
- **A frame's title** stands above its box, 48 px high, in large letters. It is cut off if it is longer than the frame. Nothing may lie there.

## How much text fits

A letter is about 0.55 × `fontSize` wide, a line 1.25 × `fontSize` high. Stickies and shapes have 12 px of padding.

- A sticky of 160 × 160 at 18 holds about 13 letters a line and 5 lines: some 45 letters.
- A rectangle of 240 × 90 at 18 holds about 21 letters a line and 2 lines.
- Only the middle **half** of a diamond's width and height is free for text, and about two thirds of a cloud's. Give a diamond 240 × 140 and at most 20 letters.
- The longest word has to fit on one line. This matters for long German words.
- A text item needs `h` = number of lines × 1.25 × `fontSize` + 4.

## Arranging

**Title:** a text at `x` 0, `y` -200, `fontSize` 56, and one line under it at `y` -112, `fontSize` 24, `#757575`, which says what the board is for. The first frame's box starts at `y` 0. Without frames, the first items do.

**Workshop boards**
- Columns every 960 px: frames 920 wide with 40 px between them (`x` 0, 960, 1920). Below a frame leave 70 px before the next box, for its title.
- Number the frames in the order of work, with the time: `1 · Set the stage (5 min)`. Tafel lists them row by row; if that is not this order, give every frame an `order`: 0, 1, 2 …
- In each frame put a short instruction at the top: a text 20 px from the left and 16 from the top, `fontSize` 20, `#616161`.
- **Leave the rest of the frame empty** for the group's stickies. 920 × 440 holds about 10 of them, 920 × 800 about 20. Do not invent the group's answers. At most one example sticky.
- End with frames for decisions and actions (who, what, by when).
- A metaphor such as a sailboat or garden deserves a picture. Build it from a few large shapes and icons with `lineWidth` 0, in a frame or area of its own. Put no frames or instructions over it.

**Flows**
- One main direction, from left to right or from top to bottom. Give every step a cell in a grid, its middle in the cell's middle. Cells of 340 × 220 suit shapes of 240 × 100.
- Keep at least 100 px between neighbors, and 140 where an arrow has a label.
- The normal case runs in one straight line. Branches and errors go to the side, in the column of the step they leave.
- Shapes: `ellipse` start and end, `rect` step, `diamond` decision with a question, `cylinder` stored data, `cloud` outside system.
- Every arrow that leaves a decision has a label. Keep loops back short, and leave a free row or column for them.
- Break more than 8 steps in a line into rows or group them in frames, one per phase or system.
- Arrows may cross a frame's border, but should rarely cross each other. Connect to the items, not to the frame.
- When you describe existing code, read it first. Show what it really does, use its own names, and say in the line below the title which part you show. Do not guess.

**Matrices and timelines:** draw axes as thin shapes or connectors between two small texts, and label both ends. Give all fields of a matrix the same size.

**Legend:** if a color has a meaning, explain it in a small legend beside the title or below the board.

## Colors

Text in stickies and shapes is always dark, so fills must be light. Tafel's own colors:

- Stickies: `#fff176` yellow, `#ffcc80` orange, `#f48fb1` pink, `#ce93d8` violet, `#90caf9` blue, `#80deea` turquoise, `#a5d6a7` green, `#ffffff` white.
- Pale fills, good for frames: `#fff9c4`, `#ffe0b2`, `#ffccbc`, `#f8bbd0`, `#e1bee7`, `#d1c4e9`, `#c5cae9`, `#bbdefb`, `#b2ebf2`, `#b2dfdb`, `#c8e6c9`, `#dcedc8`, `#f0f4c3`, `#f5f5f5`, `#eceff1`.
- Stronger fills, still light enough: `#64b5f6`, `#4dd0e1`, `#4db6ac`, `#81c784`, `#aed581`, `#ffd54f`, `#ffb74d`, `#ff8a65`, `#90a4ae`.
- Letters, lines and icons: `#212121`, `#757575`, `#1565c0`, `#00695c`, `#2e7d32`, `#e53935`, `#ef6c00`, `#7b1fa2`, `#455a64`.
- Arrows: `#546e7a`. Use `#e53935` only for errors.

Use few colors. If the person names colors, use them everywhere: frames, shapes, lines and title. Dark fills are fine for shapes without text.

## Sample: a workshop

```json
{"format":"tafel","version":1,"name":"Project kickoff","items":[
{"id":"title","kind":"text","x":0,"y":-200,"w":1880,"h":76,"text":"Project kickoff","color":"#1565c0","fontSize":56},
{"id":"purpose","kind":"text","x":0,"y":-112,"w":1880,"h":36,"text":"Agree on the goal and the first steps. About 45 minutes.","color":"#757575","fontSize":24},
{"id":"goal","kind":"frame","x":0,"y":0,"w":920,"h":440,"text":"1 · Goal (15 min)","color":"#bbdefb","fillOpacity":1},
{"id":"goal-how","kind":"text","x":20,"y":16,"w":880,"h":30,"text":"What will be better when we are done? One idea per sticky.","color":"#616161","fontSize":20},
{"id":"goal-example","kind":"sticky","x":20,"y":80,"w":160,"h":160,"text":"Example: new customers start without help","color":"#ffffff","fontSize":18},
{"id":"risks","kind":"frame","x":960,"y":0,"w":920,"h":440,"text":"2 · Risks (15 min)","color":"#ffe0b2","fillOpacity":1},
{"id":"risks-how","kind":"text","x":980,"y":16,"w":880,"h":30,"text":"What could stop us? Put the biggest risk on the left.","color":"#616161","fontSize":20},
{"id":"actions","kind":"frame","x":0,"y":510,"w":1880,"h":440,"text":"3 · First steps (15 min)","color":"#c8e6c9","fillOpacity":1},
{"id":"actions-how","kind":"text","x":20,"y":526,"w":1840,"h":30,"text":"Who does what by when? Every step needs a name and a date.","color":"#616161","fontSize":20}
]}
```

## Sample: a flow

Gaps of 100 px, and 140 beside the diamond for the labels. All middles are in line: the rectangles (100 high) start at `y` 20, the diamond (140 high) at 0.

```json
{"format":"tafel","version":1,"name":"Sign-in","items":[
{"id":"title","kind":"text","x":0,"y":-200,"w":1600,"h":76,"text":"Sign-in","color":"#212121","fontSize":56},
{"id":"purpose","kind":"text","x":0,"y":-112,"w":1600,"h":36,"text":"What happens between the form and the start page.","color":"#757575","fontSize":24},
{"id":"start","kind":"shape","shape":"ellipse","x":0,"y":20,"w":240,"h":100,"text":"Form opened","color":"#f5f5f5","fontSize":18},
{"id":"enter","kind":"shape","shape":"rect","x":340,"y":20,"w":240,"h":100,"text":"Enter email and password","color":"#bbdefb","fontSize":18},
{"id":"check","kind":"shape","shape":"diamond","x":720,"y":0,"w":240,"h":140,"text":"Correct?","color":"#fff9c4","fontSize":18},
{"id":"session","kind":"shape","shape":"rect","x":1100,"y":20,"w":240,"h":100,"text":"Create session","color":"#bbdefb","fontSize":18},
{"id":"home","kind":"shape","shape":"ellipse","x":1440,"y":20,"w":240,"h":100,"text":"Start page","color":"#c8e6c9","fontSize":18},
{"id":"message","kind":"shape","shape":"rect","x":720,"y":260,"w":240,"h":100,"text":"Show message","color":"#ffccbc","fontSize":18},
{"id":"users","kind":"shape","shape":"cylinder","x":1150,"y":230,"w":140,"h":160,"text":"Sessions","color":"#e1bee7","fontSize":18},
{"id":"a1","kind":"connector","from":"start","to":"enter","color":"#546e7a","route":"angled"},
{"id":"a2","kind":"connector","from":"enter","to":"check","color":"#546e7a","route":"angled"},
{"id":"a3","kind":"connector","from":"check","to":"session","color":"#546e7a","route":"angled","label":"yes"},
{"id":"a4","kind":"connector","from":"session","to":"home","color":"#546e7a","route":"angled"},
{"id":"a5","kind":"connector","from":"check","to":"message","color":"#e53935","route":"angled","label":"no"},
{"id":"a6","kind":"connector","from":"message","to":"enter","color":"#546e7a","route":"angled","label":"try again"},
{"id":"a7","kind":"connector","from":"session","to":"users","color":"#546e7a","route":"angled","label":"saves"}
]}
```

## Check before you hand it over

- Every `id` is there once, and every `from` and `to` exists.
- No two stickies, texts or shapes overlap, except where a drawing needs it.
- A frame's items lie fully inside it, and nothing on its title.
- Every text fits by the numbers above.
- Every arrow in a flow has a `route`, and every arrow from a decision a label.
- The colors are those the person asked for, and text on them is easy to read.
