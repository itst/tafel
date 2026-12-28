import { t } from "../i18n";
import { syncAvailable } from "./sync";

export const LIMITED_ERROR = t("Too many wrong passwords from your network. Try again in 10 minutes.");

/** Shown in the share and join dialogs, which cover the toast that says the same. */
export const READ_FAILED = t("Tafel could not read the board: this browser did not let it. Try again in a moment.");
export const SAVE_FAILED = t("Tafel could not save this board in this browser, maybe because storage is full. Export it to keep a copy.");
export const OFFLINE_ERROR = t("Could not reach the server.");
const INSECURE_ERROR = t("Sharing needs an HTTPS address. Open Tafel via https:// instead of http://.");

export const field = (form: HTMLFormElement, name: string): HTMLInputElement =>
  form.elements.namedItem(name) as HTMLInputElement;

const passwordFields = (form: HTMLFormElement): HTMLInputElement[] =>
  [...form.querySelectorAll<HTMLInputElement>('[name="password"]')];

export function concealPasswords(form: HTMLFormElement): void {
  for (const input of passwordFields(form)) input.type = "password";
}

/** Makes "Show password" in `form` show and hide its password. */
export function setupShowPassword(form: HTMLFormElement): void {
  const toggle = form.querySelector<HTMLInputElement>("[data-show-password]")!;
  toggle.addEventListener("change", () => {
    for (const input of passwordFields(form)) input.type = toggle.checked ? "text" : "password";
  });
}

/** Without HTTPS nothing can be encrypted: says so in `error` and disables the button of `form`. */
export function blockIfInsecure(form: HTMLFormElement, error: HTMLElement): void {
  const blocked = !syncAvailable();
  form.querySelector<HTMLButtonElement>("button.primary")!.disabled = blocked;
  if (!blocked) return;
  error.textContent = INSECURE_ERROR;
  error.hidden = false;
}
