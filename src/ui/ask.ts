import { $, setHidden, setText } from "../dom";
import { t } from "../i18n";

/** What a person decides: `action` names what the button for yes does, `stay` the one for no, if not Cancel. */
export type Question = { title: string; text: string; action: string; stay?: string };

let shown: Promise<unknown> | undefined;

/**
 * Asks in a dialog of Tafel's own before something is lost. Every way to close it but the button for yes is a no,
 * and the button for no has the focus. Questions that come together are asked one after the other. The board goes on
 * while a question waits: other people and tabs still change it, so check again what the answer relies on.
 */
export function ask({ title, text, action, stay = t("Cancel") }: Question): Promise<boolean> {
  return show(title, text, action, stay);
}

/** Tells something that needs no decision but must not pass unseen, as a message for a few seconds could. */
export async function tell(title: string, text: string): Promise<void> {
  await show(title, text, t("OK"));
}

async function show(title: string, text: string, yes: string, no?: string): Promise<boolean> {
  while (shown) await shown;
  const dialog = $<HTMLDialogElement>("#question-dialog");
  const yesButton = $<HTMLButtonElement>('#question-dialog button[value="yes"]');
  const noButton = $<HTMLButtonElement>('#question-dialog button[value="cancel"]');
  setText($("#question-title"), title);
  setText($("#question-text"), text);
  setText(yesButton, yes);
  setText(noButton, no ?? "");
  setHidden(noButton, no === undefined);
  yesButton.className = no === undefined ? "primary" : "danger";
  dialog.returnValue = "";
  const answer = new Promise<boolean>((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "yes"), { once: true });
  });
  shown = answer;
  dialog.showModal();
  const result = await answer;
  shown = undefined;
  return result;
}
