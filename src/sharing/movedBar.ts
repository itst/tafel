import { loadBoards } from "../board/db";
import { $ } from "../dom";
import { exportBoards } from "../board/io";
import { t, tn } from "../i18n";
import { createToast } from "../ui/toast";
import type { Workspace } from "../board/workspace";

/**
 * Tells someone who opened a relay's old address that it moved to `address`. Browsers keep boards per address, so the
 * bar exports all boards of this browser into one file, to import at the new address. Later hides it until a reload.
 */
export function showMovedBar(workspace: Workspace, address: string): void {
  const bar = $<HTMLElement>("#moved-bar");
  const exportButton = $<HTMLButtonElement>("#moved-export");
  const showToast = createToast($<HTMLElement>("#toast"));
  $<HTMLElement>("#moved-text").textContent = t(
    "Tafel has moved to {address}. The boards in this browser do not move along: export them here, then import the file at the new address.",
    { address: new URL(address).host },
  );
  $<HTMLAnchorElement>("#moved-link").href = address;

  exportButton.addEventListener("click", async () => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    exportButton.disabled = true;
    try {
      await workspace.saveNow();
      const failed = exportBoards(await loadBoards());
      if (failed > 0) showToast(tn(failed, "1 board could not be exported.", "{count} boards could not be exported."));
    } catch (error) {
      console.error("Tafel: exporting all boards failed", error);
      showToast(t("The boards could not be exported. Open each one and export it from the Boards menu."));
    } finally {
      exportButton.disabled = false;
    }
  });
  $<HTMLButtonElement>("#moved-later").addEventListener("click", () => (bar.hidden = true));
  bar.hidden = false;
}
