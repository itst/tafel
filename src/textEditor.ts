import { createBoxItem, DEFAULT_SIZES, hasText, isLocked, newId, textOf, type BoxItem, type Item, type Point } from "./model";
import { removeItems, updateItems } from "./ops";
import type { Renderer } from "./render";
import type { Store } from "./store";
import { shiftIntoBand } from "./touch";
import { t } from "./i18n";

/** Screen px kept between the edited text and the top of the canvas or the bottom of the visual viewport. */
const EDIT_MARGIN = 16;
/** Screen px from the canvas edges that a connector's label keeps when editing starts, so no toolbar covers it. */
const LABEL_MARGIN = 80;

/** The text in a label as typed, without the line break browsers add at the end. */
const typedText = (label: HTMLElement | null): string => label?.innerText.replace(/\n$/, "") ?? "";

/**
 * `items` with the text of item `id` set to `text`: a connector loses its label when `text` is blank, a text item is
 * removed when blank. `typed` equal to `initial`, the text when editing started, means nothing was typed: the item
 * then keeps its current text, which someone else may have changed meanwhile. `labelAt` is where a new label of a
 * connector was put; a label's position goes with it. Returns `items` itself when nothing changes.
 */
export function applyEdit(items: Item[], id: string, typed: string, initial?: string, labelAt?: number): Item[] {
  const item = items.find((candidate) => candidate.id === id);
  if (!item) return items;
  const text = typed === initial ? textOf(item) : typed;
  const ids = new Set([id]);
  if (item.kind === "connector") {
    const label = text.trim() === "" ? undefined : text;
    if ((label ?? "") === (item.label ?? "")) return items;
    const { label: _previous, labelAt: previousAt, ...rest } = item;
    const at = labelAt ?? previousAt;
    return updateItems(items, ids, () => (label === undefined ? rest : { ...rest, label, ...(at === undefined ? {} : { labelAt: at }) }));
  }
  if (!hasText(item)) return items;
  if (item.kind === "text" && text.trim() === "") return removeItems(items, ids);
  return item.text === text ? items : updateItems(items, ids, () => ({ ...item, text }));
}

/**
 * A new item holding `text`, typed into `item` while someone else deleted it: looks like `item`, but is not locked or
 * in its group. For a frame or connector, which would bring back more than the text, it is a note around `at`.
 */
export function keptCopy(item: Item, text: string, at: Point): BoxItem {
  if (item.kind === "connector" || item.kind === "frame" || !hasText(item)) {
    const { w, h } = DEFAULT_SIZES.sticky;
    return createBoxItem("sticky", { x: at.x - w / 2, y: at.y - h / 2, w, h }, text);
  }
  const { locked: _locked, group: _group, ...look } = item;
  return { ...look, id: newId(), text };
}

/** How many characters of `label` are before the cursor; all of them if it is elsewhere. */
function cursorIn(label: HTMLElement): number {
  const selection = window.getSelection();
  if (!selection?.focusNode || !label.contains(selection.focusNode)) return Infinity;
  const before = document.createRange();
  before.selectNodeContents(label);
  before.setEnd(selection.focusNode, selection.focusOffset);
  return before.toString().length;
}

function setCursor(label: HTMLElement, offset: number): void {
  const text = label.firstChild;
  if (text instanceof Text) window.getSelection()?.collapse(text, Math.min(offset, text.length));
}

function selectContents(element: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(element);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
}

/** Edits the label of a box item or connector in place and commits the new text as one undo step when editing ends. */
export class TextEditor {
  /** The item being edited as it was last seen, its text when editing started, where its new label was put, and the listeners that end with the edit. */
  private editing?: { id: string; boardId: string; item: Item; initial: string; labelAt?: number; listeners: AbortController };

  constructor(
    private readonly store: Store,
    private readonly renderer: Renderer,
    private readonly notify: (message: string) => void,
  ) {}

  get editingId(): string | undefined {
    return this.editing?.id;
  }

  /** Starts editing the text or label of item `id`, unless it has no label or is locked; a connector's new label goes to `labelAt`. */
  start(id: string, labelAt?: number): void {
    const item = this.store.find(id);
    const label = this.renderer.labelOf(id);
    if (!label || !item || isLocked(item)) return;
    const listeners = new AbortController();
    const { signal } = listeners;
    this.editing = { id, boardId: this.store.boardId, item, initial: typedText(label), labelAt, listeners };
    this.renderer.editingId = id;
    label.setAttribute("contenteditable", "plaintext-only");
    const fit = (): void => {
      label.toggleAttribute("data-empty", typedText(label) === "");
      this.renderer.fitLabel(id);
    };
    if (item.kind === "connector") {
      if (labelAt !== undefined) this.renderer.previewLabel(id, labelAt);
      fit();
      this.panTo(label);
    }
    label.focus({ preventScroll: true });
    selectContents(label);
    label.addEventListener("input", fit, { signal });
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

  /**
   * Call when the board changed, before it is drawn. If the item being edited was deleted, editing goes on in a copy:
   * were it to end, the next keys typed would be taken for shortcuts.
   */
  follow(): void {
    if (!this.editing) return;
    const item = this.store.find(this.editing.id);
    if (item) {
      this.editing.item = item;
      return;
    }
    const label = this.renderer.labelOf(this.editing.id);
    const cursor = label ? cursorIn(label) : Infinity;
    const copy = this.finish();
    if (!copy) return;
    this.store.select([copy.id]);
    this.start(copy.id);
    const copyLabel = this.renderer.labelOf(copy.id);
    if (copyLabel) setCursor(copyLabel, cursor);
  }

  /**
   * Ends editing, if any, and commits the edited text as one undo step. If the item was deleted meanwhile, the text
   * typed goes into a copy, which is returned.
   */
  finish(): BoxItem | undefined {
    const editing = this.editing;
    if (!editing) return;
    this.editing = undefined;
    editing.listeners.abort();
    this.renderer.editingId = undefined;
    const label = this.renderer.labelOf(editing.id);
    const text = typedText(label);
    const at = label ? this.boardPoint(label) : { x: 0, y: 0 };
    this.renderer.endLabelPreview(editing.id);
    label?.removeAttribute("contenteditable");
    label?.removeAttribute("data-empty");
    if (label && label === document.activeElement) label.blur();
    window.getSelection()?.removeAllRanges();
    if (editing.boardId !== this.store.boardId) return;
    if (!this.store.find(editing.id)) {
      if (text === editing.initial || text.trim() === "") {
        this.notify(t("Someone deleted the item you were editing."));
        return;
      }
      const copy = keptCopy(editing.item, text, at);
      this.store.commit([...this.store.items, copy]);
      this.notify(t("Someone deleted the item you were typing in. Your text was kept in a copy."));
      return copy;
    }
    const next = applyEdit(this.store.items, editing.id, text, editing.initial, editing.labelAt);
    if (next !== this.store.items) this.store.commit(next);
    else this.renderer.refreshLabel(editing.id);
  }

  /** The middle of `element` in board coordinates. */
  private boardPoint(element: HTMLElement): Point {
    const rect = element.getBoundingClientRect();
    const canvas = this.renderer.svg.getBoundingClientRect();
    const { x, y, zoom } = this.store.view;
    return { x: (rect.left + rect.width / 2 - canvas.left - x) / zoom, y: (rect.top + rect.height / 2 - canvas.top - y) / zoom };
  }

  /** Pans the board so a connector's label, which can be far from where the connector was double-clicked, is in view. */
  private panTo(label: HTMLElement): void {
    const rect = label.getBoundingClientRect();
    const canvas = this.renderer.svg.getBoundingClientRect();
    const dx = shiftIntoBand(rect.left, rect.right, canvas.left + LABEL_MARGIN, canvas.right - LABEL_MARGIN);
    const dy = shiftIntoBand(rect.top, rect.bottom, canvas.top + LABEL_MARGIN, canvas.bottom - LABEL_MARGIN);
    const { view } = this.store;
    if (dx !== 0 || dy !== 0) this.store.setView({ ...view, x: view.x + dx, y: view.y + dy });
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
