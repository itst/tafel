import * as Y from "yjs";

/** Origin of changes received from another tab of this browser. */
export const TAB_ORIGIN = Symbol("tab");

const EMPTY_UPDATE_LENGTH = 2;

/** What `doc` has that a document with the state vector `vector` lacks, or `undefined` if nothing. */
export function missingUpdate(doc: Y.Doc, vector: Uint8Array): Uint8Array<ArrayBuffer> | undefined {
  const update = Y.encodeStateAsUpdate(doc, vector) as Uint8Array<ArrayBuffer>;
  return update.length > EMPTY_UPDATE_LENGTH ? update : undefined;
}

type TabMessage = { type: "hello"; state: Uint8Array; vector: Uint8Array } | { type: "update"; update: Uint8Array };

/**
 * Keeps one board's Yjs document in step with the same board open in other tabs of this browser, so tabs
 * never overwrite each other's edits. On opening, a tab sends its state and asks the others for what it lacks.
 */
export class TabSync {
  private readonly channel: BroadcastChannel;

  constructor(
    boardId: string,
    private readonly doc: Y.Doc,
  ) {
    this.channel = new BroadcastChannel(`tafel:board:${boardId}`);
    this.channel.onmessage = (event: MessageEvent<TabMessage>) => this.receive(event.data);
    doc.on("update", this.onUpdate);
    this.post({ type: "hello", state: Y.encodeStateAsUpdate(doc), vector: Y.encodeStateVector(doc) });
  }

  destroy(): void {
    this.doc.off("update", this.onUpdate);
    this.channel.close();
  }

  private receive(message: TabMessage): void {
    if (message.type === "update") {
      Y.applyUpdate(this.doc, message.update, TAB_ORIGIN);
      return;
    }
    Y.applyUpdate(this.doc, message.state, TAB_ORIGIN);
    const missing = missingUpdate(this.doc, message.vector);
    if (missing) this.post({ type: "update", update: missing });
  }

  private onUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin !== TAB_ORIGIN) this.post({ type: "update", update });
  };

  private post(message: TabMessage): void {
    this.channel.postMessage(message);
  }
}
