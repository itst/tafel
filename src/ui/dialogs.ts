/**
 * Makes Enter in a dialog's field press the form's primary button. Browsers press the first submit button instead,
 * which is Cancel.
 */
export function setupDialogs(): void {
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing || !(e.target instanceof HTMLInputElement)) return;
    const primary = e.target.closest("dialog form")?.querySelector<HTMLButtonElement>("button.primary");
    if (!primary) return;
    e.preventDefault();
    primary.click();
  });
}
