# Tafel

Local-first whiteboard (Mural-like) in the browser, with optional end-to-end encrypted collaboration through a small Node relay.

This file holds what applies to every change. What applies to one area is in `docs/`: read the page for an area before you change code there. Those pages are rules, not background: each entry was a real bug or protects people's boards.

## Read before you change

| When you touch | Read |
| --- | --- |
| Anything, to find the module | `docs/architecture.md`: which file does what |
| Items, undo, drags, saving, tabs, frames, connectors, labels, limits | `docs/invariants.md` |
| Pointer, touch, Pencil, keyboard, clipboard, text editing, export, anything that differs by browser | `docs/browser-quirks.md` |
| `server/`, `src/sharing/sync.ts`, `src/board/workspace.ts` sharing, `shared/protocol.ts`, drafts, `/mcp`, `/config` | `docs/sharing-protocol.md` (why the storage limits are as they are: `docs/relay-storage-guard.md`) |
| Input from others (imports, paste, presence, images, SVG), the CSP, logins, moderation, voting, private writing | `docs/security.md` |
| Tests, or a change that needs a browser test | `docs/testing.md` |
| Texts, a language, a template | `docs/texts-and-templates.md` |
| What people see or do (the guide, its screenshots, the example boards) | `docs/user-guide.md` |
| A release | `docs/releases.md` |
| Moderation features | `docs/facilitation-vision.md`: the vision and what it defers |

When a change adds, changes or removes a rule or a module, update its page in the same commit.

## How the code is laid out

- `src/`: the page, in the folders `board`, `connectors`, `canvas`, `session`, `sharing` and `ui`; what all of them use is at the top. Pure logic in small modules with tests (`model.ts`, `ops.ts`, `route.ts`, `keys.ts`, `press.ts` and others); `BoardDoc` (the Yjs document as an immutable `Item[]`), `Store` (the open board, view, selection, undo), `Workspace` (all boards, storage, sharing); `Renderer` (SVG), `Controller` with `Viewport` and one class per `Gesture`; DOM chrome in `ui.ts` and the `…Ui.ts` modules.
- `server/`: the relay. `server.ts` is the entry; `settings.ts` reads every environment variable; `rooms.ts`, `limits.ts`, `connections.ts`, `requests.ts` are the parts and get their settings handed in.
- `shared/`: what page and relay must agree on (protocol, board format, drafts).
- `test/` (integration tests against the real relay), `e2e/` (browser tests), `templates/`, `mcp/`, `guide/`.

## Commands

- `npm run dev` – Vite dev server (local boards only; sharing needs the relay)
- `npm run build` – typecheck client and server, then `npm run bundle`
- `npm run bundle` – page and relay into `dist/`, the complete deployment: single self-contained `index.html`, icons, `manifest.webmanifest`, `version.json`, `server.js` (relay with `ws` bundled, no source map), `package.json` (`{"type":"module"}`), `THIRD-PARTY-LICENSES.txt`, `mcp/` (guide and examples for AI assistants)
- `npm start` – `node dist/server.js` (needs a prior `npm run bundle`); serves the page and the `/sync` WebSocket. From source (`server/server.ts`, run directly by Node ≥ 22.18 via type stripping) it serves `../dist`
- `npm run lint` – Oxlint with type-aware rules (`.oxlintrc.json`); errors fail `npm run check` and CI, warnings do not. Do not run it with `--fix` unseen. `unicorn/no-useless-spread` is off because copies such as `[...this.set]` let a loop change what it walks through
- `npm run typecheck` – client, server, integration tests and build config
- `npm run check` – linter, typecheck, tests and the browser tests in Chromium; on success remembers the working tree's git tree hash (`.git/tafel-checked-tree`), so a deploy can skip checks for files that already passed, also after committing or merging them
- `scripts/package-release.sh <version> <out-dir>` – after a build, makes the release downloads: `tafel.html`, `tafel-server-<version>.tar.gz` (`dist/` plus `LICENSE` in a `tafel/` folder) and `SHA256SUMS`; run by `.github/workflows/release.yml` on a `v*` tag matching `package.json`
- `npm test` – Vitest: unit tests (`src/**/*.test.ts`) and integration tests (`test/*.test.ts`) against the real relay. `test/release.test.ts` and `e2e/release.e2e.ts` open what release 1.0.0 stored: if they fail, change the code, never the fixture
- `npm run test:e2e` – bundles, then runs the browser tests (Playwright); not part of `npm test`, but `npm run check` runs them in Chromium. `E2E_BROWSER=webkit` or `firefox` for the other engines; use them when a change touches text editing
- `npm run screenshots` – takes the guide's screenshots again; run it when the interface changes

## Conventions

- No comments in source files; use names, types and docstrings.
- Server code and `shared/` must stay erasable TypeScript (no enums, namespaces or parameter properties); the server imports `shared/` with the `.ts` extension.
- **Texts are written in American English** (color, center, favorite, organization, canceled), in the app, its templates, the guide and the README alike.
- Shortcuts live in `keyCommand` (`keys.ts`); update the keyboard shortcuts dialog (`#shortcuts-dialog` in `index.html`) whenever a shortcut or pointer modifier changes.
- **Escape closes one thing per press:** what has the focus, which is what the person opened last, and only then ends the selection. What a person opens takes the focus (`closesOnEscape` in `escape.ts`); what appears by itself (timer, votes, messages, selection bar, colors under the mouse) never does.
- **Tafel asks and tells in its own dialogs** (`ask`, `tell` in `ask.ts`), never with `confirm`, `alert` or `prompt`. The board goes on while a question waits, so check again afterwards what the answer relies on. A dialog gives the focus back to what opened it, one from a menu to the button of the menu (`menu.ts`; `e2e/dialogs.e2e.ts` checks it).
- Hover styles go inside `@media (hover: hover)`, next to the rule they modify; phones are `max-width: 640px`, tablets `max-width: 1200px`, touch `pointer: coarse`.
- **Phones are for taking part:** joining, reading, writing and moving notes, and voting must work well at 360 px and on a phone held sideways. Preparing and moderating a board need a tablet or computer: a feature for those must not break small windows, but needs no layout of its own there. Keep what exists for 640 px and below, since an iPad shows it in a narrow window.
- **In small windows** (640 px wide or less, or 500 px high or less) the bar of a selection is one row: Color (which opens the colors), Edit, Delete and More, or Unlock and More for something locked. A new command there goes behind More by itself; every tool stays in reach (`e2e/smallWindows.e2e.ts` checks both). The Frames panel opens from a button on the right edge, never together with a selection (`sidePanel.ts`).
- **In larger windows** that bar has groups with a divider between them (colors with See-through, arrows, text, shape, actions), and More opens a menu with what is needed least: Bring to front, Send to back, Rotate, Lock. For a note, a shape or two notes it must fit one row in a window 1000 px wide, also in German (`e2e/smallWindows.e2e.ts` checks it).
- **Moderators start everything from Guide, everything running shows in the strip, results stay on the board:** no button in the top bar and no panel for a single activity. An entry of the Guide menu that cannot start now stays, with the reason below it as text, since tablets show no tooltips (`obstacles` in `activities.ts`). Actions in the strip are plain text buttons. It is one row for a moderator from 834 px and for a participant from 375 px, also in German (`e2e/session.e2e.ts` checks it).
- **The strip with timer, private writing and votes** floats as a card at the top left, and lies across the window below the top bar at 1200 px wide or less. Nothing may lie under it: place what floats at the top below `--session-height` (`e2e/session.e2e.ts` checks it).
- **The top bar must fit for a moderator from 641 px and for a participant from 360 px, also in German** (`e2e/session.e2e.ts` checks it). Undo, Redo and Help are never put in a menu. In small windows the button of a shared board is an icon with the connection's dot on it, which leaves room for the board's name. Board management (switch, new, rename, duplicate, delete, import, export) lives in the Boards menu at every width; Guide and Moderate are buttons above 640 px and one moderation menu below. At 1200 px and below the bar is compact: icons for Undo and Redo, a count in place of the participant chips.
- **A new item kind or field belongs in `mcp/guide.md` too**, or assistants never use it; a test fails until it is there. The guide stays under 12 KB, since assistants read it for every board, and its samples must pass `checkBoard` without warnings.
- Note fill colors must stay light enough for the dark label text.
- Keep decisions out of `Controller`, `Workspace` and the DOM chrome: write them as pure functions with tests.
- Nothing in `server/` but `settings.ts` reads `process.env`.
- A function has at most 120 lines; the linter checks it. The longer ones there are have their own limits in `.oxlintrc.json`: lower or remove a limit when you split one, never raise it.
- Texts are English and their own keys: `t("…")` or `tn(…)` in code, plain text in `index.html`, and an entry in every dictionary in `src/locales/` (details in `docs/texts-and-templates.md`).
- When a change alters what people see or do, update the guide in English (`guide/`) and German (`guide/de/`). The guide is self-contained and links out only to the release downloads.
- Every release needs written release notes (`docs/releases.md`).
- Never use `innerHTML` or similar sinks; text is set via `textContent`. Everything from other participants, files and the clipboard is untrusted (`docs/security.md`).
