import { $, setHidden, setText } from "./dom";
import type { Controller } from "./controller";
import { READABLE_ZOOM } from "./fit";
import { firstFrame, frameTitle } from "./frameIndex";
import type { FrameItem } from "./model";
import { startFrame } from "./session";
import type { Renderer } from "./render";
import { parseDraftLink } from "../shared/drafts";
import { BOARD_ID } from "../shared/protocol";
import { expiryMessage, expiryWarning } from "./expiry";
import { offerRelayFonts } from "./relayFonts";
import { serverConfig, servedByServer, syncAvailable, type ServerConfig, type SyncStatus } from "./sync";
import { MIN_PASSWORD_LENGTH } from "./crypto";
import { showMovedBar } from "./movedBar";
import { AWAY_NOTICE_MS, awaySince, sharedAgainOnly, statusNotice, type Away } from "./syncStatus";
import { completed, ReadError, SaveError, SyncError, WeakPasswordError, type Workspace } from "./workspace";
import { language, locale, t, tn } from "./i18n";
import { generatePhrase, wordList } from "./passphrase";

const CURSOR_THROTTLE_MS = 50;

/** Links to the privacy policy of whoever runs the relay, wherever the page has a place for it. */
function showPrivacyPolicy(address: string): void {
  for (const paragraph of document.querySelectorAll<HTMLElement>(".privacy-policy")) {
    paragraph.querySelector("a")!.href = address;
    paragraph.hidden = false;
  }
}

const STATUS_LABELS: Record<SyncStatus, string> = {
  connecting: t("Connecting…"),
  online: t("Live"),
  offline: t("Offline, retrying…"),
  denied: t("Access denied"),
  missing: t("Not found on server"),
  limited: t("Too many wrong passwords, retrying…"),
  full: t("Server is full, retrying…"),
};

const LIMITED_ERROR = t("Too many wrong passwords from your network. Try again in 10 minutes.");

const JOIN_ERRORS: Partial<Record<SyncStatus, string>> = {
  denied: t("Wrong password."),
  missing: t("This board does not exist on the server."),
  limited: LIMITED_ERROR,
};

const SHARE_ERRORS: Partial<Record<SyncStatus, string>> = {
  denied: t("The server rejected the access token."),
  full: t("The server cannot take a new board right now. Try again later, or export the board to share it as a file."),
  limited: LIMITED_ERROR,
};

/** Shown in the share and join dialogs, which cover the toast that says the same. */
const READ_FAILED = t("Tafel could not read the board: this browser did not let it. Try again in a moment.");
const SAVE_FAILED = t("Tafel could not save this board in this browser, maybe because storage is full. Export it to keep a copy.");
const OFFLINE_ERROR = t("Could not reach the server.");
const WEAK_PASSWORD_ERROR = t("The password needs at least {count} characters.", { count: MIN_PASSWORD_LENGTH });
const INSECURE_ERROR = t("Sharing needs an HTTPS address. Open Tafel via https:// instead of http://.");

const INSECURE_DRAFT = t("Boards from an assistant need an HTTPS address. Open the link with https:// instead of http://.");
const INCOMPLETE_DRAFT = t("This link is incomplete. Copy the whole link from your assistant.");
const DRAFT_MESSAGES = {
  kept: t("The draft has changed. Your own version is still in the Boards menu."),
  missing: t("This draft has expired or been removed. Ask your assistant for a new one."),
  unreachable: t("The draft could not be loaded. Check your connection and open the link again."),
};

const EXPIRY_DATE = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
const EXPIRY_CHECK_MS = 60 * 60 * 1000;

const SHARE_AGAIN_HINT =
  t("The board gets a new link and this new password. Everyone needs both. The old link stops working, and the board is deleted from the server under its old link.");

const DEAD_LINK_HINT = t("The board gets a new link and this new password. Everyone needs both.");

const boardFromHash = (): string | null => {
  const id = new URLSearchParams(location.hash.slice(1)).get("board");
  return id && BOARD_ID.test(id) ? id : null;
};

/** Share and join dialogs, connection status, peer list, cursor broadcasting and `#board=` links. */
export function setupCollaboration(workspace: Workspace, controller: Controller, renderer: Renderer): void {
  const shareButton = $<HTMLButtonElement>("#share-button");
  const shareLabel = $<HTMLElement>("#share-label");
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

  const passwordFields = (form: HTMLFormElement): HTMLInputElement[] =>
    [...form.querySelectorAll<HTMLInputElement>('[name="password"]')];
  const concealPasswords = (form: HTMLFormElement): void => {
    for (const input of passwordFields(form)) input.type = "password";
  };
  for (const toggle of document.querySelectorAll<HTMLInputElement>("[data-show-password]")) {
    toggle.addEventListener("change", () => {
      for (const input of passwordFields(toggle.form!)) input.type = toggle.checked ? "text" : "password";
    });
  }

  const noticeBar = $<HTMLElement>("#server-notice");
  const noticeText = $<HTMLElement>("#server-notice-text");
  const expiryLine = $<HTMLElement>("#server-expiry");
  const statusLine = $<HTMLElement>("#server-status");
  const statusText = $<HTMLElement>("#server-status-text");
  const statusShare = $<HTMLButtonElement>("#server-status-share");
  const draftLine = $<HTMLElement>("#draft-notice");
  let config: ServerConfig = {};
  let away: Away | undefined;
  let awayTimer: ReturnType<typeof setTimeout> | undefined;
  /** In words, what is wrong with the connection of a shared board; a short interruption is checked again once it is a long one. */
  const renderStatusLine = (): void => {
    clearTimeout(awayTimer);
    away = awaySince(away, workspace.current.id, workspace.status, Date.now());
    const waited = away ? Date.now() - away.at : 0;
    const notice = statusNotice(workspace.status, waited);
    setText(statusText, notice?.text ?? "");
    setHidden(statusShare, !notice?.shareAgain);
    setHidden(statusLine, !notice);
    noticeBar.toggleAttribute("data-alert", notice !== undefined);
    if (away && !notice) awayTimer = setTimeout(renderNotice, AWAY_NOTICE_MS - waited);
  };
  /** The connection trouble and the operator's notice, on shared boards; the bar shows only while one of its lines does. */
  const renderNotice = (): void => {
    renderStatusLine();
    const notice = workspace.current.keys ? config.notice : undefined;
    setText(noticeText, notice ?? "");
    if (noticeText.title !== (notice ?? "")) noticeText.title = notice ?? "";
    setHidden(noticeText, !notice);
    const deletion = workspace.current.keys ? expiryWarning(workspace.lastServerChange, config.boardRetentionDays, Date.now()) : undefined;
    const warning = deletion === undefined ? "" : expiryMessage(deletion, Date.now(), (time) => EXPIRY_DATE.format(time));
    setText(expiryLine, warning);
    if (expiryLine.title !== warning) expiryLine.title = warning;
    setHidden(expiryLine, !warning);
    setHidden(draftLine, !workspace.draftNotice);
    setHidden(noticeBar, [...noticeBar.children].every((line) => (line as HTMLElement).hidden));
  };

  const retention = $<HTMLElement>("#help-retention");
  serverConfig().then(
    (answer) => {
      config = answer;
      offerRelayFonts(answer.fonts ?? [], answer.handwriting);
      const { createTokenRequired, boardRetentionDays, label, notice, movedTo, privacyUrl } = answer;
      if (movedTo) showMovedBar(workspace, movedTo);
      for (const paragraph of document.querySelectorAll<HTMLElement>(".operator-notice")) {
        setText(paragraph, notice ?? "");
        setHidden(paragraph, !notice);
      }
      if (privacyUrl) showPrivacyPolicy(privacyUrl);
      renderNotice();
      tokenLabel.hidden = createTokenRequired === false;
      if (label) {
        $<HTMLElement>("#help-version-label").textContent = label;
        $<HTMLElement>("#help-version").hidden = false;
      }
      if (boardRetentionDays === undefined) return;
      $<HTMLElement>("#help-retention-days").textContent =
        tn(boardRetentionDays, "1 day", "{count} days");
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

  const arrivalHint = $<HTMLElement>("#share-arrival");
  /** The frame people see first when they join: the one a moderator chose in the Frames panel, else the board's first. */
  const arrivalFrame = (): FrameItem | undefined =>
    startFrame(workspace.store.items, workspace.facilitation.settings.settings.start) ?? firstFrame(workspace.store.items);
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
    const frame = arrivalFrame();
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
  statusShare.addEventListener("click", openShareAgain);
  $<HTMLButtonElement>("#draft-share").addEventListener("click", () => shareButton.click());
  $<HTMLButtonElement>("#draft-close").addEventListener("click", () => void workspace.closeDraftNotice());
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

  const syncHash = (): void => {
    const hash = workspace.current.keys ? `#board=${workspace.current.id}` : "";
    if (location.hash !== hash) history.replaceState(null, "", hash || location.pathname + location.search);
  };

  let pendingJoin: string | null = null;
  const openJoinDialog = (id: string): void => {
    pendingJoin = id;
    joinForm.reset();
    concealPasswords(joinForm);
    joinError.hidden = true;
    field(joinForm, "name").value = workspace.displayName;
    blockIfInsecure(joinForm, joinError);
    joinDialog.returnValue = "";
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
      const start = arrivalFrame();
      if (start) controller.viewport.goToFrame(start, READABLE_ZOOM);
      else controller.viewport.fitToContent();
      joinDialog.close("joined");
    } catch (error) {
      if (!(error instanceof SyncError || error instanceof SaveError)) throw error;
      joinError.textContent = error instanceof ReadError ? READ_FAILED : error instanceof SaveError ? SAVE_FAILED : (JOIN_ERRORS[error.status] ?? OFFLINE_ERROR);
      joinError.hidden = false;
    } finally {
      submit.disabled = false;
    }
  });
  joinDialog.addEventListener("close", () => {
    pendingJoin = null;
    field(joinForm, "password").value = "";
    if (joinDialog.returnValue !== "joined") syncHash();
  });

  /** Opens the board behind an assistant's link. */
  const openDraftLink = async (link: string): Promise<void> => {
    if (joinDialog.open) joinDialog.close();
    const ref = parseDraftLink(link);
    if (!ref) return controller.notify(INCOMPLETE_DRAFT);
    if (!syncAvailable()) return controller.notify(INSECURE_DRAFT);
    controller.finishEditing();
    const result = await workspace.openDraft(ref);
    if (result === "created" || result === "kept") controller.viewport.fitToContent();
    if (result !== "created" && result !== "reopened") controller.notify(DRAFT_MESSAGES[result]);
  };
  let openingDraft: Promise<unknown> = Promise.resolve();

  /** Opens what the address names. A draft's key leaves the address at once, so nobody reads it there while an earlier draft still loads. */
  const handleHash = async (): Promise<void> => {
    const { hash } = location;
    if (hash.startsWith("#draft=")) {
      syncHash();
      openingDraft = openingDraft.then(() => completed(openDraftLink(hash))).catch((error: unknown) => {
        console.error("Tafel could not open the draft", error);
        controller.notify(DRAFT_MESSAGES.unreachable);
      });
      return;
    }
    const id = boardFromHash();
    if (!id || id === workspace.current.id) return;
    if (!workspace.has(id)) openJoinDialog(id);
    else if (!(await completed(workspace.open(id)))) syncHash();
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
    const again = sharedAgainOnly(current);
    const shared = !again && workspace.current.keys !== undefined;
    const label = again ? t("Share again") : shared ? t("Shared") : t("Share");
    setText(shareLabel, label);
    shareButton.setAttribute("aria-label", label);
    shareButton.classList.toggle("shared", shared);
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
    const chips = store.peers.map((peer) => {
      const chip = document.createElement("span");
      chip.className = "peer";
      chip.textContent = peer.name.slice(0, 1).toUpperCase();
      chip.title = peer.name;
      chip.style.background = peer.color;
      return chip;
    });
    if (chips.length > 0) {
      const count = document.createElement("span");
      count.className = "peer peer-count";
      count.textContent = String(chips.length);
      count.title = store.peers.map((peer) => peer.name).join(", ");
      chips.push(count);
    }
    peerList.replaceChildren(...chips);
  });

  let lastCursorAt = 0;
  renderer.svg.addEventListener("pointermove", (e) => {
    if (e.timeStamp - lastCursorAt < CURSOR_THROTTLE_MS) return;
    lastCursorAt = e.timeStamp;
    workspace.setCursor(controller.viewport.toWorld(e));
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
