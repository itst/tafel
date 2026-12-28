import { watchForUpdates } from "./updates";
import type { Workspace } from "../board/workspace";
import { t } from "../i18n";

/** The steps of Reload: `blur` ends any text editing (so the edit is committed), then `save`, then `reload`. */
export type ReloadSteps = { blur: () => void; save: () => Promise<void>; reload: () => void; failed: (error: unknown) => void };

/** Reloads only once the board is saved; if saving fails, reports it and stays, so no edit is lost. */
export async function saveThenReload({ blur, save, reload, failed }: ReloadSteps): Promise<void> {
  blur();
  try {
    await save();
  } catch (error) {
    failed(error);
    return;
  }
  reload();
}

/**
 * Shows the "Tafel was updated" bar when a newer build is live. Reload saves the open board, then reloads; Later hides
 * the bar until yet another build appears. The bar never takes focus, so it cannot interrupt typing.
 */
export function setupUpdateBar(workspace: Workspace): void {
  const bar = document.querySelector<HTMLElement>("#update-bar");
  const reload = bar?.querySelector<HTMLButtonElement>('[data-update="reload"]');
  const later = bar?.querySelector<HTMLButtonElement>('[data-update="later"]');
  const message = bar?.querySelector<HTMLElement>("span");
  if (!bar || !reload || !later || !message) throw new Error("Missing #update-bar");
  let shown: string | undefined;
  let dismissed: string | undefined;

  watchForUpdates((build) => {
    if (build === dismissed) return;
    shown = build;
    bar.hidden = false;
  });

  later.addEventListener("click", () => {
    dismissed = shown;
    bar.hidden = true;
  });

  reload.addEventListener("click", () => {
    reload.disabled = true;
    later.disabled = true;
    void saveThenReload({
      blur: () => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      },
      save: () => workspace.saveNow(),
      reload: () => location.reload(),
      failed: (error) => {
        console.error("Tafel could not save the board before reloading", error);
        message.textContent = t("Tafel could not save this board. Export it before reloading.");
        reload.disabled = false;
        later.disabled = false;
      },
    });
  });
}
