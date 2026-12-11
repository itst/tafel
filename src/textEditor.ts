import { hasText, isLocked, textOf, type Item } from "./model";
import { removeItems, updateItems } from "./ops";
import type { Renderer } from "./render";
import type { Store } from "./store";
import { shiftIntoBand } from "./touch";

/** Screen px kept between the edited text and the top of the canvas or the bottom of the visual viewport. */
const EDIT_MARGIN = 16;

/** The text in a label as typed, without the line break browsers add at the end. */
const typedText = (label: HTMLElement | null): string => label?.innerText.replace(/\n$/, "") ?? "";

/**
 * `items` with the text of item `id` set to `text`: a connector loses its label when `text` is blank, a text item is
 * removed when blank. `typed` equal to `initial`, the text when editing started, means nothing was typed: the item
 * then keeps its current text, which someone else may have changed meanwhile. Returns `items` itself when nothing changes.
 */
export function applyEdit(items: Item[], id: string, typed: string, initial?: string): Item[] {
  const item = items.find((candidate) => candidate.id === id);
  if (!item) return items;
  const text = typed === initial ? textOf(item) : typed;
  const ids = new Set([id]);
  if (item.kind === "connector") {
    const label = text.trim() === "" ? undefined : text;
    if ((label ?? "") === (item.label ?? "")) return items;
    const { label: _previous, ...rest } = item;
    return updateItems(items, ids, () => (label === undefined ? rest : { ...rest, label }));
  }
  if (!hasText(item)) return items;
  if (item.kind === "text" && text.trim() === "") return removeItems(items, ids);
  return item.text === text ? items : updateItems(items, ids, () => ({ ...item, text }));
}

function selectContents(element: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(element);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
}

/** Edits the label of a box item or connector in place and commits the new text as one undo step when editing ends. */
export class TextEditor {
  /** The item being edited, its text when editing started, and the listeners that end with the edit. */
  private editing?: { id: string; initial: string; listeners: AbortController };

  constructor(
    private readonly store: Store,
    private readonly renderer: Renderer,
  ) {}

  get editingId(): string | undefined {
    return this.editing?.id;
  }

  /** Starts editing the text or label of item `id`, unless it has no label or is locked. */
  start(id: string): void {
    const item = this.store.find(id);
    const label = this.renderer.labelOf(id);
    if (!label || !item || isLocked(item)) return;
    const listeners = new AbortController();
    const { signal } = listeners;
    this.editing = { id, initial: typedText(label), listeners };
    this.renderer.editingId = id;
    label.setAttribute("contenteditable", "plaintext-only");
    label.focus();
    selectContents(label);
    label.addEventListener("input", () => this.renderer.fitLabel(id), { signal });
    label.addEventListener("blur", () => this.finish(), { signal });
    label.addEventListener(
      "keydown",
      (e) => {
        e.stopPropagation();
        if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) {
          e.preventDefault();
          label.blur();
        }
      },
      { signal },
    );
    window.visualViewport?.addEventListener("resize", this.keepVisible, { signal });
    window.visualViewport?.addEventListener("scroll", this.keepVisible, { signal });
  }

  /** Ends editing, if any, and commits the edited text as one undo step. */
  finish(): void {
    const editing = this.editing;
    if (!editing) return;
    this.editing = undefined;
    editing.listeners.abort();
    this.renderer.editingId = undefined;
    const label = this.renderer.labelOf(editing.id);
    const text = typedText(label);
    label?.removeAttribute("contenteditable");
    if (label && label === document.activeElement) label.blur();
    window.getSelection()?.removeAllRanges();
    const next = applyEdit(this.store.items, editing.id, text, editing.initial);
    if (next !== this.store.items) this.store.commit(next);
    else this.renderer.refreshLabel(editing.id);
  }

  /**
   * Pans the board so the text being edited stays visible between the canvas top and the bottom of the visual
   * viewport, which shrinks when an on-screen keyboard opens.
   */
  private keepVisible = (): void => {
    const label = this.editing ? this.renderer.labelOf(this.editing.id) : undefined;
    const viewport = window.visualViewport;
    if (!label || !viewport) return;
    const rect = label.getBoundingClientRect();
    const top = Math.max(this.renderer.svg.getBoundingClientRect().top, viewport.offsetTop) + EDIT_MARGIN;
    const shift = shiftIntoBand(rect.top, rect.bottom, top, viewport.offsetTop + viewport.height - EDIT_MARGIN);
    if (shift !== 0) this.store.setView({ ...this.store.view, y: this.store.view.y + shift });
  };
}
