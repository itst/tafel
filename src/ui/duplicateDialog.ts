import { $, setHidden, setText } from "../dom";
import { completed } from "../board/workspace";
import { stickyCounts, type KeptStickies } from "../board/duplicate";
import { t } from "../i18n";
import type { Item } from "../board/model";

/** The open board as the Duplicate dialog reads it, and what it does with the choice. */
export type DuplicateSource = {
  readonly items: Item[];
  readonly concealed: ReadonlySet<string>;
  duplicate(kept: KeptStickies): Promise<void>;
};

/**
 * "Duplicate board…": asks whether the copy keeps the sticky notes, and if not, whether it keeps the locked ones,
 * showing how many there are, since after a session they may be the last group's notes. A board without sticky
 * notes is duplicated without asking. `done` runs once the copy is open. Returns what the menu item does.
 */
export function setupDuplicateDialog(source: DuplicateSource, done: () => void): () => Promise<void> {
  const dialog = $<HTMLDialogElement>("#duplicate-dialog");
  const form = $<HTMLFormElement>("#duplicate-dialog form");
  const everything = form.querySelector<HTMLInputElement>('input[name="stickies"][value="all"]')!;
  const keepLocked = form.querySelector<HTMLInputElement>('input[name="locked"]')!;
  const lockedLabel = $<HTMLElement>("#duplicate-dialog .duplicate-locked");
  let counts = { all: 0, locked: 0 };

  const showLocked = (): void => setHidden(lockedLabel, everything.checked || counts.locked === 0);
  form.addEventListener("change", showLocked);

  const run = async (kept: KeptStickies): Promise<void> => {
    if (await completed(source.duplicate(kept))) done();
  };

  dialog.addEventListener("close", () => {
    if (dialog.returnValue !== "duplicate") return;
    void run(everything.checked ? "all" : keepLocked.checked ? "locked" : "none");
  });

  return async () => {
    counts = stickyCounts(source.items, source.concealed);
    if (counts.all === 0) return run("all");
    setText($<HTMLElement>("#duplicate-without"), t("Without sticky notes ({count})", { count: counts.all }));
    setText($<HTMLElement>("#duplicate-keep-locked"), t("Keep locked sticky notes ({count})", { count: counts.locked }));
    everything.checked = true;
    keepLocked.checked = true;
    showLocked();
    dialog.returnValue = "";
    dialog.showModal();
  };
}
