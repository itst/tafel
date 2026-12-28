import { setupBoardLinks } from "./boardLinks";
import type { Controller } from "../canvas/controller";
import { $, setText } from "../dom";
import { t } from "../i18n";
import { showMovedBar } from "./movedBar";
import { setupOwnCursor, setupPeerChips } from "./presence";
import { offerRelayFonts } from "./relayFonts";
import type { Renderer } from "../canvas/render";
import { setupServerNotices, showServerDetails } from "./serverNotices";
import { setupShareDialog } from "./shareDialog";
import { serverConfig, servedByServer, type SyncStatus } from "./sync";
import { sharedAgainOnly } from "./syncStatus";
import type { Workspace } from "../board/workspace";

const STATUS_LABELS: Record<SyncStatus, string> = {
  connecting: t("Connecting…"),
  online: t("Live"),
  offline: t("Offline, retrying…"),
  denied: t("Access denied"),
  missing: t("Not found on server"),
  limited: t("Too many wrong passwords, retrying…"),
  full: t("Server is full, retrying…"),
};

/** Connects the parts of sharing, and draws the Share button and the connection status. Only on pages a relay serves. */
export function setupCollaboration(workspace: Workspace, controller: Controller, renderer: Renderer): void {
  const shareButton = $<HTMLButtonElement>("#share-button");
  const shareLabel = $<HTMLElement>("#share-label");
  const status = $<HTMLElement>("#sync-status");

  if (!servedByServer()) {
    shareButton.hidden = true;
    return;
  }

  const shareDialog = setupShareDialog(workspace);
  shareButton.addEventListener("click", shareDialog.open);
  const notices = setupServerNotices(workspace, shareDialog);
  const links = setupBoardLinks(workspace, controller);
  setupPeerChips(workspace);
  setupOwnCursor(workspace, controller, renderer);

  serverConfig().then(
    (config) => {
      offerRelayFonts(config.fonts ?? [], config.handwriting);
      if (config.movedTo) showMovedBar(workspace, config.movedTo);
      showServerDetails(config);
      notices.configure(config);
      shareDialog.setTokenNeeded(config.createTokenRequired !== false);
    },
    (error: unknown) => console.warn("Tafel could not read the server config; showing the token field.", error),
  );

  const render = (): void => {
    const current = workspace.status;
    status.hidden = current === undefined;
    if (current) {
      status.textContent = STATUS_LABELS[current];
      status.title = STATUS_LABELS[current];
      status.dataset.status = current;
    }
    const again = sharedAgainOnly(current);
    const shared = !again && workspace.current.keys !== undefined;
    const label = again ? t("Share again") : shared ? t("Shared") : t("Share");
    setText(shareLabel, label);
    shareButton.setAttribute("aria-label", label);
    shareButton.classList.toggle("shared", shared);
    notices.render();
    links.sync();
  };
  workspace.onChange(render);
  void links.handle();
  render();
}
