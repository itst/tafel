import { openDraft, type Draft, type DraftRef } from "../../shared/drafts";
import type { BoardInfo } from "./db";

/** A board in this browser that was opened from a draft. */
export type Copy = Pick<BoardInfo, "id" | "updatedAt" | "draft"> & { shared: boolean };
export type Opening = { open: string } | { create: true; replace?: string } | { expired: true };

const revisionOf = (copy: Copy): number => copy.draft?.revision ?? 0;
/** Whether nobody has worked on the copy since it was opened; moving the view and closing the notice are no work. */
const untouched = (copy: Copy): boolean => !copy.shared && copy.updatedAt === copy.draft?.openedAt;

/** Which board a draft link opens, given this browser's copies of it and the draft's revision, if it still exists. */
export function chooseOpening(copies: Copy[], revision: number | undefined): Opening {
  const newest = [...copies].sort((a, b) => revisionOf(b) - revisionOf(a) || b.updatedAt - a.updatedAt);
  if (newest.length > 0 && (revision === undefined || revisionOf(newest[0]) >= revision)) return { open: newest[0].id };
  if (revision === undefined) return { expired: true };
  const replace = newest.find(untouched)?.id;
  return { create: true, ...(replace ? { replace } : {}) };
}

/** Loads a draft from the relay this page comes from. A key that does not open it counts as missing. */
export async function fetchDraft({ id, key }: DraftRef): Promise<Draft | "missing" | "unreachable"> {
  try {
    const response = await fetch(new URL(`drafts/${id}`, location.href), { cache: "no-store" });
    if (response.status === 404) return "missing";
    if (!response.ok) return "unreachable";
    return (await openDraft(new Uint8Array(await response.arrayBuffer()), key)) ?? "missing";
  } catch {
    return "unreachable";
  }
}
