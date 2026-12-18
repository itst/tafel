import { mkdir, readdir, readFile, rename, rm, stat, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { draftHash, newDraftRef, openDraft, parseDraftLink, sealDraft, type Draft, type DraftRef } from "../shared/drafts.ts";
import { BOARD_ID } from "../shared/protocol.ts";
import { changeBoard, type Changes, type CheckedBoard, type CheckResult } from "./boardChecks.ts";

const HOUR_MS = 60 * 60 * 1000;
export const DRAFT_LIFETIME_MS = 24 * HOUR_MS;
const MAX_DRAFTS = 1000;
const MAX_DRAFTS_PER_HOUR = 300;

export type DraftStore = {
  create(board: CheckedBoard): Promise<DraftRef | "full">;
  /** Undefined for a draft that does not exist, has expired or has another key. */
  read(ref: DraftRef): Promise<Draft | undefined>;
  change(ref: DraftRef, changes: Changes): Promise<CheckResult | "missing" | "full">;
  /** The encrypted draft, for the page that has its key. */
  sealed(id: string): Promise<Uint8Array<ArrayBuffer> | undefined>;
  /** Deletes expired drafts. */
  prune(): Promise<void>;
};

type Options = {
  dir: string;
  hasRoom: () => boolean;
  maxDrafts?: number;
  maxPerHour?: number;
  lifetimeMs?: number;
  now?: () => number;
};

/**
 * Drafts in `dir`, one file each, named by id and holding only encrypted data; the modification time is the last
 * change. Keys are never written. Changes to one draft run one after another.
 */
export async function openDraftStore({
  dir,
  hasRoom,
  maxDrafts = MAX_DRAFTS,
  maxPerHour = MAX_DRAFTS_PER_HOUR,
  lifetimeMs = DRAFT_LIFETIME_MS,
  now = Date.now,
}: Options): Promise<DraftStore> {
  await mkdir(dir, { recursive: true });
  const lastChange = new Map<string, number>();
  const running = new Map<string, Promise<unknown>>();
  let createdAt: number[] = [];
  for (const file of await readdir(dir)) {
    if (BOARD_ID.test(file)) lastChange.set(file, (await stat(join(dir, file))).mtimeMs);
    else if (file.endsWith(".tmp")) await rm(join(dir, file), { force: true });
  }

  const exists = (id: string): boolean => (lastChange.get(id) ?? -Infinity) > now() - lifetimeMs;

  async function store(ref: DraftRef, draft: Draft): Promise<void> {
    const path = join(dir, ref.id);
    const time = now();
    await writeFile(`${path}.tmp`, await sealDraft(draft, ref.key));
    await utimes(`${path}.tmp`, time / 1000, time / 1000);
    await rename(`${path}.tmp`, path);
    lastChange.set(ref.id, time);
  }

  function inTurn<T>(id: string, task: () => Promise<T>): Promise<T> {
    const turn = (running.get(id) ?? Promise.resolve()).then(task, task);
    running.set(id, turn);
    const done = (): void => {
      if (running.get(id) === turn) running.delete(id);
    };
    turn.then(done, done);
    return turn;
  }

  async function sealed(id: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
    if (!exists(id)) return undefined;
    return readFile(join(dir, id)).then((content) => new Uint8Array(content), () => undefined);
  }

  async function read(ref: DraftRef): Promise<Draft | undefined> {
    const content = parseDraftLink(draftHash(ref)) && (await sealed(ref.id));
    return content && openDraft(content, ref.key);
  }

  async function prune(): Promise<void> {
    for (const id of [...lastChange.keys()].filter((one) => !exists(one))) {
      await inTurn(id, async () => {
        if (exists(id)) return;
        await rm(join(dir, id), { force: true });
        lastChange.delete(id);
      });
    }
  }

  return {
    sealed,
    read,
    prune,
    async create(board) {
      createdAt = createdAt.filter((time) => time > now() - HOUR_MS);
      if (lastChange.size >= maxDrafts) await prune();
      if (!hasRoom() || lastChange.size >= maxDrafts || createdAt.length >= maxPerHour) return "full";
      const ref = newDraftRef();
      const time = now();
      lastChange.set(ref.id, time);
      createdAt.push(time);
      try {
        await store(ref, { format: "tafel", version: 1, ...board, revision: 1 });
      } catch (error) {
        lastChange.delete(ref.id);
        throw error;
      }
      return ref;
    },
    change: (ref, changes) =>
      inTurn(ref.id, async () => {
        const draft = await read(ref);
        if (!draft) return "missing";
        const result = changeBoard(draft, changes);
        if ("errors" in result) return result;
        if (!hasRoom()) return "full";
        await store(ref, { ...draft, ...result.board, revision: draft.revision + 1 });
        return result;
      }),
  };
}
