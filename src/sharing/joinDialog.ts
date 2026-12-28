import type { Controller } from "../canvas/controller";
import { $ } from "../dom";
import { READABLE_ZOOM } from "../canvas/fit";
import { t } from "../i18n";
import { blockIfInsecure, concealPasswords, field, LIMITED_ERROR, OFFLINE_ERROR, READ_FAILED, SAVE_FAILED, setupShowPassword } from "./passwordForm";
import { arrivalFrame } from "../session/session";
import type { SyncStatus } from "./sync";
import { ReadError, SaveError, SyncError, type Workspace } from "../board/workspace";

const JOIN_ERRORS: Partial<Record<SyncStatus, string>> = {
  denied: t("Wrong password."),
  missing: t("This board does not exist on the server."),
  limited: LIMITED_ERROR,
};

export type JoinDialog = {
  open: (id: string) => void;
  /** Closes it if it is open. `joining` ends a moment later, with the dialog's own event. */
  close: () => void;
  /** Whether the dialog asks for the password of a board, or that board is being joined. */
  readonly joining: boolean;
};

/** The dialog that asks for a name and the password of a board. `abandoned` is called when it closes and no board was joined. */
export function setupJoinDialog(workspace: Workspace, controller: Controller, abandoned: () => void): JoinDialog {
  const joinDialog = $<HTMLDialogElement>("#join-dialog");
  const joinForm = $<HTMLFormElement>("#join-dialog form");
  const joinError = $<HTMLElement>("#join-dialog .error");
  setupShowPassword(joinForm);

  /** The board the dialog is about; `calledOff` stops joining it once the dialog closes or turns to another board. */
  let pending: { id: string; calledOff: AbortController } | null = null;
  const open = (id: string): void => {
    pending?.calledOff.abort();
    pending = { id, calledOff: new AbortController() };
    joinForm.reset();
    concealPasswords(joinForm);
    joinError.hidden = true;
    field(joinForm, "name").value = workspace.displayName;
    blockIfInsecure(joinForm, joinError);
    joinDialog.returnValue = "";
    joinDialog.showModal();
  };

  joinForm.addEventListener("submit", async (e) => {
    if (e.submitter?.getAttribute("value") !== "join" || !pending) return;
    e.preventDefault();
    const { id, calledOff: { signal } } = pending;
    const submit = e.submitter as HTMLButtonElement;
    submit.disabled = true;
    joinError.hidden = true;
    workspace.displayName = field(joinForm, "name").value.trim();
    try {
      await workspace.join(id, field(joinForm, "password").value, signal);
      const start = arrivalFrame(workspace.store.items, workspace.facilitation.settings.settings.start);
      if (start) controller.viewport.goToFrame(start, READABLE_ZOOM);
      else controller.viewport.fitToContent();
      if (!signal.aborted) joinDialog.close("joined");
    } catch (error) {
      if (error === signal.reason) return;
      if (!(error instanceof SyncError || error instanceof SaveError)) throw error;
      if (signal.aborted) return;
      joinError.textContent = error instanceof ReadError ? READ_FAILED : error instanceof SaveError ? SAVE_FAILED : (JOIN_ERRORS[error.status] ?? OFFLINE_ERROR);
      joinError.hidden = false;
    } finally {
      if (!signal.aborted) submit.disabled = false;
    }
  });
  joinDialog.addEventListener("close", () => {
    pending?.calledOff.abort();
    pending = null;
    field(joinForm, "password").value = "";
    if (joinDialog.returnValue !== "joined") abandoned();
  });

  return {
    open,
    close: () => {
      if (joinDialog.open) joinDialog.close();
    },
    get joining() {
      return pending !== null;
    },
  };
}
