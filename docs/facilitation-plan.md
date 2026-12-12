# Facilitation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a facilitator guide first-time participants through a shared board, and let whoever hosts the relay run it honestly, without accounts and without the relay reading anything.

**Architecture:** Part A is client-only. Session settings (start frame, hidden frames, layout lock, participant tools) live in new Yjs maps beside `voting`, outside the undo manager; "gather everyone" travels in presence like the timer. All of it is a courtesy the interface keeps for people who are not moderating, exactly like hidden votes. Part B changes the relay: three settings, a trash folder, a token-protected admin endpoint and one new `/sync` message.

**Tech Stack:** TypeScript, Yjs and y-protocols awareness, Vitest (happy-dom where a DOM is needed), Node ≥ 22.18 relay with `ws`. No new dependencies.

**Spec:** `docs/facilitation-vision.md`

Part A and Part B are independent and each can ship alone (suggested: 0.4.0 and 0.5.0). Inside a part, do the tasks in order.

## Global Constraints

- Run `npm run check` in `app/` before every commit; it must pass.
- No comments in source files; names, types and docstrings only.
- `server/` and `shared/` stay erasable TypeScript (no enums, namespaces, parameter properties); the server imports `shared/` with the `.ts` extension.
- Everything read from the board document, presence, `/config` and `/sync` is untrusted: parse it with a function that never throws and returns a default.
- Text reaches the page only through `textContent` (`setText` in `src/dom.ts`).
- Decisions are pure functions with tests; `controller.ts` and the `…Ui.ts` files only carry them out.
- Items stay immutable; nothing in this plan adds a field to an item.
- Hover styles inside `@media (hover: hover)`; phones are `max-width: 640px`. Mouse behaviour stays unchanged.
- Restrictions apply only to someone who is **guided**: on a shared board and not moderating. Moderators and unshared boards always see and can do everything.
- Wording in the interface and docs: "moderator", "participants", "hidden", never "permission" or "secure".
- Each task updates `README.md` and `AGENTS.md` where it changes what they describe.
- Commit messages are one plain sentence in the imperative, as in `git log`. No pull requests.

## Review Focus

1. **An older page on the same board.** It ignores the new maps and shows and edits everything. Expected: nothing breaks for either side and no setting is lost. Test in Task 1.
2. **The moderator disconnects while frames are hidden or the layout is locked.** Expected: the state stays (it is in the document), and anyone can switch on Moderate and undo it. Test in Task 3.
3. **A start frame or hidden frame is deleted, or its id is garbage.** Expected: ignored, the board opens fitted to its content, nothing stays hidden. Tests in Tasks 1 and 3.
4. **A gather arrives late or twice**: a participant joins or reconnects while the moderator's presence still carries it, or a peer's clock is wrong. Expected: each gather moves a person at most once, and never when older than 10 s. Test in Task 2.
5. **A participant reloads or loses the connection during private writing.** Expected: their notes still reach nobody until the phase ends, and then arrive once. Tests in Task 13.
6. **Someone opens the link of a board in the trash, or shares a board whose id is in the trash.** Expected: `missing` for the first; for the second the trash copy is purged and a fresh board is created. Test in Task 8.

---

# Part A: guiding a session (client only)

### Task 1: Session settings and the start frame

**Files:**
- Create: `src/session.ts`, `src/session.test.ts`, `src/sessionDoc.ts`, `src/sessionDoc.test.ts`
- Modify: `src/workspace.ts` (the `Session` type, `startSession`, `endSession`), `src/collabUi.ts` (after a successful join), `src/framesPanel.ts`, `index.html`, `src/style.css`

**Interfaces:**
- Produces, in `src/session.ts` (pure):
  - `type SessionSettings = { start?: string; hidden: ReadonlySet<string>; layoutLocked: boolean; tools?: ReadonlySet<Tool> }`
  - `isGuided(shared: boolean, moderating: boolean): boolean`
  - `startFrame(items: Item[], start: string | undefined): FrameItem | undefined`
- Produces, in `src/sessionDoc.ts`: `class SessionDoc`, built like `Voting` in `src/votingDoc.ts` (constructor takes a `BoardDoc`, `onChange(listener)`, `destroy()`), with `get settings(): SessionSettings` and `setStart(frameId: string | undefined): void`. It uses the Yjs maps `session` (keys `start`, `layoutLocked`, `tools`) and `hidden` (frame id → `true`). Writes use `LOCAL_ORIGIN`.
- Produces: `Workspace.settings: SessionDoc` for the open board.

- [ ] **Step 1: Write the failing tests** in `src/session.test.ts`:

```ts
it("is guided only on a shared board without moderating", () => {
  expect(isGuided(true, false)).toBe(true);
  expect(isGuided(true, true)).toBe(false);
  expect(isGuided(false, false)).toBe(false);
});
it("finds the start frame, and nothing for a missing id or another kind of item", () => {
  expect(startFrame([frame, sticky], frame.id)).toBe(frame);
  expect(startFrame([frame, sticky], sticky.id)).toBeUndefined();
  expect(startFrame([frame], "gone")).toBeUndefined();
  expect(startFrame([frame], undefined)).toBeUndefined();
});
```

and in `src/sessionDoc.test.ts`:

```ts
it("starts with defaults on a board that has no session maps", () => {
  expect(new SessionDoc(BoardDoc.fromItems("b", [])).settings).toEqual({ hidden: new Set(), layoutLocked: false });
});
it("stores the start frame and keeps it across encode and decode", () => { /* setStart(id); new BoardDoc(board.encode()) → settings.start === id */ });
it("ignores a start that is not an item id", () => { /* doc.getMap("session").set("start", 7) → settings.start undefined */ });
it("leaves the session maps out of undo", () => { /* setStart(id); board.undoManager.undo(); settings.start === id */ });
```

- [ ] **Step 2: Run** `npx vitest run src/session.test.ts src/sessionDoc.test.ts`. Expected: FAIL, modules not found.
- [ ] **Step 3: Implement** both modules and add `settings` to `Session` in `workspace.ts`, created and destroyed next to `voting`.
- [ ] **Step 4: Open at the start frame.** In `collabUi.ts`, where `workspace.join` has succeeded, call `controller.fitBox(frame, JUMP_MAX_ZOOM)` with `startFrame(store.items, workspace.settings.settings.start)`, else `controller.fitToContent()`. Export `JUMP_MAX_ZOOM` from `framesPanel.ts`.
- [ ] **Step 5: Let a moderator choose it.** In the frames panel, each entry gets a button "Start here" (pressed state on the current start frame; pressing it again clears it), shown only while moderating. Add a line to the frames panel's help text.
- [ ] **Step 6: Run** `npm run check`. Expected: PASS. Check by hand with `npm run build && npm start`: share a board, set a start frame, join from a private window, and the view opens on that frame.
- [ ] **Step 7: Commit** "Open shared boards at a start frame the moderator chooses".

### Task 2: Gather everyone

**Files:**
- Create: `src/gather.ts`, `src/gather.test.ts`
- Modify: `src/store.ts` (`Peer` gets `gather?: Gather`), `src/workspace.ts` (`AwarenessState`, `presence`, `peersOf`, new `gather(box)`), `src/moderationUi.ts`, `index.html`

**Interfaces:**
- Produces, in `src/gather.ts` (pure):
  - `type Gather = { id: string; at: number; box: Box }`
  - `const GATHER_TTL_MS = 10_000`
  - `newGather(box: Box, now: number): Gather`
  - `parseGather(value: unknown): Gather | undefined` (id passes `isItemId`; `at` and the box are finite numbers; `w` and `h` are above 0)
  - `gatherToFollow(peers: { moderating: boolean; gather?: Gather }[], seen: ReadonlySet<string>, now: number, maxSkewMs: number): Gather | undefined`: the newest gather from a moderating peer that is not in `seen`, not older than `GATHER_TTL_MS` and not more than `maxSkewMs` in the future.
- Produces: `Workspace.gather(box: Box): void`, which only acts while moderating, sets the presence field `gather` and clears it after `GATHER_TTL_MS`.
- Changes: `setupModeration(workspace, renderer, controller)` in `src/moderationUi.ts` gains the `Controller`; `setupUi` in `src/ui.ts` passes it. Tasks 4 and 5 rely on it too.
- Produces: `Controller.isEditingText(): boolean`, true while a label is being edited.

- [ ] **Step 1: Write the failing tests** in `src/gather.test.ts`:

```ts
const box = { x: 0, y: 0, w: 800, h: 600 };
it("rejects a gather with an empty box or a text for a number", () => {
  expect(parseGather({ id: "a", at: 1, box: { ...box, w: 0 } })).toBeUndefined();
  expect(parseGather({ id: "a", at: "1", box })).toBeUndefined();
});
it("follows the newest gather of a moderator once", () => {
  const g = newGather(box, 1_000);
  expect(gatherToFollow([{ moderating: true, gather: g }], new Set(), 2_000, 60_000)).toBe(g);
  expect(gatherToFollow([{ moderating: true, gather: g }], new Set([g.id]), 2_000, 60_000)).toBeUndefined();
});
it("ignores a gather from someone not moderating, an old one and one from the future", () => {
  const g = newGather(box, 1_000);
  expect(gatherToFollow([{ moderating: false, gather: g }], new Set(), 2_000, 60_000)).toBeUndefined();
  expect(gatherToFollow([{ moderating: true, gather: g }], new Set(), 1_000 + GATHER_TTL_MS + 1, 60_000)).toBeUndefined();
  expect(gatherToFollow([{ moderating: true, gather: newGather(box, 100_000) }], new Set(), 2_000, 60_000)).toBeUndefined();
});
```

- [ ] **Step 2: Run** `npx vitest run src/gather.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** `gather.ts`; parse the field in `peersOf`; add `Workspace.gather`. Use `MAX_CLOCK_SKEW_MS` from `workspace.ts` as `maxSkewMs`.
- [ ] **Step 4: Wire the UI** in `moderationUi.ts`. A button "Bring everyone here" (`#gather-button`, also a "More" menu item on phones) is shown while moderating and calls `workspace.gather(controller.visibleWorldBox())`. On every store change, `gatherToFollow` with a `seen` set kept in `sessionStorage` under `tafel:gathers:<board id>` decides; a hit calls `controller.fitBox(gather.box, <the model's maximum zoom>)`, adds the id to `seen` and shows the toast "<name> brought everyone here". While `controller.isEditingText()` is true the jump waits until the edit ends, and is dropped if the gather has expired by then.
- [ ] **Step 5: Run** `npm run check`. Expected: PASS. By hand with two windows: the participant's view jumps once; reloading the participant within 10 s does not jump again.
- [ ] **Step 6: Commit** "Let moderators bring everyone to what they see".

### Task 3: Hide and reveal frames

**Files:**
- Create: `src/reveal.ts`, `src/reveal.test.ts`
- Modify: `src/sessionDoc.ts`, `src/sessionDoc.test.ts`, `src/store.ts`, `src/workspace.ts`, `src/render.ts`, `src/controller.ts`, `src/framesPanel.ts`, `src/style.css`

**Interfaces:**
- Consumes: `SessionSettings.hidden`, `isGuided` (Task 1); `withFrameContents` from `src/ops.ts`.
- Produces, in `src/reveal.ts` (pure): `concealedIds(items: Item[], hidden: ReadonlySet<string>): Set<string>`: everything `withFrameContents` puts inside a hidden frame that still exists, plus every connector with a concealed end. The frames themselves are not in the set.
- Produces: `SessionDoc.setHidden(frameId: string, hidden: boolean): void`; `Store.concealed: ReadonlySet<string>` and `Store.covered: ReadonlySet<string>` (hidden frame ids), both empty unless guided, replaced (never mutated) by `Workspace` when items, settings or moderation change.

- [ ] **Step 1: Write the failing tests** in `src/reveal.test.ts`:

```ts
it("conceals what is fully inside a hidden frame, and connectors ending there", () => {
  expect(concealedIds([frame, inside, outside, link], new Set([frame.id]))).toEqual(new Set([inside.id, link.id]));
});
it("conceals nothing for a hidden frame that no longer exists", () => {
  expect(concealedIds([inside, outside], new Set(["gone"]))).toEqual(new Set());
});
```

and in `src/sessionDoc.test.ts`:

```ts
it("keeps a frame hidden when nobody is connected, until someone reveals it", () => { /* setHidden(id, true); decode a copy → hidden has id; setHidden(id, false) → empty */ });
```

- [ ] **Step 2: Run** the two test files. Expected: FAIL.
- [ ] **Step 3: Implement** `concealedIds`, `setHidden`, and the two `Store` sets.
- [ ] **Step 4: Renderer.** Concealed items get the class `concealed` (`display: none`). A covered frame is drawn opaque in its own color with its title and the line "Hidden for now". Exports made by a guided person leave concealed items out. For a moderator, a hidden frame shows a small "Hidden" badge and its contents as usual.
- [ ] **Step 5: Controller.** Hit testing, the marquee (`controller.ts` near line 964) and `selectAll` skip concealed ids. After a local commit or drag end that leaves one of the person's selected items concealed, deselect it and send the notice "That area is hidden for now" through `onNotice`.
- [ ] **Step 6: Frames panel.** While moderating, each entry gets a toggle "Hide" / "Show", and the panel's header gets "Show all". Hidden entries are marked for everyone.
- [ ] **Step 7: Add to `src/voting.ts` tests** that a round's votable items are unchanged by hiding (hidden frames can still be voted in by scope); document that in README under "Moderation, timer and voting".
- [ ] **Step 8: Run** `npm run check`. Expected: PASS. By hand: hide a frame, close the moderator's window, the participant still sees the cover; the participant switches on Moderate and can reveal it.
- [ ] **Step 9: Commit** "Let moderators hide frames until their step comes".

### Task 4: Layout lock

**Files:**
- Modify: `src/session.ts`, `src/session.test.ts`, `src/sessionDoc.ts`, `src/groups.ts`, `src/groups.test.ts`, `src/controller.ts` (`toggleLockSelection`, line 416), `src/moderationUi.ts`, `index.html`

**Interfaces:**
- Produces: `SessionDoc.setLayoutLocked(on: boolean): void`; `lockGroupState(items, selection, canUnlock = true)` gains the third parameter and a field `canToggleLock: boolean`, false when every selected item is locked and `canUnlock` is false; `Controller.setCanUnlock(can: boolean): void`.

- [ ] **Step 1: Write the failing test** in `src/groups.test.ts`:

```ts
it("offers no unlock for locked items while the layout is locked for this person", () => {
  expect(lockGroupState([lockedSticky], new Set([lockedSticky.id]), false).canToggleLock).toBe(false);
  expect(lockGroupState([lockedSticky], new Set([lockedSticky.id]), true).canToggleLock).toBe(true);
  expect(lockGroupState([sticky], new Set([sticky.id]), false).canToggleLock).toBe(true);
});
```

- [ ] **Step 2: Run** `npx vitest run src/groups.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `canUnlock` is `!(isGuided(shared, moderating) && settings.layoutLocked)`. `toggleLockSelection` does nothing when `canToggleLock` is false; the selection bar hides its lock button then.
- [ ] **Step 4: UI.** A toggle "Lock layout" in the moderation controls, with the title "Participants cannot unlock locked items". The moderators line shows "Layout locked" beside the names while it is on.
- [ ] **Step 5: Run** `npm run check`. Expected: PASS.
- [ ] **Step 6: Commit** "Keep locked items locked for participants while the layout is locked".

### Task 5: Participant tools

**Files:**
- Create: `src/toolset.ts`, `src/toolset.test.ts`
- Modify: `src/sessionDoc.ts`, `src/controller.ts` (`setTool`, line 281), `src/ui.ts` (toolbar), `src/moderationUi.ts`, `index.html`

**Interfaces:**
- Produces, in `src/toolset.ts` (pure):
  - `const TOOLSETS = { all: undefined, notes: ["sticky"], notesAndArrows: ["sticky", "text", "connector"] }`
  - `parseToolset(value: unknown): ReadonlySet<Tool> | undefined` (an array of known tool names; anything else is `undefined`, meaning all)
  - `toolAllowed(tool: Tool, toolset: ReadonlySet<Tool> | undefined, guided: boolean): boolean` (`select` is always allowed; every shape kind counts as allowed when any shape kind is listed)
- Produces: `SessionDoc.setTools(tools: readonly Tool[] | undefined): void`; `Controller.setToolFilter(allowed: (tool: Tool) => boolean): void`.

- [ ] **Step 1: Write the failing tests** in `src/toolset.test.ts`:

```ts
it("allows everything without a toolset or for someone not guided", () => {
  expect(toolAllowed("pen", undefined, true)).toBe(true);
  expect(toolAllowed("pen", new Set(["sticky"]), false)).toBe(true);
});
it("allows select and the listed tools to a guided person", () => {
  const notes = parseToolset(["sticky"]);
  expect(toolAllowed("select", notes, true)).toBe(true);
  expect(toolAllowed("sticky", notes, true)).toBe(true);
  expect(toolAllowed("pen", notes, true)).toBe(false);
});
it("reads garbage as all tools", () => {
  expect(parseToolset("sticky")).toBeUndefined();
  expect(parseToolset(["sticky", "rocket"])).toBeUndefined();
});
```

- [ ] **Step 2: Run** `npx vitest run src/toolset.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** `setTool` ignores a tool the filter refuses, so shortcuts are covered. The toolbar hides refused `[data-tool]` buttons. Double-click to add a sticky follows the `sticky` entry. Pasting and dropping images stay allowed. If the current tool becomes refused, switch to `select`.
- [ ] **Step 4: UI.** In the moderation controls, a menu "Participants' tools" with "Everything", "Notes only" and "Notes, text and arrows", the current one checked.
- [ ] **Step 5: Run** `npm run check`. Expected: PASS.
- [ ] **Step 6: Document Part A.** README: extend "Moderation, timer and voting" with start frame, gather, hiding, layout lock and tools, and say plainly that these are kept by the interface, not enforced. AGENTS.md: add the `session`/`hidden` maps, `gather` in presence and the new files to the architecture table, and a paragraph under "Security model" next to the one about votes.
- [ ] **Step 7: Commit** "Let moderators choose which tools participants see".

### Task 13: Private writing (Part A, after Task 5)

During a phase a moderator starts, a guided person's browser sends no board changes; it sends them all when the phase ends. Changes from others keep arriving, and presence (cursor, timer) is unaffected.

**Files:**
- Create: `src/writing.ts`, `src/writing.test.ts`
- Modify: `src/sessionDoc.ts`, `src/sessionDoc.test.ts`, `src/sync.ts`, `test/sync.test.ts`, `src/workspace.ts`, `src/moderationUi.ts`, `src/votingUi.ts`, `index.html`, `README.md`, `AGENTS.md`

**Interfaces:**
- Produces, in `src/writing.ts` (pure):
  - `type WritingPhase = { id: string; startedAt: number; frame?: string }`
  - `const MAX_WRITING_MS = MAX_TIMER_MS`
  - `parseWriting(value: unknown): WritingPhase | undefined`
  - `isHolding(phase: WritingPhase | undefined, guided: boolean, now: number): boolean`: a phase exists, the person is guided, and `now < startedAt + MAX_WRITING_MS`.
- Produces: `SessionSettings.writing?: WritingPhase`; `SessionDoc.startWriting(frame: string | undefined, now: number): WritingPhase` and `SessionDoc.endWriting(): void` (key `writing` in the `session` map).
- Changes: `SyncClient`'s constructor gains `shouldHold: () => boolean`; new method `holdChanged(): void`, which `Workspace` calls when settings or moderation change and when the 99 minutes run out.

Decisions:
- **Everything is held, not only notes in the frame.** Yjs applies one client's changes in order, so a browser cannot send a later change while keeping back an earlier one. The frame only says where to write: starting a phase with a frame brings guided people there once (as a gather does).
- **One mechanism for holding.** `SyncClient` keeps `heldFrom?: Uint8Array`, a Yjs state vector. When a hold begins mid-session it first sends the outbox, then sets `heldFrom` to the document's state vector. In `onWelcome`, `shouldHold()` is asked after the server's state is applied and before `missing` is sent; when holding, `heldFrom` is the server document's state vector and nothing is sent. While `heldFrom` is set, `onDocUpdate` sends nothing. On release it sends `Y.encodeStateAsUpdate(doc, heldFrom)` once and clears `heldFrom`.
- **A holding client never compacts**: its snapshot would carry the held notes. `compactIfDue` returns early.
- **The phase ends** when a moderator ends it ("Show notes now"), or automatically from the moderator's browser when its timer runs out, where `scheduleOwnTimerExpiry` already fires. If every moderator is gone, anyone switching on Moderate stops being guided, so their own notes go out, and they can end the phase. After 99 minutes every browser releases by itself.
- **No voting during a phase**: ballots would be held too. Starting a round is disabled while `writing` is set, and starting a phase while a round is open.
- **Accepted limits**, stated in README: a participant on an older page, or one who switches on Moderate, is not held; a second tab of the same browser that is moderating passes the first tab's notes on.
- Guided people see "Your changes stay private until the moderator shows everyone's notes" in the bar where the timer is.
- After a release the notes of several people can lie on top of each other. The moderator's toast offers "Spread out", which runs the existing grid arrange (`src/arrange.ts`) on the unlocked stickies inside the phase's frame.

- [ ] **Step 1: Write the failing pure tests** in `src/writing.test.ts`:

```ts
const phase = { id: "p", startedAt: 1_000 };
it("holds a guided person during a phase, and nobody else", () => {
  expect(isHolding(phase, true, 2_000)).toBe(true);
  expect(isHolding(phase, false, 2_000)).toBe(false);
  expect(isHolding(undefined, true, 2_000)).toBe(false);
});
it("stops holding after 99 minutes whatever the board says", () => {
  expect(isHolding(phase, true, 1_000 + MAX_WRITING_MS)).toBe(false);
});
it("reads a phase with a wrong type as none", () => {
  expect(parseWriting({ id: "p", startedAt: "now" })).toBeUndefined();
});
```

- [ ] **Step 2: Write the failing sync tests** in `test/sync.test.ts`, against the real relay with two clients:
  - "keeps a held client's note from the other client until release, then delivers it"
  - "still delivers the other client's changes to a held client"
  - "sends nothing at login from a browser reopened during a hold, and everything at release" (a new `SyncClient` on a document that already has unsent changes, with `shouldHold` returning true)
  - "never compacts while holding" (drive the log past `COMPACT_AFTER_ENTRIES` from the other client, then check the relay's log still holds no snapshot from the held client)
  - "sends each held change once" (after release the other client's item count is exact, and a second `holdChanged()` sends nothing)
- [ ] **Step 3: Run** `npx vitest run src/writing.test.ts test/sync.test.ts`. Expected: FAIL.
- [ ] **Step 4: Implement** `writing.ts`, the `SessionDoc` methods and the hold in `SyncClient`. `Workspace` passes `() => isHolding(settings.writing, isGuided(shared, moderating), Date.now())` and calls `holdChanged()` from the settings and moderation listeners and from a timeout set for `startedAt + MAX_WRITING_MS`.
- [ ] **Step 5: UI.** The timer dialog gets the checkbox "Private writing: notes appear for everyone when the time is up". With it checked, starting the timer also calls `startWriting` with the frame the moderator is looking at (`currentFrame` from `src/frameIndex.ts`), if any. The timer controls show "Show notes now" during a phase.
- [ ] **Step 6: Run** `npm run check`. Expected: PASS. By hand with three windows: two participants write, neither sees the other's notes nor does the moderator; reload one participant; when the timer ends all notes appear for everyone.
- [ ] **Step 7: Docs.** README: a "Private writing" entry under "Moderation, timer and voting" with the accepted limits. AGENTS.md "Sharing protocol": the hold, its three rules (asked before `missing` is sent, no compaction, one diff on release) and why it is all or nothing.
- [ ] **Step 8: Commit** "Let moderators run a private writing phase".

---

# Part B: running a relay honestly

All relay tests go in `test/relay.test.ts` and start the real relay with `startRelay({ env })` from `test/relay.ts`.

### Task 6: Operator notice

**Files:**
- Modify: `server/server.ts` (settings, the `/config` answer near line 547), `src/sync.ts` (`ServerConfig`, `parseServerConfig`), `src/sync.test.ts`, `src/collabUi.ts`, `index.html`, `src/style.css`, `test/relay.test.ts`, `README.md`

**Interfaces:**
- Produces: setting `NOTICE` (trimmed, at most 300 characters, else the relay refuses to start); `/config` field `notice`; `ServerConfig.notice?: string`.

- [ ] **Step 1: Write the failing tests.** Relay: `/config` returns `notice: "Internal use only"` with `NOTICE` set, has no `notice` field without it, and the relay exits with `NOTICE must be at most 300 characters` for 301. Client, in `src/sync.test.ts`:

```ts
it("keeps a notice as trimmed text of at most 300 characters and drops other types", () => {
  expect(parseServerConfig({ notice: "  <b>Hi</b>  " }).notice).toBe("<b>Hi</b>");
  expect(parseServerConfig({ notice: "x".repeat(400) }).notice).toHaveLength(300);
  expect(parseServerConfig({ notice: 5 }).notice).toBeUndefined();
});
```

- [ ] **Step 2: Run** `npx vitest run test/relay.test.ts src/sync.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement.** Show the notice with `setText` in a one-line bar `#server-notice` above the canvas on shared boards (ellipsis and `title` when too long) and as a paragraph in the share and join dialogs. It cannot be dismissed.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** "Show a notice from the server's operator on shared boards".

### Task 7: Expiry warning

**Files:**
- Create: `src/expiry.ts`, `src/expiry.test.ts`
- Modify: `shared/protocol.ts` (`welcome` gets `lastChange?: number`), `server/server.ts` (`admit`, line 478), `src/sync.ts` (`SyncClient`), `src/collabUi.ts`, `test/relay.test.ts`

**Interfaces:**
- Produces: `SyncClient.lastChange: number | undefined`, set from the welcome and to `Date.now()` on every update sent or received.
- Produces, in `src/expiry.ts` (pure): `expiryWarning(lastChange: number | undefined, retentionDays: number | undefined, now: number): number | undefined`: the time of deletion when it is at most `min(2 days, half the retention)` away, else `undefined`.

- [ ] **Step 1: Write the failing tests** in `src/expiry.test.ts`:

```ts
const DAY = 86_400_000;
it("warns in the last two days of a week", () => {
  expect(expiryWarning(0, 7, 4 * DAY)).toBeUndefined();
  expect(expiryWarning(0, 7, 5 * DAY + 1)).toBe(7 * DAY);
});
it("warns in the second half of a one-day retention", () => {
  expect(expiryWarning(0, 1, DAY / 2 - 1)).toBeUndefined();
  expect(expiryWarning(0, 1, DAY / 2 + 1)).toBe(DAY);
});
it("stays silent when the relay sent no time or no retention", () => {
  expect(expiryWarning(undefined, 7, 6 * DAY)).toBeUndefined();
  expect(expiryWarning(0, undefined, 6 * DAY)).toBeUndefined();
});
```

Relay: the welcome of a board whose log was last modified at a set time carries that time as `lastChange`.

- [ ] **Step 2: Run** the tests. Expected: FAIL.
- [ ] **Step 3: Implement.** The warning shares the bar from Task 6, on its own line: "This board will be deleted from the server on <date> unless someone changes it. Export it to keep a copy." It is checked on connect, on every change and once an hour.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** "Warn people before a shared board expires".

### Task 8: Trash with a grace period

**Files:**
- Modify: `server/server.ts` (`removeIfInactive` line 244, `removeInactiveBoards`, `createRoom` line 188), `test/relay.test.ts`, `README.md` ("Removing inactive boards"), `AGENTS.md` ("Inactive boards")

**Interfaces:**
- Produces: setting `TRASH_DAYS` (whole number, default 7, `0` deletes at once as today); folder `DATA_DIR/trash/`; `trashBoard(id: string): Promise<void>`, `purgeTrash(): Promise<void>`, `restoreBoard(id: string): Promise<boolean>` in `server.ts`.

Decisions:
- Trashing moves `<id>.json` and `<id>.log` into `trash/`, deletes the `.tmp` files and sets the moved `.json`'s modification time to now; that time decides the purge. The log keeps its own time.
- Purging runs in the same hourly pass as pruning and logs "Purged board <id> from the trash".
- Restoring moves both files back and sets the log's modification time to now, so the board gets a full retention period. It returns false when the board is not in the trash or an id of that name is live.
- Trashing and restoring hold the board's slot, as `removeIfInactive` does today.
- Creating a board whose id is in the trash purges the trash copy first.

- [ ] **Step 1: Write the failing tests** (`PRUNE_INTERVAL_MS` and file times set as the existing pruning tests do):
  - "moves an inactive board to the trash and answers its link with missing"
  - "purges a trashed board after TRASH_DAYS"
  - "deletes at once with TRASH_DAYS=0"
  - "creates a fresh board for an id that is in the trash, and the trash copy is gone"
  - "refuses to start when TRASH_DAYS is not a whole number"
- [ ] **Step 2: Run** `npx vitest run test/relay.test.ts`. Expected: the five FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** "Keep expired boards in a trash folder before deleting them".

### Task 9: Named create tokens

**Files:**
- Modify: `server/server.ts` (`CREATE_TOKEN` at line 47, `checkLogin` line 448, `tokenMatches` line 473, `/config`), `test/relay.test.ts`, `README.md` (settings table)

**Interfaces:**
- Produces: setting `CREATE_TOKENS`, a comma-separated list of `name:token`. Names match `[A-Za-z0-9_-]{1,32}`, tokens are 1 to 256 characters without a comma. `CREATE_TOKEN` keeps working under the name `default`. Duplicate names or malformed entries stop the relay at startup.
- Produces: `createTokenName(token: string): string | undefined`, replacing `tokenMatches`; it compares against every token in constant time.

- [ ] **Step 1: Write the failing tests:** "creates a board with either of two named tokens and not with a third", "still accepts CREATE_TOKEN alone", "logs which token created a board" (the relay's output contains `Created board <id> (token "anna")`), "refuses to start with two tokens of one name".
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.** `createTokenRequired` in `/config` is true when any token is set.
- [ ] **Step 4: Run** `npm run check`. Expected: PASS.
- [ ] **Step 5: Commit** "Accept several named create tokens".

### Task 10: Admin endpoint

**Files:**
- Modify: `server/server.ts` (`respond`, line 536), `test/relay.test.ts`, `README.md` (new section "Looking after the server"), `AGENTS.md`

**Interfaces:**
- Consumes: `trashBoard`, `restoreBoard`, `purgeTrash` (Task 8).
- Produces: setting `ADMIN_TOKEN` (at least 20 characters, else the relay refuses to start). Without it every path below answers 404.
  - `GET admin/boards` → `{ boards: { id: string; bytes: number; lastChange: number; connected: number; trashed: boolean }[] }`
  - `DELETE admin/boards/<id>` → 204. A live board goes to the trash; a trashed one is purged; 404 for neither.
  - `POST admin/boards/<id>/restore` → 204, or 404 when `restoreBoard` returns false.
- Produces: `evictBoard(id: string): Promise<void>` in `server.ts`: sends `missing` to every client of the board, closes them and resolves once the board's slot is free.

Decisions:
- Authentication is the header `Authorization: Bearer <token>`, compared in constant time. A wrong or missing token answers 401 and counts as a failed login for the address (`recordFailure`); a limited address gets 429.
- Answers carry `Cache-Control: no-store`. The paths are matched like `/config`, so they work below a prefix.
- Deleting a board in use evicts it first, then trashes it under the slot. A client that reconnects in between must end up with `missing`, never inside a second copy of the room.

- [ ] **Step 1: Write the failing tests:** "answers 404 without ADMIN_TOKEN", "answers 401 without the token and limits repeated wrong tokens", "lists a board with its size, last change and number of connected clients", "deletes a board in use: its clients get missing and the board is in the trash", "restores a trashed board with its content", "a client reconnecting during a deletion gets missing".
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: README.** Show the three calls as `curl` commands with `$ADMIN_TOKEN`, and say that the list holds ids, sizes and times only.
- [ ] **Step 5: Run** `npm run check`. Expected: PASS.
- [ ] **Step 6: Commit** "Let the operator list, delete and restore boards".

### Task 11: Share again with a new password

**Files:**
- Modify: `shared/protocol.ts` (`ClientMessage` gets `{ t: "delete" }`), `server/server.ts` (message switch near line 389), `src/sync.ts`, `src/workspace.ts`, `src/workspace.test.ts`, `src/collabUi.ts`, `index.html`, `test/relay.test.ts`, `test/sync.test.ts`, `README.md` ("Sharing a board"), `AGENTS.md` ("Sharing protocol", "Security model")

**Interfaces:**
- Consumes: `evictBoard` (Task 10).
- Produces: the relay answers `delete` from a logged-in client by evicting the board and deleting its files for good, not into the trash.
- Produces: `SyncClient.deleteBoard(): Promise<boolean>`: true once the relay answered `missing`, false when the connection closes without it within 5 s (an older relay).
- Produces: `Workspace.reshare(password: string, createToken: string): Promise<{ oldDeleted: boolean }>`.

`reshare` does, in this order:
1. `deleteBoard()` on the open session.
2. Create a board with a new id from `new BoardDoc(session.board.encode())`, register it and switch to it.
3. `share(password, createToken)` on it. If that throws, the copy stays as a local board and the error goes to the caller.
4. Remove the old local record.

- [ ] **Step 1: Write the failing tests.** Relay: "deletes a board for good when a participant asks, and tells the others it is missing". `test/sync.test.ts`: "shares a board again under a new id and password; the old link is missing and the new one holds the items and voting results". `src/workspace.test.ts`: "keeps the copy as a local board when sharing it fails".
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: UI.** On a shared board the share dialog gets the button "Share again with a new password…". It asks for the new password and shows: "Everyone needs the new link and password. The old link stops working." When `oldDeleted` is false, the toast afterwards says "This server keeps the old link until it expires."
- [ ] **Step 5: Docs.** README: replace the export-and-import advice for revoking access. AGENTS.md "Security model": anyone with the password can delete the board from the server, as they could already replace its history.
- [ ] **Step 6: Run** `npm run check`. Expected: PASS.
- [ ] **Step 7: Commit** "Share a board again under a new link and password".

### Task 12: Proxy recipes

**Files:**
- Modify: `README.md` (new subsection after "Behind nginx")

- [ ] **Step 1: Write** "Restricting who reaches the server" with two nginx examples: an IP allowlist (`allow`/`deny` in the `location`), and single sign-on in front of the page with `auth_request` to an identity-aware proxy. State for both that the `Host` and `Upgrade` lines from the existing example stay, and that this limits who can open the page, while the board password still protects each board.
- [ ] **Step 2: Check** the example against the existing one: same `location /tafel/`, same header lines.
- [ ] **Step 3: Commit** "Explain how to restrict access with the reverse proxy".
