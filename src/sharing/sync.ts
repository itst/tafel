import * as Y from "yjs";
import { applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates, type Awareness } from "y-protocols/awareness";
import { FONT_FILE, FONT_STYLES, MAX_MESSAGE_BYTES, MAX_NOTICE, parseVersion, webAddress, type ClientMessage, type Entry, type ServedFont, type ServerMessage, type Version } from "../../shared/protocol";
import { fromBase64, toBase64 } from "../base64";
import { decrypt, encrypt, type BoardKeys } from "./crypto";

export type SyncStatus = "connecting" | "online" | "offline" | "denied" | "missing" | "limited" | "full";

/** Settles once: resolves on the first successful handshake, rejects with the status of the first failure. */
type Handshake = { resolve: () => void; reject: (status: SyncStatus) => void };


const REMOTE_ORIGIN = Symbol("remote");
const COMPACT_AFTER_ENTRIES = 200;
const MAX_LOG_ENTRIES = 10_000;
const SEND_DELAY_MS = 100;
const CHANGE_NEWS_MS = 60_000;
const DELETE_TIMEOUT_MS = 5000;
const MIN_RETRY_MS = 1000;
const MAX_RETRY_MS = 30_000;

export const servedByServer = (): boolean => location.protocol === "http:" || location.protocol === "https:";

/** Encryption needs a secure context: HTTPS, or HTTP on localhost. */
export const syncAvailable = (): boolean => servedByServer() && window.isSecureContext;

/** What the relay reports about itself, including the live `Version`; a field is absent when the server does not say. */
export type ServerConfig = Version & { createTokenRequired?: boolean; boardRetentionDays?: number; notice?: string; movedTo?: string; privacyUrl?: string; fonts?: ServedFont[]; handwriting?: ServedFont };

/** `value` as a font with only its well-formed files, or nothing without a name or a regular style. */
function parseFont(value: unknown): ServedFont[] {
  if (typeof value !== "object" || value === null) return [];
  const font = value as Record<string, unknown>;
  if (typeof font.name !== "string" || font.name === "") return [];
  const files = FONT_STYLES.filter((style) => typeof font[style] === "string" && FONT_FILE.test(font[style])).map((style) => [style, font[style]]);
  const parsed = { name: font.name, ...Object.fromEntries(files) } as ServedFont;
  return parsed.regular ? [parsed] : [];
}

/** Keeps only the well-formed fields of a `/config` answer. */
export function parseServerConfig(value: unknown): ServerConfig {
  if (typeof value !== "object" || value === null) return {};
  const { createTokenRequired, boardRetentionDays: days, notice, movedTo, privacyUrl, fonts, handwriting } = value as Record<string, unknown>;
  const noticeText = typeof notice === "string" ? notice.trim().slice(0, MAX_NOTICE) : "";
  const newAddress = webAddress(movedTo);
  const policyAddress = webAddress(privacyUrl);
  const [parsedHandwriting] = parseFont(handwriting);
  const parsedFonts = Array.isArray(fonts) ? fonts.flatMap(parseFont) : [];
  return {
    ...(parsedFonts.length > 0 ? { fonts: parsedFonts } : {}),
    ...(parsedHandwriting ? { handwriting: parsedHandwriting } : {}),
    ...(noticeText ? { notice: noticeText } : {}),
    ...(newAddress ? { movedTo: newAddress } : {}),
    ...(policyAddress ? { privacyUrl: policyAddress } : {}),
    ...(typeof createTokenRequired === "boolean" ? { createTokenRequired } : {}),
    ...(typeof days === "number" && Number.isInteger(days) && days > 0 ? { boardRetentionDays: days } : {}),
    ...parseVersion(value),
  };
}

export async function serverConfig(): Promise<ServerConfig> {
  const response = await fetch(new URL("config", location.href), { cache: "no-store" });
  return response.ok ? parseServerConfig(await response.json()) : {};
}

/** The log since its first entry (the latest snapshot): number of entries, and bytes of all entries after the first. */
export type LogSize = { entries: number; bytes: number };

/**
 * Whether to replace the log with a snapshot of `snapshotBytes`: only past 200 entries, and only once the log
 * outweighs the snapshot (so uploading big boards stays rare), or once it gets very long.
 */
export const shouldCompact = (log: LogSize, snapshotBytes: number): boolean =>
  log.entries > COMPACT_AFTER_ENTRIES && (log.bytes >= snapshotBytes || log.entries > MAX_LOG_ENTRIES);

/** One client per board compacts: the one with the lowest Yjs client id among those present. */
export const isCompactor = (self: number, present: Iterable<number>): boolean =>
  [...present].every((id) => id >= self);

/** Length of the base64 text for `bytes` bytes of AES-GCM output (12-byte IV and 16-byte tag included). */
const base64Length = (bytes: number): number => Math.ceil((bytes + 28) / 3) * 4;

/** Room for the JSON around `data` in a `compact` message. */
const MESSAGE_ENVELOPE_BYTES = 100;

function syncUrl(): string {
  const url = new URL("sync", location.href);
  url.protocol = location.protocol === "https:" ? "wss:" : "ws:";
  url.hash = "";
  return url.href;
}

/**
 * Keeps a Yjs document and its awareness in sync with the Tafel relay.
 * Everything sent is AES-GCM encrypted; the server only stores and forwards opaque blobs.
 * With a `createToken` (empty if the server needs none) the board is created on the server if it is missing, but only
 * until the first successful login: a board the server deleted later must not come back by reconnecting.
 * `ready` settles once the relay let this client in and confirmed what the client had to add, e.g. the whole board
 * when it is shared: until then the link would lead to an empty board.
 * When the relay answers `full`, a change was not stored: the client keeps it, compacts the log if that is its job
 * (the snapshot carries the change and makes room), disconnects and logs in again later, which sends what is missing.
 */
export class SyncClient {
  readonly ready: Promise<void>;
  /** When the relay last stored a change to the board, as far as this client knows; decides when the board expires. */
  lastChange?: number;
  private currentStatus: SyncStatus = "connecting";
  private socket?: WebSocket;
  private queue: Promise<void> = Promise.resolve();
  private lastSeq = 0;
  private log: LogSize = { entries: 0, bytes: 0 };
  private nextCompactCheck = COMPACT_AFTER_ENTRIES;
  private outbox: Uint8Array[] = [];
  private outboxTimer?: ReturnType<typeof setTimeout>;
  /** While holding: the local changes kept back, to be sent as one update on release. */
  private held?: Uint8Array[];
  /** The relay's log holds an entry this client could not read; the next compaction removes it. */
  private damaged = false;
  private retryMs = MIN_RETRY_MS;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private closed = false;
  private settle?: Handshake;
  /** Answers a pending `deleteBoard`. */
  private deletion?: (deleted: boolean) => void;
  private pendingFlush?: { id: string; done: (stored: boolean) => void };

  constructor(
    private readonly boardId: string,
    private readonly doc: Y.Doc,
    private readonly awareness: Awareness,
    private readonly keys: BoardKeys,
    private createToken: string | undefined,
    private readonly onStatus: (status: SyncStatus) => void,
    /** While this answers true, local board changes are kept back (see `holdChanged`). Presence is always sent. */
    private readonly shouldHold: () => boolean = () => false,
  ) {
    this.ready = new Promise((resolve, reject) => (this.settle = { resolve, reject }));
    this.ready.catch(() => undefined);
    doc.on("update", this.onDocUpdate);
    awareness.on("update", this.onAwarenessUpdate);
    this.connect();
  }

  /**
   * Aligns with `shouldHold()`; call it whenever its answer may have changed. A hold that begins sends what is
   * waiting and keeps back everything after it; a hold that ends sends all of that as one update. Changes from
   * others keep arriving. Yjs applies one client's changes in order, so it is all or nothing.
   */
  holdChanged(): void {
    const hold = this.shouldHold();
    if (hold === (this.held !== undefined)) return;
    if (hold) {
      this.flushOutbox();
      this.held = [];
      return;
    }
    const held = this.held ?? [];
    this.held = undefined;
    if (this.currentStatus !== "online") return;
    if (held.length > 0) this.enqueue(() => this.sendUpdate(Y.mergeUpdates(held) as Uint8Array<ArrayBuffer>));
    this.enqueue(() => this.compactIfDue());
  }

  /**
   * Asks the relay to delete the board for everyone, for good. True only once the relay confirms deletion; false
   * after 5 s without confirmation, or when there is no connection.
   */
  deleteBoard(): Promise<boolean> {
    if (this.closed || this.currentStatus !== "online" || this.deletion) return Promise.resolve(false);
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.deletion?.(false), DELETE_TIMEOUT_MS);
      this.deletion = (deleted) => {
        clearTimeout(timer);
        this.deletion = undefined;
        resolve(deleted);
      };
      this.send({ t: "delete" });
    });
  }

  /** Waits until the relay has written the updates queued before this call. */
  flush(): Promise<boolean> {
    if (this.closed || this.currentStatus !== "online" || this.shouldHold() || this.pendingFlush) return Promise.resolve(false);
    this.flushOutbox();
    const id = crypto.randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.pendingFlush?.done(false), DELETE_TIMEOUT_MS);
      this.pendingFlush = { id, done: (stored) => {
        clearTimeout(timer);
        this.pendingFlush = undefined;
        resolve(stored);
      } };
      this.enqueue(() => this.send({ t: "flush", id }));
    });
  }

  get status(): SyncStatus {
    return this.currentStatus;
  }

  /**
   * Stops syncing. Changes still waiting to go out are sent first, so the others get the last 100 ms of work too;
   * what a hold keeps back stays back. Nothing more is taken from the relay, so a `ready` still waiting for it rejects.
   */
  destroy(): void {
    this.closed = true;
    clearTimeout(this.retryTimer);
    this.doc.off("update", this.onDocUpdate);
    this.awareness.off("update", this.onAwarenessUpdate);
    const socket = this.socket;
    if (socket) socket.onmessage = null;
    this.flushOutbox();
    this.enqueue(() => socket?.close());
    this.settle?.reject("offline");
    this.settle = undefined;
  }

  private connect(): void {
    this.setStatus("connecting");
    const socket = new WebSocket(syncUrl());
    this.socket = socket;
    socket.onopen = () =>
      this.send({
        t: "hello",
        board: this.boardId,
        verifier: toBase64(this.keys.verifier),
        client: this.doc.clientID,
        create: this.createToken !== undefined,
        token: this.createToken,
      });
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data as string) as ServerMessage;
      this.enqueue(() => this.handle(message));
    };
    socket.onclose = () => this.enqueue(() => this.onClose(socket));
  }

  private onClose(socket: WebSocket): void {
    if (socket !== this.socket) return;
    this.pendingFlush?.done(false);
    this.deletion?.(false);
    const remote = [...this.awareness.getStates().keys()].filter((id) => id !== this.doc.clientID);
    removeAwarenessStates(this.awareness, remote, REMOTE_ORIGIN);
    if (this.closed) return;
    if (this.currentStatus !== "limited" && this.currentStatus !== "full") this.setStatus("offline");
    this.settle?.reject("offline");
    this.settle = undefined;
    this.retryTimer = setTimeout(() => this.connect(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS);
  }

  private async handle(message: ServerMessage): Promise<void> {
    switch (message.t) {
      case "welcome":
        this.lastChange = typeof message.lastChange === "number" && Number.isFinite(message.lastChange) ? message.lastChange : undefined;
        await this.onWelcome(message.entries, message.awareness);
        break;
      case "update":
        this.noteChange();
        if (!this.applyTo(this.doc, await this.read(message.data))) this.damaged = true;
        this.log.bytes += message.data.length;
        this.track(message.seq);
        if (this.damaged) await this.compactIfDue();
        break;
      case "ack":
        this.confirmed();
        this.track(message.seq);
        break;
      case "awareness":
        this.applyPresence(await this.read(message.data));
        break;
      case "leave":
        removeAwarenessStates(this.awareness, [message.client], REMOTE_ORIGIN);
        break;
      case "limited":
        this.retryMs = MAX_RETRY_MS;
        this.setStatus("limited");
        this.settle?.reject("limited");
        this.settle = undefined;
        break;
      case "full":
        this.pendingFlush?.done(false);
        if (this.log.entries > 1) await this.compactIfDue(true);
        this.retryMs = MAX_RETRY_MS;
        this.setStatus("full");
        this.settle?.reject("full");
        this.settle = undefined;
        this.socket?.close();
        break;
      case "flushed":
        if (this.pendingFlush?.id === message.id) this.pendingFlush.done(true);
        break;
      case "deleted":
        this.closed = true;
        this.setStatus("missing");
        this.deletion?.(true);
        this.socket?.close();
        break;
      case "denied":
      case "missing":
        this.closed = true;
        this.deletion?.(false);
        this.pendingFlush?.done(false);
        this.setStatus(message.t);
        this.settle?.reject(message.t);
        this.settle = undefined;
        this.socket?.close();
        break;
    }
  }

  /**
   * Takes over the server's state and sends back what it lacks. Deletions are compared too: Yjs adds all of them to
   * every update, so without that each visit would store one and the board would never count as inactive.
   * An entry that cannot be read is skipped, so one broken entry never locks everyone out of the board.
   */
  private async onWelcome(entries: Entry[], awareness: string[]): Promise<void> {
    this.createToken = undefined;
    const updates = await Promise.all(entries.map((entry) => this.read(entry.data)));
    const peers = await Promise.all(awareness.map((data) => this.read(data)));
    const server = new Y.Doc();
    this.damaged = updates.map((update) => this.applyTo(server, update)).includes(false);
    Y.applyUpdate(this.doc, Y.encodeStateAsUpdate(server), REMOTE_ORIGIN);
    const missing = Y.equalSnapshots(Y.snapshot(this.doc), Y.snapshot(server))
      ? undefined
      : (Y.encodeStateAsUpdate(this.doc, Y.encodeStateVector(server)) as Uint8Array<ArrayBuffer>);
    server.destroy();
    for (const peer of peers) this.applyPresence(peer);
    this.lastSeq = entries.reduce((max, entry) => Math.max(max, entry.seq), 0);
    this.log = { entries: entries.length, bytes: entries.slice(1).reduce((sum, entry) => sum + entry.data.length, 0) };
    this.nextCompactCheck = COMPACT_AFTER_ENTRIES;
    this.outbox = [];
    this.retryMs = MIN_RETRY_MS;
    this.setStatus("online");
    this.held = this.shouldHold() ? (missing ? [missing] : []) : undefined;
    if (!missing || this.held) this.confirmed();
    if (missing && !this.held) await this.sendUpdate(missing);
    await this.sendSealed("awareness", encodeAwarenessUpdate(this.awareness, [this.doc.clientID]) as Uint8Array<ArrayBuffer>);
    await this.compactIfDue();
  }

  /** The relay has everything this client had to add on login. The first ack is for that, as the relay answers in order. */
  private confirmed(): void {
    this.settle?.resolve();
    this.settle = undefined;
  }

  private track(seq: number): void {
    this.lastSeq = Math.max(this.lastSeq, seq);
    this.log.entries += 1;
    if (this.log.entries > this.nextCompactCheck) this.enqueue(() => this.compactIfDue());
  }

  /**
   * Compacts when this client is the board's compactor and `shouldCompact` agrees; otherwise checks again 200 entries
   * later. With `now`, as for a damaged log or one the relay has no more room for, it compacts at once, whatever the
   * log's size. Never while holding: the snapshot would carry what is kept back.
   */
  private async compactIfDue(now = this.damaged): Promise<void> {
    if (this.held !== undefined || this.currentStatus !== "online") return;
    if (!now && this.log.entries <= this.nextCompactCheck) return;
    this.nextCompactCheck = this.log.entries + COMPACT_AFTER_ENTRIES;
    if (!isCompactor(this.doc.clientID, this.awareness.getStates().keys())) return;
    const state = Y.encodeStateAsUpdate(this.doc) as Uint8Array<ArrayBuffer>;
    const snapshotBytes = base64Length(state.length);
    if (snapshotBytes + MESSAGE_ENVELOPE_BYTES > MAX_MESSAGE_BYTES) return;
    if (!now && !shouldCompact(this.log, snapshotBytes)) return;
    const data = toBase64(await encrypt(this.keys.key, state));
    this.send({ t: "compact", upTo: this.lastSeq, data });
    this.damaged = false;
    this.log = { entries: 1, bytes: 0 };
    this.nextCompactCheck = COMPACT_AFTER_ENTRIES;
  }

  /** Local changes are collected for up to 100 ms and sent as one merged update, so a drag is a few log entries, not hundreds. */
  private onDocUpdate = (update: Uint8Array, origin: unknown): void => {
    if (origin === REMOTE_ORIGIN || this.currentStatus !== "online") return;
    this.holdChanged();
    if (this.held) {
      this.held.push(update);
      return;
    }
    this.outbox.push(update);
    this.outboxTimer ??= setTimeout(() => this.flushOutbox(), SEND_DELAY_MS);
  };

  private flushOutbox(): void {
    clearTimeout(this.outboxTimer);
    this.outboxTimer = undefined;
    const updates = this.outbox;
    this.outbox = [];
    if (updates.length > 0) this.enqueue(() => this.sendUpdate(Y.mergeUpdates(updates) as Uint8Array<ArrayBuffer>));
  }

  private onAwarenessUpdate = (
    changes: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown,
  ): void => {
    if (origin !== "local" || this.currentStatus !== "online") return;
    const clients = [...changes.added, ...changes.updated, ...changes.removed];
    this.enqueue(() => this.sendSealed("awareness", encodeAwarenessUpdate(this.awareness, clients) as Uint8Array<ArrayBuffer>));
  };

  /** The board changed just now. Says so through `onStatus` when that is news, so an expiry warning goes away. */
  private noteChange(): void {
    const before = this.lastChange;
    this.lastChange = Date.now();
    if (before === undefined || this.lastChange - before > CHANGE_NEWS_MS) this.onStatus(this.currentStatus);
  }

  private async sendUpdate(update: Uint8Array<ArrayBuffer>): Promise<void> {
    this.noteChange();
    this.log.bytes += await this.sendSealed("update", update);
  }

  /** Sends `payload` encrypted and returns the size of the encoded data. */
  private async sendSealed(type: "update" | "awareness", payload: Uint8Array<ArrayBuffer>): Promise<number> {
    const data = toBase64(await encrypt(this.keys.key, payload));
    this.send({ t: type, data });
    return data.length;
  }

  /** The decrypted content of `data`, or nothing when it is not something this board's key encrypted. */
  private async read(data: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
    try {
      return await decrypt(this.keys.key, fromBase64(data));
    } catch (error) {
      console.warn("Tafel skipped data from the server that it could not decrypt", error);
      return undefined;
    }
  }

  /** Applies a remote update; false when there is none or Yjs cannot read it. */
  private applyTo(doc: Y.Doc, update: Uint8Array | undefined): boolean {
    if (!update) return false;
    try {
      Y.applyUpdate(doc, update, REMOTE_ORIGIN);
      return true;
    } catch (error) {
      console.warn("Tafel skipped an update from the server that it could not apply", error);
      return false;
    }
  }

  private applyPresence(update: Uint8Array | undefined): void {
    if (!update) return;
    try {
      applyAwarenessUpdate(this.awareness, update, REMOTE_ORIGIN);
    } catch (error) {
      console.warn("Tafel skipped presence from the server that it could not apply", error);
    }
  }

  private send(message: ClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private enqueue(task: () => Promise<unknown> | void): void {
    this.queue = this.queue.then(async () => void (await task())).catch((error: unknown) => {
      console.error("Tafel sync error", error);
      this.socket?.close();
    });
  }

  private setStatus(status: SyncStatus): void {
    if (status !== "online") {
      clearTimeout(this.outboxTimer);
      this.outboxTimer = undefined;
      this.outbox = [];
    }
    this.currentStatus = status;
    this.onStatus(status);
  }
}
