import { frameItems } from "../board/frameIndex";
import { frameBox } from "../board/model";
import { sameBox } from "../board/ops";
import type { Workspace } from "../board/workspace";
import type { Controller } from "../canvas/controller";
import { JUMP_MAX_ZOOM, READABLE_ZOOM } from "../canvas/fit";
import { t } from "../i18n";
import { read, write } from "../storage";
import { MAX_CLOCK_SKEW_MS } from "./facilitation";
import { gatherToFollow } from "./gather";
import type { WritingPhase } from "./writing";

const SEEN_GATHERS_PREFIX = "tafel:gathers:";
const MAX_SEEN_GATHERS = 20;
const GATHER_MAX_ZOOM = 4;

export type Following = {
  /** Goes where a moderator gathers everyone now. */
  followGather: () => void;
  /** Goes to the frame `phase` is about. */
  followWriting: (phase: WritingPhase) => void;
};

/** Moves this person's view where a moderator calls, once for each call: this tab keeps a list of those it followed. */
export function setupFollowing(workspace: Workspace, controller: Controller, shared: () => boolean): Following {
  const seenGathersKey = (): string => SEEN_GATHERS_PREFIX + workspace.current.id;
  const seenGathers = (): string[] => {
    try {
      const parsed: unknown = JSON.parse(read(seenGathersKey(), "session") ?? "[]");
      return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
    } catch {
      return [];
    }
  };
  /** Brings a participant to the frame of a writing phase once, as a gather does. */
  const followWriting = (phase: WritingPhase): void => {
    const seen = seenGathers();
    const frame = phase.frame === undefined ? undefined : workspace.store.find(phase.frame);
    if (seen.includes(phase.id) || frame?.kind !== "frame" || controller.isEditingText()) return;
    write(seenGathersKey(), JSON.stringify([...seen, phase.id].slice(-MAX_SEEN_GATHERS)), "session");
    controller.viewport.goToFrame(frame, READABLE_ZOOM);
  };

  /** Moves the view to a moderator's gather once; waits while a label is being edited, so typing is not interrupted. */
  const followGather = (): void => {
    if (!shared() || controller.isEditingText()) return;
    const seen = seenGathers();
    const gather = gatherToFollow(workspace.store.peers, new Set(seen), Date.now(), MAX_CLOCK_SKEW_MS);
    if (!gather) return;
    write(seenGathersKey(), JSON.stringify([...seen, gather.id].slice(-MAX_SEEN_GATHERS)), "session");
    const frame = gather.frame ? frameItems(workspace.store.items).find((item) => sameBox(frameBox(item), gather.box)) : undefined;
    if (frame) controller.viewport.goToFrame(frame, READABLE_ZOOM);
    else if (gather.frame) controller.viewport.fitBox(gather.box, JUMP_MAX_ZOOM, READABLE_ZOOM);
    else controller.viewport.fitBox(gather.box, GATHER_MAX_ZOOM);
    const from = workspace.store.peers.find((peer) => peer.gather?.id === gather.id);
    if (gather.frame) controller.notify(from ? t("{name} brought everyone here", { name: from.name }) : t("A moderator brought everyone here"));
    else controller.notify(from ? t("{name} centered everyone here", { name: from.name }) : t("A moderator centered everyone here"));
  };

  return { followGather, followWriting };
}
