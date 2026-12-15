import { createBoxItem, DEFAULT_SIZES, hasText, isLocked, newId, type BoxItem, type Format, type Item, type Point, type StickyItem } from "./model";
import { keyCommand } from "./keys";
import { insertPasted, readLabel, readRuns } from "./labelDom";
import { Listeners } from "./listeners";
import { removeItems, updateItems } from "./ops";
import type { Renderer } from "./render";
import { contentOf, isFormattable, runsOf, sameContent, withContent, type LabelContent } from "./runs";
import type { Store } from "./store";
import { shiftIntoBand } from "./touch";
import { t } from "./i18n";

/** Screen px kept between the edited text and the top of the canvas or the bottom of the visual viewport. */
const EDIT_MARGIN = 16;
/** Screen px from the canvas edges that a connector's label keeps when editing starts, so no toolbar covers it. */
const LABEL_MARGIN = 80;

/** The browser's command for each format. Deprecated, but nothing else formats text and keeps the browser's undo. */
const FORMAT_COMMANDS: Record<Format, string> = { bold: "bold", italic: "italic", strike: "strikeThrough" };
/** Input that would add what a label cannot hold, e.g. from a browser's menu or a keyboard's own shortcuts. */
const FOREIGN_INPUT = /^(format(?!(Bold|Italic|StrikeThrough)$)|insert(OrderedList|UnorderedList|HorizontalRule|Link)$)/;

/** Runs an editing command on the selection; false if the browser does not know it. */
const command = (name: string, value?: string): boolean => typeof document.execCommand === "function" && document.execCommand(name, false, value);

/** What was typed into the label of `item`, without the line break browsers add at the end. */
function typedContent(item: Item, label: HTMLElement | null): LabelContent {
  if (!label) return { text: "" };
  return isFormattable(item) ? readLabel(label) : { text: label.innerText.replace(/\n$/, "") };
}

/**
 * `items` with the text and formats of item `id` set to `typed`: a connector loses its label when it is blank, a text
 * item is removed when blank. `typed` equal to `initial`, the content when editing started, means nothing was typed:
 * the item then keeps its current content, which someone else may have changed meanwhile. `labelAt` is where a new
 * label of a connector was put; a label's position goes with it. Returns `items` itself when nothing changes.
 */
export function applyEdit(items: Item[], id: string, typed: LabelContent, initial?: LabelContent, labelAt?: number): Item[] {
  const item = items.find((candidate) => candidate.id === id);
  if (!item) return items;
  const current = contentOf(runsOf(item));
  const content = initial && sameContent(typed, initial) ? current : typed;
  const blank = content.text.trim() === "";
  const ids = new Set([id]);
  if (item.kind === "connector") {
    if (blank ? item.label === undefined : sameContent(content, current)) return items;
    const { label: _label, runs: _runs, labelAt: previousAt, ...rest } = item;
    const at = labelAt ?? previousAt;
    return updateItems(items, ids, () => (blank ? rest : { ...withContent(rest, content), ...(at === undefined ? {} : { labelAt: at }) }));
  }
  if (!hasText(item)) return items;
  if (item.kind === "text" && blank) return removeItems(items, ids);
  if (sameContent(content, current)) return items;
  return updateItems(items, ids, () => (isFormattable(item) ? withContent(item, content) : { ...item, text: content.text }));
}

/**
 * A new item holding `content`, typed into `item` while someone else deleted it: looks like `item`, but is not locked
 * or in its group. For a frame or connector, which would bring back more than the text, it is a note around `at`.
 */
export function keptCopy(item: Item, content: LabelContent, at: Point): BoxItem {
  if (item.kind === "connector" || !isFormattable(item)) {
    const { w, h } = DEFAULT_SIZES.sticky;
    return withContent(createBoxItem("sticky", { x: at.x - w / 2, y: at.y - h / 2, w, h }) as StickyItem, content);
  }
  const { locked: _locked, group: _group, ...look } = item;
  return withContent({ ...look, id: newId() }, content);
}

/** How many characters of `label`, line breaks included, are before the cursor; all of them if it is elsewhere. */
function cursorIn(label: HTMLElement): number {
  const selection = window.getSelection();
  if (!selection?.focusNode || !label.contains(selection.focusNode)) return Infinity;
  const before = document.createRange();
  before.selectNodeContents(label);
  before.setEnd(selection.focusNode, selection.focusOffset);
  return contentOf(readRuns(before.cloneContents())).text.length;
}

/** Puts the cursor after `offset` characters of a label as `drawLabel` draws it. */
function setCursor(label: HTMLElement, offset: number): void {
  const texts = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
  let left = offset;
  let last: Text | undefined;
  for (let node = texts.nextNode(); node instanceof Text; node = texts.nextNode()) {
    last = node;
    if (left <= node.length) break;
    left -= node.length;
  }
  if (last) window.getSelection()?.collapse(last, Math.min(left, last.length));
}

/** Puts the cursor where something was dropped. */
function setCursorAt({ clientX, clientY }: DragEvent): void {
  const position = document.caretPositionFromPoint?.(clientX, clientY);
  const range = position ? undefined : document.caretRangeFromPoint?.(clientX, clientY);
  if (position) window.getSelection()?.collapse(position.offsetNode, position.offset);
  else if (range) window.getSelection()?.collapse(range.startContainer, range.startOffset);
}

function selectContents(element: HTMLElement): void {
  const range = document.createRange();
  range.selectNodeContents(element);
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
}

/** Edits the label of a box item or connector in place and commits the new text and formats as one undo step when editing ends. */
export class TextEditor {
  /** The item being edited as it was last seen, its content when editing started, where its new label was put, and the listeners that end with the edit. */
  private editing?: { id: string; boardId: string; item: Item; initial: LabelContent; labelAt?: number; listeners: AbortController };
  private readonly formatChanges = new Listeners();

  constructor(
    private readonly store: Store,
    private readonly renderer: Renderer,
    private readonly notify: (message: string) => void,
  ) {}

  get editingId(): string | undefined {
    return this.editing?.id;
  }

  /** Which formats the selected text has, or the text typed next; undefined unless a label is edited that can have any. */
  get formats(): Record<Format, boolean> | undefined {
    if (!this.editing || !isFormattable(this.editing.item)) return undefined;
    const isOn = (format: Format): boolean => typeof document.queryCommandState === "function" && document.queryCommandState(FORMAT_COMMANDS[format]);
    return { bold: isOn("bold"), italic: isOn("italic"), strike: isOn("strike") };
  }

  /** Calls `listener` whenever `formats` may have changed. */
  onFormatsChange(listener: () => void): void {
    this.formatChanges.add(listener);
  }

  /** Sets `format` on the selected text, or on what is typed next, or takes it off. */
  toggleFormat(format: Format): void {
    if (!this.formats) return;
    command(FORMAT_COMMANDS[format]);
    this.formatChanges.emit();
  }

  /** Starts editing the text or label of item `id`, unless it has no label or is locked; a connector's new label goes to `labelAt`. */
  start(id: string, labelAt?: number): void {
    const item = this.store.find(id);
    const label = this.renderer.labelOf(id);
    if (!label || !item || isLocked(item)) return;
    const listeners = new AbortController();
    const { signal } = listeners;
    this.editing = { id, boardId: this.store.boardId, item, initial: typedContent(item, label), labelAt, listeners };
    this.renderer.editingId = id;
    const formattable = isFormattable(item);
    label.setAttribute("contenteditable", formattable ? "true" : "plaintext-only");
    const fit = (): void => {
      label.toggleAttribute("data-empty", typedContent(item, label).text === "");
      this.renderer.fitLabel(id);
    };
    if (item.kind === "connector") {
      if (labelAt !== undefined) this.renderer.previewLabel(id, labelAt);
      fit();
      this.panTo(label);
    }
    label.focus({ preventScroll: true });
    selectContents(label);
    if (formattable) this.startFormatting(label, signal);
    this.formatChanges.emit();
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

  /** Lets the browser format the text of `label`, and keeps out what a label cannot hold: other formats, blocks and foreign HTML. */
  private startFormatting(label: HTMLElement, signal: AbortSignal): void {
    command("styleWithCSS", "false");
    const changed = (): void => this.formatChanges.emit();
    document.addEventListener("selectionchange", changed, { signal });
    label.addEventListener("input", changed, { signal });
    label.addEventListener(
      "beforeinput",
      (e) => {
        if (e.inputType === "insertParagraph") {
          e.preventDefault();
          if (!command("insertLineBreak")) command("insertHTML", "<br>");
        } else if (FOREIGN_INPUT.test(e.inputType)) e.preventDefault();
      },
      { signal },
    );
    label.addEventListener(
      "keydown",
      (e) => {
        const mod = e.metaKey || e.ctrlKey;
        const pressed = keyCommand({ key: e.key, code: e.code, shift: e.shiftKey, mod, alt: e.altKey, selected: 1 });
        if (pressed?.type === "format") {
          e.preventDefault();
          this.toggleFormat(pressed.format);
        } else if (mod && e.key.toLowerCase() === "u") e.preventDefault();
      },
      { signal },
    );
    const insert = (data: DataTransfer | null): void => insertPasted(label, data?.getData("text/plain") ?? "", data?.getData("text/html") ?? "");
    label.addEventListener(
      "paste",
      (e) => {
        e.preventDefault();
        insert(e.clipboardData);
      },
      { signal },
    );
    label.addEventListener(
      "drop",
      (e) => {
        // Files are for the board, which turns them into items.
        if (!e.dataTransfer || e.dataTransfer.files.length > 0 || e.dataTransfer.getData("text/plain") === "") return;
        e.preventDefault();
        e.stopPropagation();
        setCursorAt(e);
        insert(e.dataTransfer);
      },
      { signal },
    );
    // Text dragged within the label would be dropped as a copy of itself.
    label.addEventListener("dragstart", (e) => e.preventDefault(), { signal });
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
    const content = typedContent(editing.item, label);
    const at = label ? this.boardPoint(label) : { x: 0, y: 0 };
    this.renderer.endLabelPreview(editing.id);
    label?.removeAttribute("contenteditable");
    label?.removeAttribute("data-empty");
    if (label && label === document.activeElement) label.blur();
    window.getSelection()?.removeAllRanges();
    this.formatChanges.emit();
    if (editing.boardId !== this.store.boardId) return;
    if (!this.store.find(editing.id)) {
      if (sameContent(content, editing.initial) || content.text.trim() === "") {
        this.notify(t("Someone deleted the item you were editing."));
        return;
      }
      const copy = keptCopy(editing.item, content, at);
      this.store.commit([...this.store.items, copy]);
      this.notify(t("Someone deleted the item you were typing in. Your text was kept in a copy."));
      return copy;
    }
    const next = applyEdit(this.store.items, editing.id, content, editing.initial, editing.labelAt);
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
