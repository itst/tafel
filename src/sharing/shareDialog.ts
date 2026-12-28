import { MIN_PASSWORD_LENGTH } from "./crypto";
import { $, setHidden, setText } from "../dom";
import { frameTitle } from "../board/frameIndex";
import { language, t } from "../i18n";
import { generatePhrase, wordList } from "./passphrase";
import { blockIfInsecure, concealPasswords, field, LIMITED_ERROR, OFFLINE_ERROR, READ_FAILED, SAVE_FAILED, setupShowPassword } from "./passwordForm";
import { arrivalFrame } from "../session/session";
import type { SyncStatus } from "./sync";
import { sharedAgainOnly } from "./syncStatus";
import { ReadError, SaveError, SyncError, WeakPasswordError, type Workspace } from "../board/workspace";

const SHARE_ERRORS: Partial<Record<SyncStatus, string>> = {
  denied: t("The server rejected the access token."),
  full: t("The server cannot take a new board right now. Try again later, or export the board to share it as a file."),
  limited: LIMITED_ERROR,
};

const WEAK_PASSWORD_ERROR = t("The password needs at least {count} characters.", { count: MIN_PASSWORD_LENGTH });

const SHARE_AGAIN_HINT =
  t("The board gets a new link and this new password. Everyone needs both. The old link stops working, and the board is deleted from the server under its old link.");

const DEAD_LINK_HINT = t("The board gets a new link and this new password. Everyone needs both.");

type PasswordField = {
  readonly value: string;
  /** Fills in the password a share has not confirmed yet, or else suggests a new phrase, readable either way. */
  offer: (unconfirmed: string | undefined) => void;
  /** Whether the password can be changed. */
  lock: (locked: boolean) => void;
  clear: () => void;
};

/** The password of a board to share, with phrases Tafel suggests. */
function setupPasswordField(form: HTMLFormElement): PasswordField {
  setupShowPassword(form);
  const passwordInput = field(form, "password");
  const showPasswordToggle = form.querySelector<HTMLInputElement>("[data-show-password]")!;
  const newWordsButton = $<HTMLButtonElement>("#share-dialog [data-new-words]");
  const phraseHint = $<HTMLElement>("#share-phrase-hint");
  /** The phrase Tafel last suggested; the hint about its strength shows only while the field still holds it. */
  let suggestion = "";
  /** Every phrase Tafel suggested on this page, to tell one from a password the person chose when it is offered again. */
  const suggestions = new Set<string>();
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

  return {
    get value() {
      return passwordInput.value;
    },
    offer: (unconfirmed) => {
      if (unconfirmed !== undefined) fillPassword(unconfirmed);
      else suggestPhrase();
    },
    lock: lockPassword,
    clear: () => {
      passwordInput.value = "";
      suggestion = "";
    },
  };
}

/**
 * How sharing went: `stored` is false when this browser could not store that the board is shared. `password` is the one
 * the keys were just derived from: shown once, right after sharing, since the browser keeps only the keys.
 */
type Outcome = { stored?: boolean; oldDeletionUnconfirmed?: boolean; password?: string };

/** The step that shows the link of a shared board, and right after sharing its password, both to copy. */
function setupLinkStep(workspace: Workspace, form: HTMLFormElement): { show: (outcome?: Outcome) => void; hide: () => void; clear: () => void } {
  const arrivalHint = $<HTMLElement>("#share-arrival");
  const shareUnsaved = $<HTMLElement>("#share-unsaved");
  const deletionUnconfirmed = $<HTMLElement>("#share-deletion-unconfirmed");
  const sharedPasswordParts = [...form.querySelectorAll<HTMLElement>("[data-shared-password]")];
  const passwordSetParts = [...form.querySelectorAll<HTMLElement>("[data-password-set]")];
  const copyPasswordButton = $<HTMLButtonElement>("#share-dialog [data-copy-password]");
  const copyLinkButton = $<HTMLButtonElement>("#share-dialog [data-copy]");
  copyLinkButton.addEventListener("click", async () => {
    await navigator.clipboard.writeText(field(form, "link").value);
    copyLinkButton.textContent = t("Copied");
  });
  copyPasswordButton.addEventListener("click", async () => {
    await navigator.clipboard.writeText(field(form, "shared-password").value);
    copyPasswordButton.textContent = t("Copied");
  });

  return {
    show: ({ stored = true, oldDeletionUnconfirmed = false, password = "" } = {}) => {
      form.hidden = false;
      shareUnsaved.hidden = stored;
      deletionUnconfirmed.hidden = !oldDeletionUnconfirmed;
      field(form, "link").value = workspace.shareLink;
      field(form, "shared-password").value = password;
      for (const part of sharedPasswordParts) part.hidden = !password;
      for (const part of passwordSetParts) part.hidden = !!password;
      const frame = arrivalFrame(workspace.store.items, workspace.facilitation.settings.settings.start);
      setText(arrivalHint, frame ? t("People who join arrive at the frame “{frame}”. To choose another, moderate, go to it in the Frames panel and press the arrow next to it.", { frame: frameTitle(frame) }) : "");
      setHidden(arrivalHint, !frame);
    },
    hide: () => {
      form.hidden = true;
    },
    clear: () => {
      field(form, "shared-password").value = "";
      for (const part of sharedPasswordParts) part.hidden = true;
      copyLinkButton.textContent = t("Copy link");
      copyPasswordButton.textContent = t("Copy password");
    },
  };
}

export type ShareDialog = {
  /** What the Share button does: shows the link of a shared board, else the form; for a dead link the form to share again. */
  open: () => void;
  openAgain: () => void;
  /** Whether the relay wants an access token for new boards. */
  setTokenNeeded: (needed: boolean) => void;
};

/** The dialog that shares the open board, shares it again under a new link and password, and shows its link. */
export function setupShareDialog(workspace: Workspace): ShareDialog {
  const shareDialog = $<HTMLDialogElement>("#share-dialog");
  const setupForm = $<HTMLFormElement>('#share-dialog [data-step="setup"]');
  const shareError = $<HTMLElement>('#share-dialog [data-step="setup"] .error');
  const tokenLabel = $<HTMLElement>('#share-dialog [data-step="setup"] [name="token"]').closest("label")!;
  const password = setupPasswordField(setupForm);
  const link = setupLinkStep(workspace, $<HTMLFormElement>('#share-dialog [data-step="link"]'));
  const shareHeading = $<HTMLElement>("#share-heading");
  const shareHint = $<HTMLElement>("#share-hint");
  const SHARE_TEXTS = { heading: shareHeading.textContent ?? "", hint: shareHint.textContent ?? "" };
  /** Whether the setup form shares the open board again under a new link, instead of for the first time. */
  let sharingAgain = false;
  /** Counts submits and dialog closes, so a share that ends after the dialog closed or reopened leaves it alone. */
  let attempt = 0;

  const showLink = (outcome?: Outcome): void => {
    setupForm.hidden = true;
    link.show(outcome);
  };
  const showSetup = (again: boolean): void => {
    sharingAgain = again;
    setText(shareHeading, again ? t("Share again with a new password") : SHARE_TEXTS.heading);
    setText(shareHint, !again ? SHARE_TEXTS.hint : sharedAgainOnly(workspace.status) ? DEAD_LINK_HINT : SHARE_AGAIN_HINT);
    setupForm.hidden = false;
    link.hide();
    setupForm.reset();
    concealPasswords(setupForm);
    attempt++;
    password.lock(false);
    password.offer(workspace.unconfirmedPassword);
    shareError.hidden = true;
    field(setupForm, "name").value = workspace.displayName;
    field(setupForm, "token").value = workspace.createToken;
    blockIfInsecure(setupForm, shareError);
  };
  for (const button of shareDialog.querySelectorAll<HTMLButtonElement>("[data-share-again]")) button.addEventListener("click", () => showSetup(true));

  setupForm.addEventListener("submit", async (e) => {
    if (e.submitter?.getAttribute("value") !== "share") return;
    e.preventDefault();
    const submit = e.submitter as HTMLButtonElement;
    submit.disabled = true;
    shareError.hidden = true;
    workspace.displayName = field(setupForm, "name").value.trim();
    const chosen = password.value;
    const mine = ++attempt;
    const current = (): boolean => mine === attempt;
    /** The dialog was closed and opened again meanwhile, and asks for the password of a board that is shared by now. */
    const overtaken = (): boolean => shareDialog.open && !setupForm.hidden && !sharingAgain && workspace.shared;
    password.lock(true);
    try {
      const token = tokenLabel.hidden ? "" : field(setupForm, "token").value.trim();
      if (sharingAgain && workspace.current.keys) {
        const { oldDeleted, stored } = await workspace.reshare(chosen, token);
        if (current() || overtaken()) showLink({ stored, oldDeletionUnconfirmed: !oldDeleted, password: chosen });
      } else if (workspace.shared) {
        showLink();
      } else {
        const stored = await workspace.share(chosen, token);
        if (current() || overtaken()) showLink({ stored, password: chosen });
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
        password.lock(false);
      }
    }
  });
  shareDialog.addEventListener("close", () => {
    attempt++;
    password.clear();
    link.clear();
  });

  const openAgain = (): void => {
    showSetup(true);
    shareDialog.showModal();
  };
  return {
    open: () => {
      if (sharedAgainOnly(workspace.status)) return openAgain();
      if (workspace.current.keys) showLink();
      else showSetup(false);
      shareDialog.showModal();
    },
    openAgain,
    setTokenNeeded: (needed) => {
      tokenLabel.hidden = !needed;
    },
  };
}
