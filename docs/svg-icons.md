# SVG icons (design)

Status: built 2026-12-12. Size: a small change.

## Why

Icons from The Noun Project mark categories and serve as eye catchers on boards. They come as SVGs, black or in a color chosen before the download. Tafel rejects SVGs today, and an icon imported as PNG cannot be recolored.

## Goals

- Drop, paste (as a file) or choose an SVG like any other image.
- A single-color icon stays sharp at any size and can be recolored in Tafel, whatever color it arrived in.
- Any other SVG the browser can draw arrives as an ordinary picture.

## Must not happen

- SVG markup from a file, peer or clipboard is stored on a board or put into the page. AGENTS.md's rule against stored SVG images stays.
- The relay's CSP or Trusted Types rules are loosened.

## Approaches

| Approach | Trade-off |
|---|---|
| **1. Icon item holding checked path data and one color (chosen)** | Sharp, recolorable, and stored much like pen strokes. Pages on an older version do not show it. |
| 2. PNG with a tint | Smallest change and visible on older pages, but blurs when enlarged and needs matching tints in every export. |
| 3. Custom shape with text inside and connectors on its outline | Most work, little gain for eye catchers. Can be added on top of 1 later. |

Chosen because recoloring is the point of the feature and eye catchers get enlarged.

## What people see

- The icon appears where it was dropped or pasted, at most 480 px on its longest side, in its downloaded color or black. Small icons are enlarged to 96 px.
- Selecting it shows the same colors as for text, pen strokes and connectors.
- Corner handles keep its proportions, as for images. The whole box is clickable, including gaps in the drawing.
- Connectors attach to its box and route around it. It can be voted on, where it is listed as "Icon".
- The empty margin around the drawing is trimmed, so the box and connectors sit close to what is visible.
- Icons appear in SVG, PNG, PDF and `.tafel.json` exports, and can be copied between boards.

## How it works

**New item kind `icon`:** a box plus flat fields, as `BoardDoc` requires:

- `path` and `evenOddPath`: path data by fill rule, one SVG path per line; at least one of them is not empty. Paths stay separate because merging overlapping ones could punch holes. Their order is irrelevant with a single color.
- `vx`, `vy`, `vw`, `vh`: the trimmed area of the drawing.
- `color`: `#rrggbb`.

**Reading a file:** Trusted Types block `DOMParser`, so a small strict reader goes through the text itself. It accepts an SVG as an icon only if:

- it contains nothing but `svg`, `g` and `path` elements, plus comments and an XML declaration;
- it uses no transforms, styles, strokes, opacity or other attributes that change the drawing;
- all visible paths share one color: hex, `black`, `currentColor` or none given (black);
- the path data holds only path commands and numbers, within a size limit.

Anything else takes the picture route. The reader never guesses.

**Picture route:** the browser draws the file through an `<img>`, where scripts do not run and external files are not loaded. The result is redrawn as PNG, 1024 px on the longest side, and goes through `reencodeImage` like an upload. Files without a width and height get them from their `viewBox` first, since not every browser can draw them otherwise. Files the browser cannot draw or export get the existing "could not be read" notice. The 4 MB limit applies to SVGs too.

**Validation:** `isValidItem` checks every icon from peers, imports and the clipboard: allowed path characters, length, numbers in range, color. `itemSize` counts the path data towards the board limit. The renderer creates `path` elements from the checked fields.

## Older pages

A page opened before the update ignores icons until it reloads. It does not delete them, but if someone there changes the stacking order, icons can end up in front. Open pages already offer a reload after an update, so no further migration is planned.

## Not included

- Several colors per icon, text inside icons, connectors following the outline.
- Pasting SVG source code as text: it stays a sticky.
- A built-in icon library or a Noun Project search.
- Turning icons already imported as PNG, or Conceptboard icons, into recolorable ones.

SVGs with an embedded credit line ("Created by …") contain text, so they arrive as pictures. None of the 12 sample files has one.

## Done when

- Tests cover the reader (accepted files, each reason for the picture route, malformed and hostile input), validation, size counting, recoloring and keeping proportions.
- The 12 sample Noun Project files import as icons and can be recolored, also when served by the relay with its CSP.
- A multi-color SVG and one without width and height import as pictures in Chrome, Safari and Firefox.
- An SVG with a script and an external image runs and loads nothing.
- README and AGENTS.md describe the new item and the refined security rule.

## Left to the builder

File layout, names, and the exact limits for path length and number of paths. The sample files are 1 to 24 KB. They are not ours to publish, so tests use icons drawn for the purpose.
