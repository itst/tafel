import { $, setHidden, setText } from "./dom";
import type { Controller } from "./controller";
import { setupBoardLinks } from "./boardLinks";
import { frameTitle } from "./frameIndex";
import { arrivalFrame } from "./session";
import type { Renderer } from "./render";
import { blockIfInsecure, concealPasswords, field, LIMITED_ERROR, OFFLINE_ERROR, READ_FAILED, SAVE_FAILED, setupShowPassword } from "./passwordForm";
import { offerRelayFonts } from "./relayFonts";
import { serverConfig, servedByServer, type SyncStatus } from "./sync";
import { MIN_PASSWORD_LENGTH } from "./crypto";
import { showMovedBar } from "./movedBar";
import { setupOwnCursor, setupPeerChips } from "./presence";
import { setupServerNotices, showServerDetails } from "./serverNotices";
import { sharedAgainOnly } from "./syncStatus";
import { ReadError, SaveError, SyncError, WeakPasswordError, type Workspace } from "./workspace";
import { language, t } from "./i18n";
import { generatePhrase, wordList } from "./passphrase";

const STATUS_LABELS: Record<SyncStatus, string> = {
  connecting: t("Connecting…"),
  online: t("Live"),
  offline: t("Offline, retrying…"),
  denied: t("Access denied"),
  missing: t("Not found on server"),
  limited: t("Too many wrong passwords, retrying…"),
  full: t("Server is full, retrying…"),
};

const SHARE_ERRORS: Partial<Record<SyncStatus, string>> = {
  denied: t("The server rejected the access token."),
  full: t("The server cannot take a new board right now. Try again later, or export the board to share it as a file."),
  limited: LIMITED_ERROR,
};

const WEAK_PASSWORD_ERROR = t("The password needs at least {count} characters.", { count: MIN_PASSWORD_LENGTH });
const SHARE_AGAIN_HINT =
  t("The board gets a new link and this new password. Everyone needs both. The old link stops working, and the board is deleted from the server under its old link.");

const DEAD_LINK_HINT = t("The board gets a new link and this new password. Everyone needs both.");

/** Sharing: the share dialog, the connection status, and what is set up from its own module. Only on pages a relay serves. */
export function setupCollaboration(workspace: Workspace, controller: Controller, renderer: Renderer): void {
  const shareButton = $<HTMLButtonElement>("#share-button");
  const shareLabel = $<HTMLElement>("#share-label");
  const status = $<HTMLElement>("#sync-status");
  const shareDialog = $<HTMLDialogElement>("#share-dialog");
  const setupForm = $<HTMLFormElement>('#share-dialog [data-step="setup"]');
  const linkForm = $<HTMLFormElement>('#share-dialog [data-step="link"]');
  const shareError = $<HTMLElement>('#share-dialog [data-step="setup"] .error');
  const tokenLabel = $<HTMLElement>('#share-dialog [data-step="setup"] [name="token"]').closest("label")!;
  if (!servedByServer()) {
    shareButton.hidden = true;
    return;
  }

  setupShowPassword(setupForm);

  const notices = setupServerNotices(workspace, { open: () => shareButton.click(), openAgain: () => openShareAgain() });
  serverConfig().then(
    (config) => {
      offerRelayFonts(config.fonts ?? [], config.handwriting);
      if (config.movedTo) showMovedBar(workspace, config.movedTo);
      showServerDetails(config);
      notices.configure(config);
      tokenLabel.hidden = config.createTokenRequired === false;
    },
    (error: unknown) => console.warn("Tafel could not read the server config; showing the token field.", error),
  );

  const arrivalHint = $<HTMLElement>("#share-arrival");
  const shareUnsaved = $<HTMLElement>("#share-unsaved");
  const deletionUnconfirmed = $<HTMLElement>("#share-deletion-unconfirmed");
  const sharedPasswordParts = [...linkForm.querySelectorAll<HTMLElement>("[data-shared-password]")];
  const passwordSetParts = [...linkForm.querySelectorAll<HTMLElement>("[data-password-set]")];
  const copyPasswordButton = $<HTMLButtonElement>("#share-dialog [data-copy-password]");
  const copyLinkButton = $<HTMLButtonElement>("#share-dialog [data-copy]");
  /**
   * Shows the link; `stored` is false when this browser could not store that the board is shared. `password` is the one
   * the keys were just derived from: shown once, right after sharing, since the browser keeps only the keys.
   */
  const showLink = (stored = true, oldDeletionUnconfirmed = false, password = ""): void => {
    setupForm.hidden = true;
    linkForm.hidden = false;
    shareUnsaved.hidden = stored;
    deletionUnconfirmed.hidden = !oldDeletionUnconfirmed;
    field(linkForm, "link").value = workspace.shareLink;
    field(linkForm, "shared-password").value = password;
    for (const part of sharedPasswordParts) part.hidden = !password;
    for (const part of passwordSetParts) part.hidden = !!password;
    const frame = arrivalFrame(workspace.store.items, workspace.facilitation.settings.settings.start);
    setText(arrivalHint, frame ? t("People who join arrive at the frame “{frame}”. To choose another, moderate, go to it in the Frames panel and press the arrow next to it.", { frame: frameTitle(frame) }) : "");
    setHidden(arrivalHint, !frame);
  };

  const shareHeading = $<HTMLElement>("#share-heading");
  const shareHint = $<HTMLElement>("#share-hint");
  const SHARE_TEXTS = { heading: shareHeading.textContent ?? "", hint: shareHint.textContent ?? "" };
  /** Whether the setup form shares the open board again under a new link, instead of for the first time. */
  let sharingAgain = false;
  const passwordInput = field(setupForm, "password");
  const showPasswordToggle = setupForm.querySelector<HTMLInputElement>("[data-show-password]")!;
  const newWordsButton = $<HTMLButtonElement>("#share-dialog [data-new-words]");
  const phraseHint = $<HTMLElement>("#share-phrase-hint");
  /** The phrase Tafel last suggested; the hint about its strength shows only while the field still holds it. */
  let suggestion = "";
  /** Every phrase Tafel suggested on this page, to tell one from a password the person chose when it is offered again. */
  const suggestions = new Set<string>();
  /** Counts submits and dialog closes, so a share that ends after the dialog closed or reopened leaves it alone. */
  let attempt = 0;
  const showPhraseHint = (): void => setHidden(phraseHint, !suggestion || passwordInput.value !== suggestion);
  const fillPassword = (password: string): void => {
    suggestion = suggestions.has(password) ? password : "";
    passwordInput.value = password;
    showPasswordToggle.checked = true;
    passwordInput.type = "text";
    showPhraseHint();
  };
  const suggestPhrase = (): void => {
    const phrase = generatePhrase(wordList(language));
    suggestions.add(phrase);
    fillPassword(phrase);
  };
  const lockPassword = (locked: boolean): void => {
    passwordInput.readOnly = locked;
    newWordsButton.disabled = locked;
  };
  newWordsButton.addEventListener("click", suggestPhrase);
  passwordInput.addEventListener("input", showPhraseHint);

  const showSetup = (again: boolean): void => {
    sharingAgain = again;
    setText(shareHeading, again ? t("Share again with a new password") : SHARE_TEXTS.heading);
    setText(shareHint, !again ? SHARE_TEXTS.hint : sharedAgainOnly(workspace.status) ? DEAD_LINK_HINT : SHARE_AGAIN_HINT);
    setupForm.hidden = false;
    linkForm.hidden = true;
    setupForm.reset();
    concealPasswords(setupForm);
    attempt++;
    lockPassword(false);
    const kept = workspace.unconfirmedPassword;
    if (kept !== undefined) fillPassword(kept);
    else suggestPhrase();
    shareError.hidden = true;
    field(setupForm, "name").value = workspace.displayName;
    field(setupForm, "token").value = workspace.createToken;
    blockIfInsecure(setupForm, shareError);
  };

  const openShareAgain = (): void => {
    showSetup(true);
    shareDialog.showModal();
  };
  shareButton.addEventListener("click", () => {
    if (sharedAgainOnly(workspace.status)) return openShareAgain();
    if (workspace.current.keys) showLink();
    else showSetup(false);
    shareDialog.showModal();
  });
  for (const button of shareDialog.querySelectorAll<HTMLButtonElement>("[data-share-again]")) button.addEventListener("click", () => showSetup(true));

  setupForm.addEventListener("submit", async (e) => {
    if (e.submitter?.getAttribute("value") !== "share") return;
    e.preventDefault();
    const submit = e.submitter as HTMLButtonElement;
    submit.disabled = true;
    shareError.hidden = true;
    workspace.displayName = field(setupForm, "name").value.trim();
    const password = passwordInput.value;
    const mine = ++attempt;
    const current = (): boolean => mine === attempt;
    /** The dialog was closed and opened again meanwhile, and asks for the password of a board that is shared by now. */
    const overtaken = (): boolean => shareDialog.open && !setupForm.hidden && !sharingAgain && workspace.shared;
    lockPassword(true);
    try {
      const token = tokenLabel.hidden ? "" : field(setupForm, "token").value.trim();
      if (sharingAgain && workspace.current.keys) {
        const { oldDeleted, stored } = await workspace.reshare(password, token);
        if (current() || overtaken()) showLink(stored, !oldDeleted, password);
      } else if (workspace.shared) {
        showLink();
      } else {
        const stored = await workspace.share(password, token);
        if (current() || overtaken()) showLink(stored, false, password);
      }
    } catch (error) {
      if (!(error instanceof SyncError || error instanceof WeakPasswordError || error instanceof SaveError)) throw error;
      if (!current()) return;
      if (error instanceof SyncError && workspace.shared) return showLink();
      shareError.textContent =
        error instanceof ReadError ? READ_FAILED : error instanceof SaveError ? SAVE_FAILED : error instanceof WeakPasswordError ? WEAK_PASSWORD_ERROR : (SHARE_ERRORS[error.status] ?? OFFLINE_ERROR);
      shareError.hidden = false;
    } finally {
      if (current()) {
        submit.disabled = false;
        lockPassword(false);
      }
    }
  });

  copyLinkButton.addEventListener("click", async () => {
    await navigator.clipboard.writeText(field(linkForm, "link").value);
    copyLinkButton.textContent = t("Copied");
  });
  copyPasswordButton.addEventListener("click", async () => {
    await navigator.clipboard.writeText(field(linkForm, "shared-password").value);
    copyPasswordButton.textContent = t("Copied");
  });
  shareDialog.addEventListener("close", () => {
    attempt++;
    passwordInput.value = "";
    suggestion = "";
    field(linkForm, "shared-password").value = "";
    for (const part of sharedPasswordParts) part.hidden = true;
    copyLinkButton.textContent = t("Copy link");
    copyPasswordButton.textContent = t("Copy password");
  });

  const links = setupBoardLinks(workspace, controller);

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
  setupPeerChips(workspace);
  setupOwnCursor(workspace, controller, renderer);

  void links.handle();
  render();
}
