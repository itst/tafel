import type { Controller } from "./controller";
import { $ } from "./dom";
import { READABLE_ZOOM } from "./fit";
import { t } from "./i18n";
import { blockIfInsecure, concealPasswords, field, LIMITED_ERROR, OFFLINE_ERROR, READ_FAILED, SAVE_FAILED, setupShowPassword } from "./passwordForm";
import { arrivalFrame } from "./session";
import type { SyncStatus } from "./sync";
import { ReadError, SaveError, SyncError, type Workspace } from "./workspace";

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

  let pendingJoin: string | null = null;
  const open = (id: string): void => {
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
      const start = arrivalFrame(workspace.store.items, workspace.facilitation.settings.settings.start);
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
    if (joinDialog.returnValue !== "joined") abandoned();
  });

  return {
    open,
    close: () => {
      if (joinDialog.open) joinDialog.close();
    },
    get joining() {
      return pendingJoin !== null;
    },
  };
}
