# Which file does what

One row per module. Keep it current when a module is added, split or removed.

The folders of `src/` say where to look; they are not layers, and may import from each other. A test is beside its module.

## `src/`: startup and what every folder uses

| File | Responsibility |
| --- | --- |
| `src/main.ts` | Startup: loads the workspace and wires renderer, controller and UI together |
| `src/appPath.ts` | `directoryUrl`: opened at `/app` instead of `/app/`, the app reloads with the slash so relative requests reach the relay behind a prefix-stripping proxy |
| `src/base64.ts` | Base64 for sync messages and the clipboard, chunked so big boards stay cheap |
| `src/frameBatch.ts` | `latestPerFrame`: coalesces calls to at most one per animation frame (remote changes, pointer moves) |
| `src/listeners.ts` | `Listeners`: the listeners of one event, used for every `on…`/`subscribe` method |
| `src/memo.ts` | `whenChanged`: runs a function only when an argument changed by identity (skips redraws on pan and zoom) |
| `src/storage.ts` | `read`/`write`/`removeAll` for small settings in `localStorage` or `sessionStorage`; never throw when the browser blocks storage |
| `src/dom.ts` | `$` (element lookup that throws when missing), `setText`, `setHidden`: shared by the DOM chrome |
| `src/i18n.ts` | Languages, pure: `language` of this page load (stored choice, else the browser's, else English), `t`, `tn` (plurals by `Intl.PluralRules`), `locale` for dates |
| `src/localize.ts` | `localizePage` translates the static `index.html` at startup, before anything else reads it |
| `src/locales/` | One dictionary per language (`de.ts`), English text → translation |
| `src/messages.ts` | Finds the texts of `t`/`tn` calls for `locales.test.ts` |
| `src/style.css`, `src/styles/` | The styles, one file per part of the page; `style.css` lists them in the order that decides which rule wins, with `smallWindows.css` (narrow, low and touch windows) last |

## `src/board/`: the board, its items and storing it

| File | Responsibility |
| --- | --- |
| `src/board/model.ts` | Item types, factories, colors, pure geometry. How the optional looks of an item are read: outline (`lineWidth`, `lineColor`, `lineStyle`; absent means the default look, width 0 no line), see-through fill (`fillOpacityOf`; shapes and frames) and font (`fontOf`: `font: "mono"` or else `typeface`: `serif`, `hand`, or `name:` and the name of a relay's font) |
| `src/board/colorNames.ts` | `colorName`: every offered color in words, for screen readers and tooltips; a new color needs a name there |
| `src/board/ops.ts` | Pure `Item[]` transforms: move, remove, clone, z-order, frame contents |
| `src/board/boardDoc.ts` | `BoardDoc`: the Yjs document (`items`, `order`, `assets`, `meta`) exposed as an immutable `Item[]`; local undo |
| `src/board/store.ts` | `Store`: open board, per-user view, selection, peers, undo; change notifications |
| `src/board/workspace.ts` | `Workspace`: all boards in this browser (it keeps info only and reads content when a board opens; at startup `listBoards` goes through the records one at a time and keeps the content of the open board alone), sessions (doc, awareness, tab sync, relay sync), IndexedDB saves, share/join |
| `src/board/tabSync.ts` | Keeps one board in step across tabs via `BroadcastChannel` (`TabSync`), and tells the other tabs which board the person deleted (`DeletionNotices`) |
| `src/board/lastChanges.ts` | Keeps a board's unsaved changes in `localStorage` while the page is left, until a save has stored them |
| `src/board/db.ts` | IndexedDB; every operation settles when its transaction is committed (`transact`), `listBoards` gives every board's info and one board's content without holding all of them in memory, `saveMerged` reads and writes a record in one transaction, `deleteBoard` can store a replacement in the same one; a callback that throws aborts its transaction; a failed open is tried again by the next call |
| `src/board/sanitize.ts` | Validation at trust boundaries and per-board limits |
| `src/board/images.ts` | `importImage`: re-encodes every uploaded image (PNG or JPEG, no metadata, max 2048 px) and turns SVGs into icons (trimmed to their drawing) or pictures |
| `src/board/svgIcon.ts` | Pure reading of SVG files as text: `readIcon` (path data and the one color of a simple icon, or nothing), `sizedSvg` (gives the rest a size to be drawn at) |
| `src/board/arrange.ts` | Pure logic: arranging, aligning and distributing items |
| `src/board/boxGrid.ts` | Pure logic: finding boxes near an area |
| `src/board/groups.ts` | Pure logic: lock and group |
| `src/board/arrows.ts` | Pure logic: arrowheads and where they end |
| `src/board/frameIndex.ts` | Pure logic: the frames outline |
| `src/board/textFit.ts` | Pure logic: label font fitting |
| `src/board/rotation.ts` | Pure geometry and rules of turned items: `outerBox` (the upright box around a turned item), `rotatePoint`, `withAngle`, `snapTurn` and `turnedAngle` (what dragging the round handle means), `parseAngle` and `nextAngle` (the Rotate panel) |
| `src/board/clipboard.ts` | `clipboardContent`/`itemsFromHtml`/`itemsFromJson`: copied items in `text/html` plus `text/plain`; other apps get one item's text, or for several what `boardText.ts` writes |
| `src/board/boardText.ts` | `selectionText`: the words of several copied items by frame and cluster, with vote totals, as HTML and as Markdown |
| `src/board/splitNote.ts` | Turns a note or text with several lines into one sticky note per line, clear of what is there |
| `src/board/runs.ts` | Pure rules for formatted text: `contentOf`/`withContent` (an item's text with its runs), `normalizeRuns`, `formatAll`, `allHave` |
| `src/board/io.ts` | JSON import/export (`boardsIn` reads files with one board or, from `boardsFile`, all of them; of items with the same id the first is kept and the others count as not imported; `readBoard` also loads templates; `readConceptboard` imports Conceptboard downloads), SVG/PNG/PDF export |
| `src/board/pdf.ts` | Dependency-free PDF writer |
| `src/board/shapes.ts` | Pure geometry of the nine shapes (`shapeGeometry`: outline path, label area, connector outline), their picker rows and tooltips |
| `src/board/conceptboard.ts` | Pure conversion of a Conceptboard board download into Tafel items (images decoded later in `io.ts`) |
| `src/board/lastOpened.ts` | When this browser last opened each board, kept in `localStorage` so opening a big board does not store it again; `byLastOpened` orders the board list |
| `src/board/duplicate.ts` | "Duplicate board…": `duplicateItems` (pure) decides what a copy keeps (all sticky notes, the locked ones or none; arrows that lose an end go too; ids stay, since session settings name frames). `Workspace.duplicate` builds the copy from items and settings, never from the encoded document as `reshare` does, so votes and private writing stay behind |
| `src/board/templates.ts` | Bundles `templates/` and loads a template like an import (`readBoard`); `templatesFor(language)` takes each template from `templates/<language>/` where it exists there, else in English |
| `src/board/drafts.ts` | Which board a draft link opens (`chooseOpening`) |

## `src/connectors/`: how connectors run

| File | Responsibility |
| --- | --- |
| `src/connectors/route.ts` | Pure logic: connector routing, and the path a route is drawn as (`pathData`) |
| `src/connectors/nudge.ts` | Pure logic: separating connectors that share a path |
| `src/connectors/jumps.ts` | Pure logic: where connectors jump over others they cross; the size of a jump is in `route.ts`, which draws it |
| `src/connectors/route.rules.test.ts` | The rules `route.ts` promises (orthogonal, ends on the items, clear of obstacles unless `blocked`, end runs, route area, translation, lanes, self-loops, outlines), each checked on 1,500 generated layouts; a failure is shrunk and printed as an importable `.tafel.json` board |

## `src/canvas/`: drawing the board and working on it

| File | Responsibility |
| --- | --- |
| `src/canvas/snap.ts` | Pure logic: snapping and resizing |
| `src/canvas/touch.ts` | Pure logic: touch gestures |
| `src/canvas/fit.ts` | Pure logic: fitting the view |
| `src/canvas/keys.ts`, `src/canvas/press.ts` | Pure input decisions: `keyCommand` (which board command a key press means), `isTypingTarget`, `pressGesture` (which gesture a press starts) and `pressItem` (how pressing an item changes the selection) |
| `src/canvas/clipboardCommands.ts` | `ClipboardCommands`: copy, cut and paste by keyboard and by button (async Clipboard API) |
| `src/canvas/imageImport.ts` | Pure decisions for adding images: which files to accept, the notices for the rest, where the images go |
| `src/canvas/itemOptions.ts` | `applyOption`/`optionsState`, everything the context bar changes about the selection: color (for fills or for lines and letters), text size, route and arrowheads (`ends`) of connectors, kind of shape (any of `SHAPE_KINDS`), outline, see-through fill and font |
| `src/canvas/labelDom.ts` | Labels as DOM: `drawLabel`, `readLabel`/`readRuns` (what a browser made of a label while it was edited), `insertPasted`, the browser's formatting commands |
| `src/canvas/pastedHtml.ts` | `pastedRuns`: which letters of a pasted text its HTML makes bold, italic or struck through, read as text |
| `src/canvas/textEditor.ts` | `TextEditor`: in-place label editing and formatting; `applyEdit` (pure) decides what the edit changes |
| `src/canvas/itemStyles.ts` | CSS for item labels, shared by the canvas and SVG/PNG/PDF export |
| `src/canvas/render.ts` | `Renderer`: SVG layers (frames → connectors → items → connector labels → vote results → route shapers → overlay → cursors → vote controls → the button that copies a frame's stickies to the next step; exports hold frames, connectors, items, labels and a badge group rebuilt at zoom 1), identity-based diffing, SVG export |
| `src/canvas/boardMarks.ts` | What `Renderer` draws over items at the same size at every zoom: cursors, vote totals (`voteBadges` decides which) and vote controls, the button that copies stickies to the next step, lock badges, spacing markers |
| `src/canvas/itemDrawing.ts` | How shapes, icons, pen strokes and the lines around shapes and frames become SVG |
| `src/canvas/svg.ts` | `svgElement` (creates an SVG element with attributes and children) and `pathFromPoints` (a smooth path through points) |
| `src/canvas/controller.ts` | `Controller`: carries out what `keys.ts` and `press.ts` decide; keeps track of the pointers on the canvas (fingers, taps, the pointer driving a gesture) and starts the `Gesture` a press means, keyboard, selection commands. Delegates to `TextEditor`, `ClipboardCommands` and `Viewport`. Keep new decisions out of it, as pure functions with tests |
| `src/canvas/viewport.ts` | `Viewport` (`controller.viewport`): which part of the board the canvas shows: zoom, fit, `goToFrame`/`frameInView`, `toWorld`, the wheel and Safari's trackpad pinch |
| `src/canvas/gesture.ts` | `Gesture`: what one pointer does from press to release (`move` once per frame, `sample` for every raw move, `finish` on release, `stop` whenever it ends); `GestureHost`, what gestures reach of the controller; `Drag`, the base of those that change items only past the drag threshold |
| `src/canvas/viewGestures.ts` | The gestures `Pan`, `TouchPan` (which becomes a `Marquee` on a long press) and `Pinch`. Each gesture has its own state; a new one is a class in one of these four modules and a case where `Controller.onPointerDown` starts it |
| `src/canvas/itemGestures.ts` | The gestures `Move`, `Resize`, `Turn` and `LabelDrag` |
| `src/canvas/marquee.ts` | The gesture `Marquee` |
| `src/canvas/drawGestures.ts` | The gestures `Create`, `Ink` and `Connect` |
| `src/canvas/boardStops.ts` | Selecting by keyboard, pure: `boardStops` (what Tab goes through and in which order, without what is concealed), `nextStop`, `firstStop`, `describeStop` (what a screen reader hears) |
| `src/canvas/boardKeys.ts` | `setupBoardKeys` makes the canvas focusable and connects it to `#spoken` and the bar of the selection |

## `src/session/`: moderation, timer, private writing, voting

| File | Responsibility |
| --- | --- |
| `src/session/facilitation.ts` | `Facilitation`: running a session on one open board (own moderation and timer, gather, private writing, voting, session settings), reached as `workspace.facilitation`; it knows nothing of storage, sync or other boards and tells `Workspace` through four callbacks |
| `src/session/voterIds.ts` | `VoterIds`: this browser's ballot ids, one per voting round, the same on every board that holds the round |
| `src/session/nextStep.ts` | Pure logic of "Copy stickies to next step": which stickies go, which frame comes next, and where the copies land (the same places, else rows, below the instructions if more fit there), and when and in which form the button on a frame shows |
| `src/session/voting.ts`, `votingDoc.ts` | Pure voting rules (ballots, totals, ranking, scope) and the Yjs storage for the open round, ballots and results (outside the undo manager) |
| `src/session/moderation.ts` | Pure moderation and timer state from presence (moderators, timer end or remaining time, takeover, clock skew) |
| `src/session/session.ts`, `sessionDoc.ts` | What moderators set for participants (start frame, hidden frames, layout lock, tools): pure reading (`isGuided`, `startFrame`, `arrivalFrame`) and the Yjs storage in the maps `session` and `hidden` (outside the undo manager, parsed on every read) |
| `src/session/reveal.ts`, `toolset.ts`, `gather.ts`, `writing.ts` | Pure rules: which items a hidden frame conceals, which tools a guided person is offered, which "bring everyone here" call from presence to follow once, when a private writing phase holds a browser's changes |
| `src/session/sessionStrip.ts` | Tells the styles the size of the strip with timer, private writing and votes, so everything below it makes room |
| `src/session/activities.ts` | `obstacles` (pure): why a timer, private writing or a vote cannot start while others run |
| `src/session/moderationUi.ts` | `setupModeration`: the Moderate button and the list of moderators; sets up the parts of a session below, voting and next step, and updates them in order |
| `src/session/guideMenu.ts` | `setupGuideMenu`: the Guide menu: what can start and why not, gathering everyone, layout lock, tools, "Spread out notes" |
| `src/session/timerUi.ts` | `setupTimer`: the timer in the strip, its buttons and the dialog that starts one; its tick also tells the Guide menu and the writing dialog that the time is up |
| `src/session/timerSound.ts` | `setupTimerSound`: the beep and its switch, and waiting for the click browsers require before sound |
| `src/session/followModerator.ts` | `setupFollowing`: moves a participant's view to a gather or to the frame of private writing, once each |
| `src/session/writingUi.ts` | `setupWriting`: private writing in the strip, the button that ends it and the message then |
| `src/session/writingDialog.ts` | The dialog that starts private writing, which takes over a running timer |
| `src/session/votingUi.ts`, `ranking.ts` | DOM chrome for voting: the round dialog, its part of the strip, vote controls and totals on the board; the box with the ranked results, opened from the strip, a total or the Boards menu |
| `src/session/nextStepUi.ts` | DOM chrome for "Copy stickies to next step": the menu item, when the button on the frame in view shows (`Renderer.setStepButton` draws it), and the dialog both open; set up by `moderationUi.ts` |

## `src/sharing/`: shared boards and the connection to the relay

| File | Responsibility |
| --- | --- |
| `src/sharing/crypto.ts`, `src/sharing/sync.ts` | Key derivation and AES-GCM; `SyncClient` (protocol, reconnect, compaction) |
| `src/sharing/syncStatus.ts` | Pure rules for telling people about a shared board that is not live: `statusNotice` (what to say, after how long), `sharedAgainOnly` (the link is dead), `awaySince` |
| `src/sharing/relayFonts.ts`, `server/fonts.ts` | The fonts of whoever runs the relay: found in `FONTS_DIR`, listed in `/config`, loaded by the page, put inside PNG and PDF exports. The same for `public/handwriting`, the font a relay uses for Handwriting (Kalam, regular and bold, reduced to Latin letters; its license must stay next to it) |
| `src/sharing/collabUi.ts` | `setupCollaboration`: sets up the parts of sharing below and connects them, reads `/config`, draws the Share button and the connection status |
| `src/sharing/shareDialog.ts` | `setupShareDialog`: shares the open board with a suggested or chosen password, shares it again under a new link, shows link and password to copy |
| `src/sharing/boardLinks.ts` | `setupBoardLinks`: `#board=` and `#draft=` links, and which board the address of the page names; sets up the join dialog |
| `src/sharing/joinDialog.ts` | `setupJoinDialog`: the dialog that asks for the password of a board, joins it and goes to the frame people arrive at; closing it calls the join off |
| `src/sharing/passwordForm.ts` | What the share and join dialogs have in common: "Show password", the HTTPS check, the errors both can show |
| `src/sharing/serverNotices.ts` | `setupServerNotices`: the bar with connection trouble, the operator's notice, the deletion warning and the draft notice. `showServerDetails`: what `/config` adds to Help and the dialogs |
| `src/sharing/presence.ts` | DOM chrome for the people on a shared board: their chips in the top bar, and sending this person's cursor |
| `src/sharing/movedBar.ts` | DOM chrome: the notice that the relay moved |
| `src/sharing/expiry.ts` | When the relay will delete a shared board nobody changes (`expiryWarning`, pure), and the warning about it (`expiryMessage`) |
| `src/sharing/passphrase.ts` | Suggested passwords: `generatePhrase` draws words uniformly from the list of the language (`src/wordlists/`) |

## `src/ui/`: menus, dialogs, panels

| File | Responsibility |
| --- | --- |
| `src/ui/userGuide.ts` | `userGuideUrl`: where the published user guide is, per language |
| `src/ui/shapePicker.ts` | The shape picker (3 × 3 grid) for the toolbar's shape button, which arms the last shape used, and for changing selected shapes in the context bar |
| `src/ui/toast.ts` | `createToast`: messages that arrive together share one toast |
| `src/ui/ui.ts` | DOM chrome: bars, menus, dialogs. `setupUi` only composes one `setup…` function per part of the chrome; decisions such as `lockGroupState` (`groups.ts`) stay pure |
| `src/ui/framesPanel.ts` | DOM chrome: the Frames panel: when its list is drawn again, opening and closing it |
| `src/ui/frameActions.ts` | What clicks in the Frames panel do: going to a frame, where people arrive, hiding, "Show all" and "Bring everyone here", and when these two buttons show |
| `src/ui/frameRows.ts` | The rows of the Frames panel, which keep the focus when drawn again, and the mark on the frame in view |
| `src/ui/updateBar.ts` | DOM chrome: the prompt to update |
| `src/ui/dialogs.ts` | `setupDialogs`: Enter in a dialog's field presses the primary button, where browsers would press Cancel |
| `src/ui/escape.ts` | `closesOnEscape`: Escape closes what a person opened last (panels of the selection bar, More, extra colors, a small window's side panel), one thing per press, before the board gets it |
| `src/ui/menu.ts` | `setupMenu`: a button that opens a menu list, shared by the Boards, Help, Guide and phone moderation menus |
| `src/ui/frameOrder.ts` | Putting frames in order in the Frames panel: the handle, the drag with its line, Alt and the arrow keys. It knows only the entries and calls `move`; `moveFrame` (`frameIndex.ts`) decides what that changes. The panel does not draw its list while a drag is on |
| `src/ui/ask.ts` | `ask` and `tell`: a question before something is lost, and a message that must be seen, in one dialog, one after the other |
| `src/ui/duplicateDialog.ts` | Its dialog, which asks only when there are sticky notes |
| `src/ui/boardsMenu.ts` | `setupBoardsMenu`: the board list in the Boards menu, with an icon before shared boards, and the board's name in the middle of the top bar, which "Rename board…" turns into a field; names the browser tab after the board; reads boards through `BoardsSource` |
| `src/ui/sidePanel.ts` | `SidePanel`: whether a small window shows the Frames panel, and the button on the right edge that opens it; larger windows leave that to the panel itself |
| `src/ui/updates.ts`, `src/version.ts` | Build id and the check for a newer live build |

## Outside `src/`

| File | Responsibility |
| --- | --- |
| `shared/protocol.ts` | What client and relay must agree on: `BOARD_ID`, board, message and presence size limits, `/sync` message types, `parseVersion` |
| `templates/` | Workshop templates (`.tafel.json`), offered by **New board…** in the Boards menu; `00-welcome` is the first board of a new browser. The files directly in it are the English ones and say which templates there are; `templates/de/` holds translations under the same file names |
| `vite.config.ts` | Single-file build; content-hash build id (`dist/version.json`); third-party license list injected into `index.html` (shares `licenses.ts`; build fails without license file or copyright line) |
| `vite.server.config.ts` | Relay bundle into `dist/server.js`, plus `package.json` and `THIRD-PARTY-LICENSES.txt` |
| `licenses.ts` | License notices for both builds |
| `server/mcp.ts`, `mcpProtocol.ts` | What AI assistants reach at `/mcp`: the six tools with their texts, and the Model Context Protocol, written by hand since a library would be most of the bundle |
| `server/boardChecks.ts`, `draftStore.ts`, `examples.ts` | Checks an assistant's board (errors refuse it, warnings come back with the link); drafts on disk with their limits; guide and example boards, read from `dist/mcp/` or the repository |
| `mcp/` | `guide.md`, which teaches assistants Tafel's JSON, and `examples.json`, the boards offered as examples |
| `shared/boardItems.ts` | The board format and `isValidItem`, the same for page and relay |
| `shared/drafts.ts` | Encryption and link of a draft |
| `test/diagrams/` | 29 real-world diagram boards and their generator, for looking at connector and renderer changes by hand in the dev build |
| `docs/` | Design notes that say why: the facilitation vision and what it defers, and the relay's storage limits |
| `server/server.ts` | The relay's entry: reads the settings, opens the parts below with them and starts the HTTP and WebSocket servers, the heartbeat and the hourly cleanup. It serves the page from its own folder when bundled, from `../dist` when run from source |
| `server/settings.ts` | `readSettings(env)`: every environment variable, read and checked in one place (`wholeNumber` for all numbers; an empty number refuses to start). Nothing else in `server/` reads `process.env`; the parts get `Settings` handed in |
| `server/rooms.ts` | `openRooms`: boards on disk and in memory: `Room`, `Slot`, the log and its writes, creating, the trash, removing inactive boards, the free-disk check |
| `server/entries.ts` | `StoredEntry`: a log entry as the bytes that go into the log file and every welcome; `logLines` and `welcomeParts` put them together without copying large ones |
| `server/limits.ts` | `openLimits`: what is counted per address: wrong passwords and tokens, new boards per hour, and what the boards an address has open hold (`holdings`); `addressOf` behind proxies |
| `server/connections.ts` | `connectionHandler`: one `/sync` connection: hello and login, then storing and forwarding opaque encrypted updates, presence, compaction, `delete` |
| `server/requests.ts`, `messages.ts` | `requestHandler`: the page with its CSP, static files, `/config`, drafts, `/mcp`, `admin/boards`. `send` and `parseMessage` for sync messages |
