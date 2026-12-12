/** A dropdown menu: `button` opens `menu`; a click on an item, Escape, Tab or a press outside its `.menu` closes it. */
export function setupMenu(button: HTMLButtonElement, menu: HTMLElement): void {
  let open = false;
  const setOpen = (next: boolean): void => {
    open = next;
    menu.hidden = !next;
    button.setAttribute("aria-expanded", String(next));
    if (next) menu.querySelector("button")?.focus();
  };
  button.addEventListener("click", () => setOpen(!open));
  menu.addEventListener("click", () => setOpen(false));
  menu.addEventListener("keydown", (e) => {
    const items = [...menu.querySelectorAll("button")].filter((item) => item.offsetParent !== null);
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Tab") {
      setOpen(false);
      return;
    }
    if (e.key === "Escape") {
      setOpen(false);
      button.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      items[(at + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length].focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  document.addEventListener("pointerdown", (e) => {
    if (open && (e.target as Element).closest(".menu") !== menu.parentElement) setOpen(false);
  });
}
