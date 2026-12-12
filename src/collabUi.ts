import { $, setHidden, setText } from "./dom";
import type { Controller } from "./controller";
import { JUMP_MAX_ZOOM } from "./framesPanel";
import { frameBox } from "./model";
import { startFrame } from "./session";
import type { Renderer } from "./render";
import { BOARD_ID } from "../shared/protocol";
import { expiryWarning } from "./expiry";
import { serverConfig, servedByServer, syncAvailable, type ServerConfig, type SyncStatus } from "./sync";
import { SyncError, type Workspace } from "./workspace";

const CURSOR_THROTTLE_MS = 50;

const STATUS_LABELS: Record<SyncStatus, string> = {
  connecting: "Connecting…",
  online: "Live",
  offline: "Offline, retrying…",
  denied: "Access denied",
  missing: "Not found on server",
  limited: "Too many wrong passwords, retrying…",
};

const LIMITED_ERROR = "Too many wrong passwords from your network. Try again in 10 minutes.";

const JOIN_ERRORS: Partial<Record<SyncStatus, string>> = {
  denied: "Wrong password.",
  missing: "This board does not exist on the server.",
  limited: LIMITED_ERROR,
};

const SHARE_ERRORS: Partial<Record<SyncStatus, string>> = {
  denied: "The server rejected the access token.",
  limited: LIMITED_ERROR,
};

const OFFLINE_ERROR = "Could not reach the server.";
const INSECURE_ERROR = "Sharing needs an HTTPS address. Open Tafel via https:// instead of http://.";

const EXPIRY_DATE = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const EXPIRY_CHECK_MS = 60 * 60 * 1000;

const SHARE_AGAIN_HINT =
  "The board gets a new link and this new password. Everyone needs both. The old link stops working, and the board is deleted from the server under its old link.";

const boardFromHash = (): string | null => {
  const id = new URLSearchParams(location.hash.slice(1)).get("board");
  return id && BOARD_ID.test(id) ? id : null;
};

/** Share and join dialogs, connection status, peer list, cursor broadcasting and `#board=` links. */
export function setupCollaboration(workspace: Workspace, controller: Controller, renderer: Renderer): void {
  const shareButton = $<HTMLButtonElement>("#share-button");
  const status = $<HTMLElement>("#sync-status");
  const peerList = $<HTMLElement>("#peers");
  const shareDialog = $<HTMLDialogElement>("#share-dialog");
  const setupForm = $<HTMLFormElement>('#share-dialog [data-step="setup"]');
  const linkForm = $<HTMLFormElement>('#share-dialog [data-step="link"]');
  const joinDialog = $<HTMLDialogElement>("#join-dialog");
  const joinForm = $<HTMLFormElement>("#join-dialog form");
  const joinError = $<HTMLElement>("#join-dialog .error");
  const shareError = $<HTMLElement>('#share-dialog [data-step="setup"] .error');
  const tokenLabel = $<HTMLElement>('#share-dialog [data-step="setup"] [name="token"]').closest("label")!;
  const field = (form: HTMLFormElement, name: string): HTMLInputElement =>
    form.elements.namedItem(name) as HTMLInputElement;

  if (!servedByServer()) {
    shareButton.hidden = true;
    return;
  }

  const noticeBar = $<HTMLElement>("#server-notice");
  const noticeText = $<HTMLElement>("#server-notice-text");
  const expiryLine = $<HTMLElement>("#server-expiry");
  let config: ServerConfig = {};
  /** The operator's notice, on shared boards; with the lines below it the bar shows only while one of them does. */
  const renderNotice = (): void => {
    const notice = workspace.current.keys ? config.notice : undefined;
    setText(noticeText, notice ?? "");
    if (noticeText.title !== (notice ?? "")) noticeText.title = notice ?? "";
    setHidden(noticeText, !notice);
    const deletion = workspace.current.keys ? expiryWarning(workspace.lastServerChange, config.boardRetentionDays, Date.now()) : undefined;
    const warning =
      deletion === undefined
        ? ""
        : `This board will be deleted from the server on ${EXPIRY_DATE.format(deletion)} unless someone changes it. Export it to keep a copy.`;
    setText(expiryLine, warning);
    if (expiryLine.title !== warning) expiryLine.title = warning;
    setHidden(expiryLine, !warning);
    setHidden(noticeBar, [...noticeBar.children].every((line) => (line as HTMLElement).hidden));
  };

  const retention = $<HTMLElement>("#help-retention");
  serverConfig().then(
    (answer) => {
      config = answer;
      const { createTokenRequired, boardRetentionDays, label, notice } = answer;
      for (const paragraph of document.querySelectorAll<HTMLElement>(".operator-notice")) {
        setText(paragraph, notice ?? "");
        setHidden(paragraph, !notice);
      }
      renderNotice();
      tokenLabel.hidden = createTokenRequired === false;
      if (label) {
        $<HTMLElement>("#help-version-label").textContent = label;
        $<HTMLElement>("#help-version").hidden = false;
      }
      if (boardRetentionDays === undefined) return;
      $<HTMLElement>("#help-retention-days").textContent =
        boardRetentionDays === 1 ? "1 day" : `${boardRetentionDays} days`;
      retention.hidden = false;
    },
    (error: unknown) => console.warn("Tafel could not read the server config; showing the token field.", error),
  );

  const blockIfInsecure = (form: HTMLFormElement, error: HTMLElement): void => {
    const blocked = !syncAvailable();
    form.querySelector<HTMLButtonElement>("button.primary")!.disabled = blocked;
    if (!blocked) return;
    error.textContent = INSECURE_ERROR;
    error.hidden = false;
  };

  const showLink = (): void => {
    setupForm.hidden = true;
    linkForm.hidden = false;
    field(linkForm, "link").value = workspace.shareLink;
  };

  const shareHeading = $<HTMLElement>("#share-heading");
  const shareHint = $<HTMLElement>("#share-hint");
  const SHARE_TEXTS = { heading: shareHeading.textContent ?? "", hint: shareHint.textContent ?? "" };
  /** Whether the setup form shares the open board again under a new link, instead of for the first time. */
  let sharingAgain = false;
  const showSetup = (again: boolean): void => {
    sharingAgain = again;
    setText(shareHeading, again ? "Share again with a new password" : SHARE_TEXTS.heading);
    setText(shareHint, again ? SHARE_AGAIN_HINT : SHARE_TEXTS.hint);
    setupForm.hidden = false;
    linkForm.hidden = true;
    setupForm.reset();
    shareError.hidden = true;
    field(setupForm, "name").value = workspace.displayName;
    field(setupForm, "token").value = workspace.createToken;
    blockIfInsecure(setupForm, shareError);
  };

  shareButton.addEventListener("click", () => {
    if (workspace.current.keys) showLink();
    else showSetup(false);
    shareDialog.showModal();
  });
  $<HTMLButtonElement>("#share-dialog [data-share-again]").addEventListener("click", () => showSetup(true));

  setupForm.addEventListener("submit", async (e) => {
    if (e.submitter?.getAttribute("value") !== "share") return;
    e.preventDefault();
    const submit = e.submitter as HTMLButtonElement;
    submit.disabled = true;
    shareError.hidden = true;
    workspace.displayName = field(setupForm, "name").value.trim();
    try {
      const token = tokenLabel.hidden ? "" : field(setupForm, "token").value.trim();
      const password = field(setupForm, "password").value;
      if (sharingAgain && workspace.current.keys) {
        const { oldDeleted } = await workspace.reshare(password, token);
        if (!oldDeleted) controller.notify("This server keeps the old link until it expires.");
      } else {
        await workspace.share(password, token);
      }
      showLink();
    } catch (error) {
      if (!(error instanceof SyncError)) throw error;
      shareError.textContent = SHARE_ERRORS[error.status] ?? OFFLINE_ERROR;
      shareError.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });

  $<HTMLButtonElement>("#share-dialog [data-copy]").addEventListener("click", async (e) => {
    await navigator.clipboard.writeText(workspace.shareLink);
    (e.currentTarget as HTMLButtonElement).textContent = "Copied";
  });
  shareDialog.addEventListener("close", () => {
    $<HTMLButtonElement>("#share-dialog [data-copy]").textContent = "Copy link";
  });

  const syncHash = (): void => {
    const hash = workspace.current.keys ? `#board=${workspace.current.id}` : "";
    if (location.hash !== hash) history.replaceState(null, "", hash || location.pathname + location.search);
  };

  let pendingJoin: string | null = null;
  const openJoinDialog = (id: string): void => {
    pendingJoin = id;
    joinForm.reset();
    joinError.hidden = true;
    field(joinForm, "name").value = workspace.displayName;
    blockIfInsecure(joinForm, joinError);
    joinDialog.showModal();
  };

  joinForm.addEventListener("submit", async (e) => {
    if (e.submitter?.getAttribute("value") !== "join" || !pendingJoin) return;
    e.preventDefault();
    const submit = e.submitter as HTMLButtonElement;
    submit.disabled = true;
    joinError.hidden = true;
    workspace.displayName = field(joinForm, "name").value.trim();
    try {
      await workspace.join(pendingJoin, field(joinForm, "password").value);
      const start = startFrame(workspace.store.items, workspace.settings.settings.start);
      if (start) controller.fitBox(frameBox(start), JUMP_MAX_ZOOM);
      else controller.fitToContent();
      joinDialog.close("joined");
    } catch (error) {
      if (!(error instanceof SyncError)) throw error;
      joinError.textContent = JOIN_ERRORS[error.status] ?? OFFLINE_ERROR;
      joinError.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
  joinDialog.addEventListener("close", () => {
    pendingJoin = null;
    if (joinDialog.returnValue !== "joined") syncHash();
  });

  const handleHash = async (): Promise<void> => {
    const id = boardFromHash();
    if (!id || id === workspace.current.id) return;
    if (workspace.has(id)) await workspace.open(id);
    else openJoinDialog(id);
  };
  window.addEventListener("hashchange", () => void handleHash());

  const render = (): void => {
    const current = workspace.status;
    status.hidden = current === undefined;
    if (current) {
      status.textContent = STATUS_LABELS[current];
      status.title = STATUS_LABELS[current];
      status.dataset.status = current;
    }
    shareButton.textContent = workspace.current.keys ? "Shared" : "Share";
    renderNotice();
    if (!pendingJoin) syncHash();
  };
  workspace.onChange(render);
  setInterval(renderNotice, EXPIRY_CHECK_MS);

  const store = workspace.store;
  let peerSignature = "";
  store.subscribe(() => {
    const signature = store.peers.map((peer) => `${peer.id}:${peer.name}:${peer.color}`).join("|");
    if (signature === peerSignature) return;
    peerSignature = signature;
    peerList.replaceChildren(
      ...store.peers.map((peer) => {
        const chip = document.createElement("span");
        chip.className = "peer";
        chip.textContent = peer.name.slice(0, 1).toUpperCase();
        chip.title = peer.name;
        chip.style.background = peer.color;
        return chip;
      }),
    );
  });

  let lastCursorAt = 0;
  renderer.svg.addEventListener("pointermove", (e) => {
    if (e.timeStamp - lastCursorAt < CURSOR_THROTTLE_MS) return;
    lastCursorAt = e.timeStamp;
    workspace.setCursor(controller.toWorld(e));
  });
  const hideCursor = (): void => workspace.setCursor(undefined);
  renderer.svg.addEventListener("pointerleave", hideCursor);
  document.addEventListener("pointerout", (e) => {
    if (!e.relatedTarget) hideCursor();
  });
  window.addEventListener("blur", hideCursor);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") hideCursor();
  });

  void handleHash();
  render();
}
