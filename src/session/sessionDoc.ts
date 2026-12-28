import type * as Y from "yjs";
import { LOCAL_ORIGIN, type BoardDoc } from "../board/boardDoc";
import { Listeners } from "../listeners";
import { isItemId } from "../board/sanitize";
import { newId, type Tool } from "../board/model";
import type { SessionSettings } from "./session";
import { parseToolset } from "./toolset";
import { parseWriting, type WritingPhase } from "./writing";

/**
 * Session settings stored in the board document. Everything read back is untrusted and parsed; what fails to parse
 * counts as not set. These maps are not tracked by the undo manager.
 */
export class SessionDoc {
  private readonly state: Y.Map<unknown>;
  private readonly hiddenMap: Y.Map<unknown>;
  private readonly changes = new Listeners();
  private current?: SessionSettings;
  private readonly onTransaction = (transaction: Y.Transaction): void => {
    const changed = transaction.changed as Map<unknown, unknown>;
    if (!changed.has(this.state) && !changed.has(this.hiddenMap)) return;
    this.current = undefined;
    this.changes.emit();
  };

  constructor(private readonly board: BoardDoc) {
    this.state = board.doc.getMap("session");
    this.hiddenMap = board.doc.getMap("hidden");
    board.doc.on("afterTransaction", this.onTransaction);
  }

  /** The same object until a setting changes. */
  get settings(): SessionSettings {
    this.current ??= this.read();
    return this.current;
  }

  setStart(frameId: string | undefined): void {
    this.board.doc.transact(() => {
      if (frameId === undefined) this.state.delete("start");
      else this.state.set("start", frameId);
    }, LOCAL_ORIGIN);
  }

  setHidden(frameId: string, hidden: boolean): void {
    this.board.doc.transact(() => {
      if (hidden) this.hiddenMap.set(frameId, true);
      else this.hiddenMap.delete(frameId);
    }, LOCAL_ORIGIN);
  }

  /** Reveals every hidden frame. */
  showAll(): void {
    this.board.doc.transact(() => {
      for (const key of [...this.hiddenMap.keys()]) this.hiddenMap.delete(key);
    }, LOCAL_ORIGIN);
  }

  /** While on, guided people cannot unlock locked items. */
  setLayoutLocked(on: boolean): void {
    this.board.doc.transact(() => {
      if (on) this.state.set("layoutLocked", true);
      else this.state.delete("layoutLocked");
    }, LOCAL_ORIGIN);
  }

  /** What guided people may add; `undefined` is everything. */
  setTools(tools: readonly Tool[] | undefined): void {
    this.board.doc.transact(() => {
      if (tools) this.state.set("tools", [...tools]);
      else this.state.delete("tools");
    }, LOCAL_ORIGIN);
  }

  /** Starts a private writing phase, replacing one that is running. `frame` says where people are meant to write. */
  startWriting(frame: string | undefined, now: number): WritingPhase {
    const phase: WritingPhase = { id: newId(), startedAt: now, ...(frame === undefined ? {} : { frame }) };
    this.board.doc.transact(() => this.state.set("writing", phase), LOCAL_ORIGIN);
    return phase;
  }

  endWriting(): void {
    this.board.doc.transact(() => this.state.delete("writing"), LOCAL_ORIGIN);
  }

  onChange(listener: () => void): () => void {
    return this.changes.add(listener);
  }

  destroy(): void {
    this.board.doc.off("afterTransaction", this.onTransaction);
    this.changes.clear();
  }

  private read(): SessionSettings {
    const start = this.state.get("start");
    const tools = parseToolset(this.state.get("tools"));
    const writing = parseWriting(this.state.get("writing"));
    const hidden = new Set<string>();
    for (const [id, value] of this.hiddenMap) if (value === true && isItemId(id)) hidden.add(id);
    return { ...(isItemId(start) ? { start } : {}), hidden, layoutLocked: this.state.get("layoutLocked") === true, ...(tools ? { tools } : {}), ...(writing ? { writing } : {}) };
  }
}
