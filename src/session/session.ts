import { firstFrame } from "../board/frameIndex";
import type { WritingPhase } from "./writing";
import type { FrameItem, Item, Tool } from "../board/model";

/** What a moderator has set for a shared board. Kept by the interface for guided people, not enforced. */
export type SessionSettings = {
  start?: string;
  hidden: ReadonlySet<string>;
  layoutLocked: boolean;
  tools?: ReadonlySet<Tool>;
  writing?: WritingPhase;
};

/** Someone on a shared board who is not moderating; only they are affected by session settings. */
export const isGuided = (shared: boolean, moderating: boolean): boolean => shared && !moderating;

/** The frame a shared board opens on, if `start` still names one. */
export function startFrame(items: Item[], start: string | undefined): FrameItem | undefined {
  if (start === undefined) return undefined;
  const item = items.find((candidate) => candidate.id === start);
  return item?.kind === "frame" ? item : undefined;
}

/** The frame people see first when they join: the one a moderator chose in the Frames panel, else the board's first. */
export const arrivalFrame = (items: Item[], start: string | undefined): FrameItem | undefined => startFrame(items, start) ?? firstFrame(items);
