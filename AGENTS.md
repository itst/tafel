# Tafel

Local-first whiteboard (Mural-like) in the browser, with optional end-to-end encrypted collaboration through a small Node relay.

## Commands

- `npm run dev` – Vite dev server (local boards only; sharing needs the relay)
- `npm run build` – typecheck client and server, then `npm run bundle`
- `npm run bundle` – page and relay into `dist/`, the complete deployment: single self-contained `index.html`, icons, `manifest.webmanifest`, `version.json`, `server.js` (relay with `ws` bundled, no source map), `package.json` (`{"type":"module"}`), `THIRD-PARTY-LICENSES.txt`
- `npm start` – `node dist/server.js` (needs a prior `npm run bundle`); serves the page and the `/sync` WebSocket. From source (`server/server.ts`, run directly by Node ≥ 22.18 via type stripping) it serves `../dist`
- `npm test` – Vitest: unit tests (`src/*.test.ts`) and integration tests (`test/*.test.ts`) that start the real relay on a free port with a temporary `DATA_DIR` (`test/relay.ts`). Tests that need a DOM start with `/** @vitest-environment happy-dom */`; it has no layout, so check sizes and focus quirks in a browser
- `npm run typecheck` – client, server, integration tests and build config
- `npm run check` – typecheck and tests; on success remembers the working tree's git tree hash (`.git/tafel-checked-tree`), so a deploy can skip checks for files that already passed, also after committing or merging them
- `scripts/package-release.sh <version> <out-dir>` – after a build, makes the release downloads: `tafel.html`, `tafel-server-<version>.tar.gz` (`dist/` plus `LICENSE` in a `tafel/` folder) and `SHA256SUMS`; run by `.github/workflows/release.yml` on a `v*` tag matching `package.json`

## Architecture

| File | Responsibility |
| --- | --- |
| `shared/protocol.ts` | What client and relay must agree on: `BOARD_ID`, board and message size limits, `/sync` message types, `parseVersion` |
| `src/main.ts` | Startup: loads the workspace and wires renderer, controller and UI together |
| `src/appPath.ts` | `directoryUrl`: opened at `/app` instead of `/app/`, the app reloads with the slash so relative requests reach the relay behind a prefix-stripping proxy |
| `src/model.ts` | Item types, factories, colors, pure geometry |
| `src/ops.ts` | Pure `Item[]` transforms: move, remove, clone, z-order, frame contents |
| `src/boardDoc.ts` | `BoardDoc`: the Yjs document (`items`, `order`, `assets`, `meta`) exposed as an immutable `Item[]`; local undo |
| `src/store.ts` | `Store`: open board, per-user view, selection, peers, undo; change notifications |
| `src/workspace.ts` | `Workspace`: all boards in this browser (info only; content is read when a board opens), sessions (doc, awareness, tab sync, relay sync), IndexedDB saves, share/join |
| `src/tabSync.ts` | Keeps one board in step across tabs via `BroadcastChannel` |
| `src/db.ts` | IndexedDB; `saveMerged` reads and writes a record in one transaction |
| `src/crypto.ts`, `src/sync.ts` | Key derivation and AES-GCM; `SyncClient` (protocol, reconnect, compaction) |
| `src/base64.ts` | Base64 for sync messages and the clipboard, chunked so big boards stay cheap |
| `src/frameBatch.ts` | `latestPerFrame`: coalesces calls to at most one per animation frame (remote changes, pointer moves) |
| `src/listeners.ts` | `Listeners`: the listeners of one event, used for every `on…`/`subscribe` method |
| `src/memo.ts` | `whenChanged`: runs a function only when an argument changed by identity (skips redraws on pan and zoom) |
| `src/sanitize.ts` | Validation at trust boundaries and per-board limits |
| `src/images.ts` | `importImage`: re-encodes every uploaded image (PNG or JPEG, no metadata, max 2048 px) and turns SVGs into icons (trimmed to their drawing) or pictures |
| `src/svgIcon.ts` | Pure reading of SVG files as text: `readIcon` (path data and the one color of a simple icon, or nothing), `sizedSvg` (gives the rest a size to be drawn at) |
| `src/arrange.ts`, `boxGrid.ts`, `groups.ts`, `snap.ts`, `route.ts`, `nudge.ts`, `jumps.ts`, `touch.ts`, `fit.ts`, `frameIndex.ts`, `textFit.ts` | Pure logic for arranging, finding boxes near an area, lock/group, snapping and resizing, connector routing, separating connectors that share a path, line jumps, touch gestures, fitting the view, the frames outline, label font fitting |
| `src/keys.ts`, `src/press.ts` | Pure input decisions: `keyCommand` (which board command a key press means), `isTypingTarget`, `pressGesture` (which gesture a press starts) and `pressItem` (how pressing an item changes the selection) |
| `src/clipboard.ts` | `clipboardContent`/`itemsFromHtml`/`itemsFromJson`: copied items in `text/html` (one paragraph per item for other apps) plus `text/plain` |
| `src/clipboardCommands.ts` | `ClipboardCommands`: copy, cut and paste by keyboard and by button (async Clipboard API) |
| `src/imageImport.ts` | Pure decisions for adding images: which files to accept, the notices for the rest, where the images go |
| `src/itemOptions.ts` | `applyOption`/`optionsState`: arrowheads (`ends`), shape outline (any of `SHAPE_KINDS`), see-through fill (`fillOpacity`, shapes and frames; `fillOpacityOf` reads it) and fixed-width font (`font: "mono"`) for the context bar |
| `src/textEditor.ts` | `TextEditor`: in-place label editing; `applyEdit` (pure) decides what the edit changes |
| `src/itemStyles.ts` | CSS for item labels, shared by the canvas and SVG/PNG/PDF export |
| `src/render.ts` | `Renderer`: SVG layers (frames → connectors → items → connector labels → vote results → overlay → cursors → vote controls; exports hold frames, connectors, items, labels and a badge group rebuilt at zoom 1), identity-based diffing, SVG export |
| `src/controller.ts` | `Controller`: carries out what `keys.ts` and `press.ts` decide; pointer gestures, wheel and keyboard, selection commands. Delegates to `TextEditor` and `ClipboardCommands`. Keep new decisions out of it, as pure functions with tests |
| `src/io.ts`, `src/pdf.ts` | JSON import/export (`readBoard` also loads templates; `readConceptboard` imports Conceptboard downloads), SVG/PNG/PDF export; dependency-free PDF writer |
| `src/shapes.ts` | Pure geometry of the nine shapes (`shapeGeometry`: outline path, label area, connector outline), their picker rows and tooltips |
| `src/shapePicker.ts` | The shape picker (3 × 3 grid) for the toolbar's shape button, which arms the last shape used, and for changing selected shapes in the context bar |
| `src/conceptboard.ts` | Pure conversion of a Conceptboard board download into Tafel items (images decoded later in `io.ts`) |
| `src/storage.ts` | `read`/`write`/`removeAll` for small settings in `localStorage` or `sessionStorage`; never throw when the browser blocks storage |
| `src/toast.ts` | `createToast`: messages that arrive together share one toast |
| `src/dom.ts` | `$` (element lookup that throws when missing), `setText`, `setHidden`: shared by the DOM chrome |
| `src/ui.ts`, `collabUi.ts`, `framesPanel.ts`, `updateBar.ts` | DOM chrome: bars, menus, dialogs, sharing, peers, frames panel, update prompt. `setupUi` only composes one `setup…` function per part of the chrome; decisions such as `lockGroupState` (`groups.ts`) stay pure |
| `src/voting.ts`, `votingDoc.ts` | Pure voting rules (ballots, totals, ranking, scope) and the Yjs storage for the open round, ballots and results (outside the undo manager) |
| `src/moderation.ts` | Pure moderation and timer state from presence (moderators, timer end or remaining time, takeover, clock skew) |
| `src/session.ts`, `sessionDoc.ts` | What moderators set for participants (start frame, hidden frames, layout lock, tools): pure reading (`isGuided`, `startFrame`) and the Yjs storage in the maps `session` and `hidden` (outside the undo manager, parsed on every read) |
| `src/reveal.ts`, `toolset.ts`, `gather.ts`, `writing.ts` | Pure rules: which items a hidden frame conceals, which tools a guided person is offered, which "bring everyone here" call from presence to follow once, when a private writing phase holds a browser's changes |
| `src/menu.ts` | `setupMenu`: a button that opens a menu list, shared by the Export and Guide menus |
| `src/moderationUi.ts`, `votingUi.ts` | DOM chrome for moderation and timer, and for voting rounds, vote controls and results |
| `src/updates.ts`, `src/version.ts` | Build id and the check for a newer live build |
| `src/templates.ts` | Bundles `templates/` and loads a template like an import (`readBoard`) |
| `templates/` | Workshop templates (`.tafel.json`), offered by **New**; `00-welcome` is the first board of a new browser |
| `vite.config.ts` | Single-file build; content-hash build id (`dist/version.json`); third-party license list injected into `index.html` (shares `licenses.ts`; build fails without license file or copyright line) |
| `vite.server.config.ts` | Relay bundle into `dist/server.js`, plus `package.json` and `THIRD-PARTY-LICENSES.txt` |
| `licenses.ts` | License notices for both builds |
| `src/route.rules.test.ts` | The rules `route.ts` promises (orthogonal, ends on the items, clear of obstacles unless `blocked`, end runs, route area, translation, lanes, self-loops, outlines), each checked on 1,500 generated layouts; a failure is shrunk and printed as an importable `.tafel.json` board |
| `test/diagrams/` | 29 real-world diagram boards and their generator, for looking at connector and renderer changes by hand in the dev build |
| `docs/` | Open design notes |
| `server/server.ts` | Relay: stores and forwards opaque encrypted blobs; verifier check; optional `CREATE_TOKEN`; CSP; serves the page from its own folder when bundled, from `../dist` when run from source |

## Core invariants

- **Items are immutable.** `BoardDoc.apply(next)` writes only items whose object identity changed; the renderer redraws only those (connectors also when an endpoint changed or a box moved within their route area). Array order is z-order.
- **Undo:** `store.commit(items)` is one step. A drag calls `store.dragTo(boxes)` per frame and ends with `store.endDrag()` (one step) or `store.cancelDrag()` (reverted, no step). Only local changes are undoable, never merged ones.
- **Drags never write whole items or lists from when they started:** `dragTo` takes only the new boxes of the dragged items and lays them over the current board, so edits others make meanwhile survive. `Store.items` shows every step at once; the board is written at most every 100 ms.
- **Editing a label survives remote changes:** the renderer redraws the item being edited around its label element and never moves that item in the DOM, since either would end the edit. An edit that typed nothing keeps the item's current text. If the item is deleted meanwhile, editing goes on in a copy with the text typed so far (`TextEditor.follow`), never just ends: the next keys would act as shortcuts.
- **Positions** of moved items live in the `geometry` map (item id → box), so a move resends neither text nor drawing and survives someone else's edit of the item. An entry wins over the box in `items`, which must stay what it was before the first move: undoing that move removes the entry. Pages older than `c6a7e97` do not know the map and show such items where they were before the move, so never roll back further than that commit.
- **Images** are stored once in the `assets` map; image items carry `asset`. Removing the last image of an asset removes the asset in the same transaction (undo brings both back), so deleted pictures leave the board once the page reloads.
- **Icons** (`kind: "icon"`) are single-color SVGs kept as path data, one path per line, in `path` (nonzero fill) and `evenOddPath`, with the area shown in `vx`, `vy`, `vw`, `vh`. Paths stay separate elements: joined into one, overlapping paths could punch holes into each other. Pages older than this item kind leave icons out until they reload.
- **Redraws are skipped by identity:** `Store` and `Controller` replace items, selection, peers and the overlay, never mutate them; the renderer and the selection bar redraw only when one of those objects (or the zoom) changed, so a pan just moves the transform. Set per-view styles on the canvas as plain properties (the grid is `background-size`): a custom property there is inherited by every item, so each zoom step would restyle the whole board.
- **Notifications:** local changes reach `Store` listeners at once; remote, other-tab and presence changes at most once per animation frame. Code that needs the DOM right after a local change (e.g. editing a new note) can rely on that.
- **Saving:** a save merges the stored state into the open board inside one IndexedDB transaction, so tabs never overwrite each other. A view-only change (pan, zoom) saves just the view, without encoding the board. The view is per user and never in the shared document. A failed save keeps the change unsaved (the next change retries) and is reported (`Workspace.onSaveError`); never drop save errors silently.
- **Frames** carry every unlocked box item fully inside them when moved. Frames render below connectors, which render below everything else.
- **Lock and group:** `locked?: true` items can be selected and copied but not changed; commands act on `editableSelection()`. `group?: string` on box items; a click selects the whole group; copies get fresh group ids; groups don't nest.
- **Connector routes** are never stored; every client computes them (`route.ts`), bounded by `MAX_GRID_NODES`. `connectorGeometry` is the one place a connector's shape is decided: self-loops (`from === to`, only from imports or peers) loop over the item's top-right corner; a straight connector too short for its arrowhead (touching items) is routed instead; connectors sharing both items run in `connectorLanes` 16 px apart, labels spread along them, and all follow one shared route (`sharedRoute`, reversed for those running the other way, kept the lanes' `spread` further from obstacles), so their lanes mirror each other and the outermost still clears obstacles. A route never turns back on itself into its target. An arrowhead never outgrows its last segment. Known limits: lanes cannot stay apart on a route whose U-turn is narrower than they need (touching items), and nested self-loops on items under about 43 px come closer than 16 px. Straight connectors end on the outline of every shape except rectangles and cylinders (clouds as ellipses, the other shapes as polygons); `ends` puts arrowheads at the end (default, not stored), both ends or none.
- **Shared paths:** `connectorGeometry` routes each connector on its own; `nudgeLines` (`nudge.ts`) then moves stretches where different connectors run on top of each other into lanes 16 px apart (down to 4 where an item's side or a gap is narrow), ordered by where each turns off. It depends on ids, never on z-order, so every client draws the same. Straight connectors take part only where horizontal or vertical; self-loops, `blocked` routes and connectors between an item and its container never move. The renderer keeps the route in `base` and the line drawn in `points`; jumps and labels use `points`.
- **Line jumps:** where two connectors cross, the upper one gets an arc (`lineJumps`), or the lower one where the upper has no room beside a corner or arrowhead. Never stored; `drawJumps` redoes all of them when any connector's line was redrawn, removed or restacked, and they are only in `.connector-line`, not in the hit area. Lines that touch, overlap or cross at under about 20° get none.
- **Connector labels** sit in the middle of their connector (or of their lane's stretch) unless they would overlap an item or another label there: then `labelSpot` (`route.ts`) moves them along the line to the nearest clear position, or leaves them if there is none. They are drawn above items, apart from their line (`labelEl`), so they stay readable either way. Editing one shows a hint while it is empty, shows it at full size on a zoomed-out board (`enlargeEditedLabel`) and pans to it, since the middle can be far from the double-click. Someone can put a label elsewhere: a new one goes where the connector was double-clicked, and any can be dragged along the line (`previewLabel` until the drop or the end of the edit). Only that is stored, as `labelAt` (fraction of the length from `from`), and such a label stays there even over items; dropped near its automatic position it becomes automatic again. Pages older than `labelAt` ignore but keep it. Automatic positions, like routes, are never stored. They depend on the label's measured size, so the renderer places labels after drawing (`settleLabels`) and caches the size per text. Labels put somewhere by hand never give way; automatic ones are placed in order of their ids, never z-order, each avoiding those before it, or only items if no spot is clear of both. While someone types or drags a label, other labels keep avoiding its previous place (`heldLabel`) and settle when that ends. Ink is not avoided.
- **The frames panel** is derived on the fly, never stored, and does no work while closed.
- **Limits:** at most `MAX_BOARD_ITEMS` items and `MAX_BOARD_BYTES` (estimated; shared image data counts once). The relay accepts messages up to `MAX_MESSAGE_BYTES`, sized so a snapshot of a full board fits; the client never sends a larger snapshot.

## Browser quirks this code works around

Keep these when changing nearby code; each was a real bug.

- **Safari:** favicons must be real files (no data URIs); the async Clipboard API accepts only standard types, so copied items always travel base64-encoded in `text/html` (`clipboard.ts`), for keyboard copy too (custom types also don't cross between browsers); trackpad pinch arrives as `gesture*` events; page pinch-zoom is blocked by cancelling `gesturestart`; no `pointerleave` when switching apps, so cursors are also cleared on window `blur`, `pointerout` without `relatedTarget` and hidden tabs; `visibilitychange` may be skipped, so update checks also run on `focus` and `pageshow`; pages restored from the back/forward cache must restore presence (`pageshow` with `persisted`); hidden tabs may be unloaded without further events, so `Workspace.beforeLeave` commits an open text edit before saving; canvases are capped at 16384 px per side and 16 megapixels; HTML in a `foreignObject` that is positioned, transformed or see-through (`opacity`) is painted without the board's pan and zoom, though `getBoundingClientRect` looks right, so `itemStyles.ts` centres labels with flexbox.
- **Chrome:** canvases drawn from `blob:` SVGs with `foreignObject` are tainted, so raster export loads the SVG as a `data:` URL; Android needs `touch-action: pan-x pan-y` on `html` against page zoom and opens a context menu on long press.
- **Keyboard:** letters match `e.key` (follows QWERTZ/AZERTY); Shift + digit/punctuation and Option/Alt shortcuts match `e.code`, because `e.key` is then a different character. The Space-to-pan key-up may never arrive, so `blur` releases it. Shortcuts are ignored while typing or while a `<dialog>` is open. Enter in a dialog's field presses its `.primary` button (`dialogs.ts`), so every dialog form with fields needs one.
- **Forced dark modes** would change note colors: `<meta name="color-scheme" content="only light">`.
- **Storage:** Safari deletes site data after 7 days without a visit, except for Home Screen web apps; persistent storage is requested only where browsers grant it without a prompt (not Firefox).

## Touch and Pencil

One pointer drives a gesture; other presses are ignored meanwhile (palm rejection). A second finger aborts the current gesture and starts a pinch; `pointercancel` aborts too. A finger on empty canvas pans; a long press turns it into a marquee. Once a pen has touched the canvas, fingers pan in the pen tool. Ink takes every coalesced sample. Double taps act like double-clicks. "Select several" (`Controller.setSelectSeveral`) replaces Shift-click. Touch-only controls (`.touch-only`, `pointer: coarse`) replace hover and keyboard-only actions. Mouse input must stay unchanged by touch work.

## Sharing protocol

- Needs a secure context (`syncAvailable()`), since it uses `crypto.subtle`; on plain HTTP the app works locally and the dialogs explain why sharing is off.
- Board id = room id (UUID); link `<app url>#board=<id>`.
- `deriveKeys(password, id)`: PBKDF2-SHA256, 600k iterations, salt `tafel:<id>` → AES-GCM key + verifier; the server stores only `sha256(verifier)`.
- Messages (`shared/protocol.ts`) are JSON over `/sync`; `data` is base64 of `iv || ciphertext`. The relay keeps an append-only log per board (`<id>.log`) plus `<id>.json`; unreadable lines are skipped and the log rewritten.
- Only **Share** creates a board: its hello has `create: true` until the first successful login. Every other login to a board the server does not have is answered `missing`, so deleted boards stay deleted.
- A new board is on disk before its creator is let in, metadata last and written atomically.
- **Rooms are counted, not guessed idle:** a login takes its board's `Slot` (`enterSlot`) before loading it and gives it back (`leaveSlot`) when refused or disconnected; the last one out frees the room. Never drop a room any other way, or two people can end up in separate copies of one board.
- Clients send local changes merged per 100 ms. On welcome a client applies the server state, then sends what the server lacks (offline edits). It sends nothing when both are equal, deletions included.
- **Inactive boards:** the relay deletes boards unchanged for `MAX_AGE_DAYS`, every `PRUNE_INTERVAL_MS` (1 h), first that long after the start so open boards can reconnect. The last change is the log's modification time, so anything that rewrites a log without an edit (compaction, repair) must keep it (`Room.lastChange`). Boards in use are skipped, and a deletion holds the board's slot so nobody loads half of it. The welcome carries that time as `lastChange`; the client keeps it current (`SyncClient.lastChange`) and `expiryWarning` (`src/expiry.ts`) decides when to warn.
- **Holding (private writing):** while `shouldHold()` answers true, `SyncClient` sends presence but no document updates. Three rules: (1) at login it is asked after the server's state is applied and before the missing part is sent, so a reloaded browser sends nothing; (2) a holding client never compacts, since its snapshot would carry what it keeps back; (3) on release it sends everything kept back as one update, once. It is all or nothing because Yjs applies one client's changes in order: a later change cannot be sent while an earlier one is kept. `Workspace` decides (`isHolding`: a `writing` phase in the `session` map, the person is guided, and less than `MAX_WRITING_MS` since its start) and calls `holdChanged()` whenever that may have changed; `onDocUpdate` asks again itself, so a change is never sent between the phase arriving and that call.
- Compaction: the client with the lowest Yjs client id replaces the log with one encrypted snapshot once the log outweighs the snapshot (or grows very long); see `shouldCompact`.
- Heartbeat: the relay pings every `HEARTBEAT_MS` (30 s). A pong only arrives after everything queued before the ping, so an unanswered ping times out after one heartbeat plus the time those bytes take at `MIN_RECEIVE_BYTES_PER_SECOND` (128 KB/s); slow clients receiving a large board stay connected, stalled ones are dropped.
- Backlog: broadcasts are encoded once and shared by all recipients. A client whose unsent data would exceed its welcome plus `MAX_BACKLOG_BYTES` (2 × `MAX_MESSAGE_BYTES`) receives more slowly than the board changes and is disconnected; it resyncs on reconnect.
- `GET /config` returns `createTokenRequired`, `boardRetentionDays` and the live `build`/`label`; open pages compare `build` with their own and offer a reload.

## Conventions

- No comments in source files; use names, types and docstrings.
- Server code and `shared/` must stay erasable TypeScript (no enums, namespaces or parameter properties); the server imports `shared/` with the `.ts` extension.
- Shortcuts live in `keyCommand` (`keys.ts`); update the keyboard shortcuts dialog (`#shortcuts-dialog` in `index.html`) whenever a shortcut or pointer modifier changes.
- Hover styles go inside `@media (hover: hover)`, next to the rule they modify; phones are `max-width: 640px`, tablets `max-width: 1200px`, touch `pointer: coarse`.
- Templates are authored in Tafel and exported, never generated by code; they share one layout (title at the top left, numbered step frames on a 600 px grid, ending with Decisions, Actions and Parking lot frames, except the welcome board).
- Note fill colors must stay light enough for the dark label text.

## Security model

- Everything from other participants, imported files and the clipboard is untrusted. `BoardDoc.read` drops items failing `isValidItem`; import and paste filter the same way; presence is validated in `Workspace.peersOf`.
- `isValidItem` accepts only plain objects: Yjs decodes a `__proto__` key by setting the prototype, which could smuggle inherited fields past the checks.
- Outgoing: `BoardDoc.apply` throws on invalid items, so corrupt local state never syncs. Uploaded and imported images are always re-encoded (strips metadata, neutralizes most crafted files); pasted Tafel items are validated but not re-encoded.
- Stored images must be PNG or JPEG data URLs whose first and last bytes match the format; only those bytes are decoded. External URLs, SVG and other formats are rejected everywhere. Colors must be `#rrggbb`.
- SVG files are never stored and their markup never enters the page. `readIcon` is a strict reader written by hand, since Trusted Types block `DOMParser`: it accepts only what it fully understands and returns path data (`hasIconPaths`) and a color. Anything else is drawn through an `<img>`, where scripts do not run and nothing external loads, and stored as PNG. When in doubt, let `readIcon` decline.
- Text is set only via `textContent`; never use `innerHTML` or similar sinks (Trusted Types would block them).
- The relay sends a strict CSP (inline scripts by hash, computed per request), Trusted Types, `connect-src` to this host only, `frame-ancestors 'none'` and related headers. Cross-origin WebSockets get 403; before login, a connection may send at most `MAX_BYTES_BEFORE_LOGIN` (1 KB, counted as raw bytes arrive, so no unfinished 100 MB message is buffered) and only a `hello`, else it is closed; `CREATE_TOKEN` is at most 256 characters so a hello carrying it fits; failed logins are rate-limited per IPv4 address or IPv6 /64, 10 in 10 minutes, with the answer `limited`, after which clients keep retrying. `TRUST_PROXY` is the number of reverse proxies: the address is that many entries from the end of `X-Forwarded-For`, since the client can write whatever precedes them.
- Sharing requires a password of at least 12 characters: it is the only secret protecting the board.
- Known limits: anyone with the password can read and change the whole board, including replacing its history via `compact`; the server can withhold updates; local browser copies are unencrypted; without `CREATE_TOKEN`, anyone can create boards on the server.
- Guiding participants: "guided" means on a shared board and not moderating (`isGuided`). The start frame, hidden frames, the layout lock and the tool choice are stored in the board document and applied only by the interface of guided people: `Workspace` passes them to `Store.setSession`, and `Store` answers `concealed`, `covered`, `canUnlock` and `allowsTool`, which are empty or permissive for everyone else. Nothing is enforced. A hidden frame's items are in the document like all others; anyone with the board password can read them with developer tools or by switching on Moderate, and an older page shows them. Never describe hiding as secrecy. "Bring everyone here" is a presence field (`gather`: id, time, box) validated in `Workspace.peersOf`, followed once per id and only from a moderating peer within `GATHER_TTL_MS`.
- Private writing is a courtesy of each participant's own browser, like the rest of guiding: the relay and the other browsers never receive the kept changes, so during the phase they are private in fact, but nothing forces a browser to hold (an old page, a modified client or switching on Moderate sends at once), and nothing forces it to release.
- Moderation, voting and the timer: votes are hidden only in the UI until the reveal. Anyone with the board password can read ballots in the (encrypted) board document with developer tools. Ballots carry a random per-round id and no name, and are deleted from the board state when the round ends, so only totals remain there. The relay may keep them in its (encrypted) update log until the next compaction, and Yjs metadata records which client id wrote them, which presence can map to a display name. Moderation is a mode, not a permission: anyone can switch it on, and the document is not protected against edits from non-moderators. Timer and moderation live in awareness (presence) and are validated like other presence data in `Workspace.peersOf`.
