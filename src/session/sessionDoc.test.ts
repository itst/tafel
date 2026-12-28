import { describe, expect, it } from "vitest";
import { BoardDoc } from "../board/boardDoc";
import { createBoxItem } from "../board/model";
import { SessionDoc } from "./sessionDoc";

const frame = createBoxItem("frame", { x: 0, y: 0, w: 600, h: 400 }, "Step 1");
const setup = () => {
  const board = BoardDoc.fromItems("Board", [frame]);
  return { board, session: new SessionDoc(board) };
};

describe("SessionDoc", () => {
  it("starts with defaults on a board that has no session maps", () => {
    expect(setup().session.settings).toEqual({ hidden: new Set(), layoutLocked: false });
  });

  it("stores the start frame and keeps it across encode and decode", () => {
    const { board, session } = setup();
    session.setStart(frame.id);
    expect(new SessionDoc(new BoardDoc(board.encode())).settings.start).toBe(frame.id);
    session.setStart(undefined);
    expect(session.settings.start).toBeUndefined();
  });

  it("ignores a start that is not an item id", () => {
    const { board, session } = setup();
    board.doc.getMap("session").set("start", 7);
    expect(session.settings.start).toBeUndefined();
  });

  it("leaves the session maps out of undo", () => {
    const { board, session } = setup();
    session.setStart(frame.id);
    board.undoManager.undo();
    expect(session.settings.start).toBe(frame.id);
  });

  it("keeps a frame hidden when nobody is connected, until someone reveals it", () => {
    const { board, session } = setup();
    session.setHidden(frame.id, true);
    const reopened = new SessionDoc(new BoardDoc(board.encode()));
    expect(reopened.settings.hidden).toEqual(new Set([frame.id]));
    reopened.setHidden(frame.id, false);
    expect(reopened.settings.hidden).toEqual(new Set());
  });

  it("reveals every frame at once", () => {
    const { session } = setup();
    session.setHidden(frame.id, true);
    session.setHidden("other", true);
    session.showAll();
    expect(session.settings.hidden).toEqual(new Set());
  });

  it("ignores hidden entries that are not marked true", () => {
    const { board, session } = setup();
    board.doc.getMap("hidden").set(frame.id, "yes");
    expect(session.settings.hidden).toEqual(new Set());
  });

  it("locks and unlocks the layout, and reads anything but true as unlocked", () => {
    const { board, session } = setup();
    session.setLayoutLocked(true);
    expect(new SessionDoc(new BoardDoc(board.encode())).settings.layoutLocked).toBe(true);
    session.setLayoutLocked(false);
    expect(session.settings.layoutLocked).toBe(false);
    board.doc.getMap("session").set("layoutLocked", "yes");
    expect(session.settings.layoutLocked).toBe(false);
  });

  it("stores the participants' tools, and all tools again when cleared", () => {
    const { board, session } = setup();
    session.setTools(["sticky"]);
    expect(new SessionDoc(new BoardDoc(board.encode())).settings.tools).toEqual(new Set(["sticky"]));
    session.setTools(undefined);
    expect(session.settings.tools).toBeUndefined();
  });

  it("starts a writing phase everyone reads, and ends it", () => {
    const { board, session } = setup();
    const phase = session.startWriting(frame.id, 5_000);
    expect(phase).toMatchObject({ startedAt: 5_000, frame: frame.id });
    expect(new SessionDoc(new BoardDoc(board.encode())).settings.writing).toEqual(phase);
    session.endWriting();
    expect(session.settings.writing).toBeUndefined();
  });

  it("gives every writing phase its own id", () => {
    const { session } = setup();
    expect(session.startWriting(undefined, 1).id).not.toBe(session.startWriting(undefined, 1).id);
  });

  it("loses no setting when an older page, which knows none of them, edits and compacts the board", () => {
    const { board, session } = setup();
    session.setStart(frame.id);
    session.setHidden(frame.id, true);
    session.setLayoutLocked(true);
    const older = new BoardDoc(board.encode());
    older.apply([...older.items, createBoxItem("sticky", { x: 0, y: 0, w: 10, h: 10 }, "from an older page")]);
    const compacted = new BoardDoc(older.encode());
    expect(compacted.items).toHaveLength(board.items.length + 1);
    expect(new SessionDoc(compacted).settings).toMatchObject({ start: frame.id, hidden: new Set([frame.id]), layoutLocked: true });
  });

  it("tells listeners about a change, and no longer after destroy", () => {
    const { session } = setup();
    let calls = 0;
    session.onChange(() => calls++);
    session.setStart(frame.id);
    expect(calls).toBe(1);
    session.destroy();
    session.setStart(undefined);
    expect(calls).toBe(1);
  });
});
