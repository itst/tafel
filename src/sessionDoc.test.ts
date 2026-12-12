import { describe, expect, it } from "vitest";
import { BoardDoc } from "./boardDoc";
import { createBoxItem } from "./model";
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
