/**
 * A dropdown menu: `button` opens `menu`; a click on an item, Escape, Tab or a press outside its `.menu` closes it.
 * The button has the focus while an item does its work, so that a dialog the item opens gives the focus back to it. It
 * also keeps it after a choice by keyboard; after one with the mouse the keys belong to the board again.
 */
export function setupMenu(button: HTMLButtonElement, menu: HTMLElement): void {
  let open = false;
  const setOpen = (next: boolean): void => {
    open = next;
    menu.hidden = !next;
    button.setAttribute("aria-expanded", String(next));
    if (next) menu.querySelector("button")?.focus();
  };
  button.addEventListener("click", () => setOpen(!open));
  menu.addEventListener(
    "click",
    (e) => {
      const item = (e.target as Element).closest("button");
      if (item && item.getAttribute("aria-disabled") !== "true") button.focus({ preventScroll: true });
    },
    true,
  );
  menu.addEventListener("click", (e) => {
    setOpen(false);
    if (e.detail > 0 && document.activeElement === button) button.blur();
  });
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
