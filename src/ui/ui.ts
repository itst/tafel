import { $, markActive } from "../dom";
import { colorName } from "../board/colorNames";
import type { Controller } from "../canvas/controller";
import { isTypingTarget, ZOOM_STEP } from "../canvas/keys";
import { closesOnEscape } from "./escape";
import { arrangeUnits, type ArrangeAction } from "../board/arrange";
import { lockGroupState } from "../board/groups";
import { type ColorTarget, optionsState, type OptionsState, sharedColors } from "../canvas/itemOptions";
import { latestPerFrame } from "../frameBatch";
import { whenChanged } from "../memo";
import { setupShapePicker, setupShapeTool } from "./shapePicker";
import type { Insets } from "../canvas/fit";
import { SMALL_WINDOW } from "./sidePanel";
import { splittable } from "../board/splitNote";
import { exportJson, exportPdf, exportPng, exportSvg, boardsIn } from "../board/io";
import {
  type Font,
  namedFont,
  type FontSizedItem,
  hasFontSize,
  INK_COLORS,
  MORE_FILL_COLORS,
  MORE_INK_COLORS,
  STICKY_COLORS,
  type ConnectorEnds,
  type ConnectorRoute,
  type Format,
  type Item,
  type Tool,
} from "../board/model";
import type { Renderer } from "../canvas/render";
import type { Store } from "../board/store";
import { templates } from "../board/templates";
import { setupBoardsMenu, type BoardsMenu, type BoardsSource } from "./boardsMenu";
import { setupMenu } from "./menu";
import { createToast, type ShowToast } from "./toast";
import { completed, type Workspace } from "../board/workspace";
import { language, LANGUAGES, rememberLanguage, t, tn, type Language } from "../i18n";
import { saveThenReload } from "./updateBar";
import { STANDARD_FAMILY } from "../canvas/itemStyles";
import { nextAngle, parseAngle } from "../board/rotation";
import { familyOf, onRelayFonts, relayFonts } from "../sharing/relayFonts";
import { userGuideUrl } from "./userGuide";
import { setupDuplicateDialog } from "./duplicateDialog";
import { ask, tell } from "./ask";

const MORE_COLORS_HOVER_MS = 500;
const MORE_COLORS_LEAVE_MS = 250;

/** Wires the static HTML chrome (top bar, toolbar, context bar, zoom bar) to the app. */
export function setupUi(workspace: Workspace, controller: Controller, renderer: Renderer): void {
  const showToast = createToast($<HTMLElement>("#toast"));
  controller.onNotice(showToast);
  controller.voteResults = () => workspace.facilitation.voting.results;
  workspace.onSaveError(() => showToast(t("Tafel could not save this board in this browser, maybe because storage is full. Export it to keep a copy.")));
  workspace.onReadError(() => showToast(t("Tafel could not read the board: this browser did not let it. Try again in a moment.")));
  workspace.onDeletedElsewhere((name) => showToast(t("“{name}” was deleted in another tab.", { name })));
  let overLimitTold = "";
  workspace.store.subscribe(() => {
    const count = workspace.store.overLimit;
    const telling = count > 0 ? `${workspace.current.id} ${count}` : "";
    if (telling === overLimitTold) return;
    overLimitTold = telling;
    if (count === 0) return;
    showToast(
      tn(
        count,
        "This board holds more than it can show: 1 item is hidden and missing from exports. Remove something to see it.",
        "This board holds more than it can show: {count} items are hidden and missing from exports. Remove something to see them.",
      ),
    );
  });
  workspace.confirmLeaving((name) =>
    ask({
      title: t("Leave this board and lose the latest changes?"),
      text: t("The latest changes to “{name}” could not be saved in this browser.", { name }),
      action: t("Leave and lose them"),
      stay: t("Stay on this board"),
    }),
  );
  measureCoveredEdges(controller, renderer);
  const boards = setupBoardsMenu(boardsSource(workspace));
  setupActions(workspace, controller, renderer, showToast, boards);
  setupBarMenus();
  setupHelpShortcuts();
  setupSwatches("fill", STICKY_COLORS, MORE_FILL_COLORS, controller);
  setupSwatches("stroke", INK_COLORS, MORE_INK_COLORS, controller);
  setupContextBar(workspace.store, controller, renderer);
  setupBoardControls(workspace, controller, showToast, boards);
  setupLanguage(workspace, showToast);
  controller.setTool(controller.tool);
}

/**
 * The language picker in the help dialog. A language applies from the next page load, since texts are read once at
 * startup; choosing one saves the board and reloads. If saving fails the page stays, and the choice applies later.
 */
function setupLanguage(workspace: Workspace, showToast: ShowToast): void {
  const select = $<HTMLSelectElement>("#language-select");
  select.replaceChildren(...LANGUAGES.map(({ code, name }) => new Option(name, code, false, code === language)));
  for (const option of select.options) option.lang = option.value;
  select.addEventListener("change", () => {
    rememberLanguage(select.value as Language);
    void saveThenReload({
      blur: () => select.blur(),
      save: () => workspace.saveNow(),
      reload: () => location.reload(),
      failed: (error) => {
        console.error("Tafel could not save the board before reloading", error);
        showToast(t("Tafel could not save this board. Export it before reloading."));
      },
    });
  });
}

/**
 * Tells the controller what the bars and the Frames panel cover, so fitting the view keeps clear of them. A small
 * window opens the panel over the board for a moment, so there they do not count.
 */
function measureCoveredEdges(controller: Controller, renderer: Renderer): void {
  const toolbar = $<HTMLElement>(".toolbar");
  const zoomBar = $<HTMLElement>(".zoombar");
  const strip = $<HTMLElement>("#session-strip");
  const rail = $<HTMLElement>(".panel-rail");
  const framesPanel = $<HTMLElement>("#frames-panel");
  const small = matchMedia(SMALL_WINDOW);
  const edges = (): Insets => {
    const canvas = renderer.svg.getBoundingClientRect();
    return {
      top: Math.max(0, strip.getBoundingClientRect().bottom - canvas.top),
      right: rail.offsetWidth === 0 ? 0 : Math.max(0, canvas.right - rail.getBoundingClientRect().left),
      bottom: Math.max(0, canvas.bottom - zoomBar.getBoundingClientRect().top),
      left: Math.max(0, toolbar.getBoundingClientRect().right - canvas.left),
    };
  };
  const sidePanel = (): number =>
    small.matches || framesPanel.hidden ? 0 : renderer.svg.getBoundingClientRect().right - framesPanel.getBoundingClientRect().left;
  controller.viewport.setCovered(edges, sidePanel);
}

/** The buttons with a `data-action` attribute, and the tool buttons. */
function setupActions(workspace: Workspace, controller: Controller, renderer: Renderer, showToast: ShowToast, boards: BoardsMenu): void {
  const { store } = workspace;
  const importInput = $<HTMLInputElement>("#import-input");
  const imageInput = $<HTMLInputElement>("#image-input");
  const helpDialog = $<HTMLDialogElement>("#help-dialog");
  const shortcutsDialog = $<HTMLDialogElement>("#shortcuts-dialog");
  const newDialog = $<HTMLDialogElement>("#new-dialog");

  const exportImage = async (format: typeof exportPng): Promise<void> => {
    try {
      if (!(await format(store.name, store.items, renderer))) showToast(t("The board is empty: there is nothing to export."));
    } catch (error) {
      console.error("Tafel: export failed", error);
      showToast(t("Export failed. Try Export SVG instead, or a smaller board."));
    }
  };

  const actions: Record<string, () => void | Promise<void>> = {
    "new-board": () => {
      newDialog.returnValue = "";
      newDialog.showModal();
    },
    "rename-board": () => boards.startRename(),
    "duplicate-board": setupDuplicateDialog(
      {
        get items() {
          return store.items;
        },
        get concealed() {
          return store.concealed;
        },
        duplicate: (kept) => workspace.duplicate(kept),
      },
      () => boards.startRename(),
    ),
    "delete-board": async () => {
      const { id } = workspace.current;
      const sure = await ask({ title: t("Delete the board “{name}”?", { name: store.name }), text: t("This can't be undone."), action: t("Delete board") });
      if (sure) await completed(workspace.remove(id));
    },
    undo: () => store.undo(),
    edit: () => controller.editSelection(),
    copy: () => controller.copySelection(),
    paste: () => controller.pasteFromClipboard(),
    "select-all": () => controller.selectAll(),
    "select-several": () => controller.setSelectSeveral(!controller.selectingSeveral),
    redo: () => store.redo(),
    import: () => importInput.click(),
    "export-json": () => exportJson(store.name, store.items),
    "export-svg": () => exportSvg(store.name, store.items, renderer),
    "export-png": () => exportImage(exportPng),
    "export-pdf": () => exportImage(exportPdf),
    "split-note": () => controller.splitSelection(),
    image: () => imageInput.click(),
    front: () => controller.bringSelectionToFront(),
    back: () => controller.sendSelectionToBack(),
    duplicate: () => controller.duplicateSelection(),
    delete: () => controller.deleteSelection(),
    lock: () => controller.toggleLockSelection(),
    unlock: () => controller.toggleLockSelection(),
    group: () => controller.groupSelection(),
    ungroup: () => controller.ungroupSelection(),
    "font-smaller": () => controller.setItemOption({ fontSizeStep: -1 }),
    "font-larger": () => controller.setItemOption({ fontSizeStep: 1 }),
    "zoom-in": () => controller.viewport.zoomBy(ZOOM_STEP),
    "zoom-out": () => controller.viewport.zoomBy(1 / ZOOM_STEP),
    "zoom-reset": () => controller.viewport.resetZoom(),
    fit: () => controller.viewport.fitToContent(),
    help: () => helpDialog.showModal(),
    "user-guide": () => void window.open(userGuideUrl(language), "_blank", "noopener"),
    shortcuts: () => {
      helpDialog.close();
      shortcutsDialog.showModal();
    },
  };
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-action]")) {
    const action = actions[button.dataset.action ?? ""];
    button.addEventListener("click", () => void action());
  }

  setupHistoryButtons(store);

  const toolButtons = document.querySelectorAll<HTMLButtonElement>("[data-tool]");
  for (const button of toolButtons) {
    button.addEventListener("click", () => controller.setTool(button.dataset.tool as Tool));
  }
  controller.onToolChange((tool) => {
    for (const button of toolButtons) markActive(button, button.dataset.tool === tool);
  });
  setupShapeTool(controller);
  const shapeTool = $<HTMLElement>(".shape-tool");
  const imageButton = $<HTMLButtonElement>('.toolbar [data-action="image"]');
  const toolsLimited = $<HTMLButtonElement>("#tools-limited");
  const announceLimit = (): void => controller.notify(t("The moderator has limited the tools for now"));
  toolsLimited.addEventListener("click", announceLimit);
  let wasLimited = false;
  const showAllowedTools = whenChanged((limited: boolean, _allowed: string) => {
    for (const button of toolButtons) button.hidden = !store.allowsTool(button.dataset.tool as Tool);
    shapeTool.hidden = !store.allowsTool("rect");
    imageButton.hidden = store.toolsLimited;
    toolsLimited.hidden = !store.toolsLimited;
    if (limited && !wasLimited) announceLimit();
    wasLimited = limited;
  });
  const allowedKey = (): string => [...toolButtons].map((button) => Number(store.allowsTool(button.dataset.tool as Tool))).join("");
  store.subscribe(() => showAllowedTools(store.toolsLimited, allowedKey()));
}

/**
 * Shows on the Undo and Redo buttons whether there is something to undo or redo. They stay pressable: a press while a
 * label is being edited first commits it, and that is then undone. The undo stack changes just after the store tells of
 * a change, so they follow in the next frame.
 */
function setupHistoryButtons(store: Store): void {
  const mark = (action: "undo" | "redo", possible: boolean): void => {
    for (const button of document.querySelectorAll(`[data-action="${action}"]`)) button.setAttribute("aria-disabled", String(!possible));
  };
  const show = whenChanged((canUndo: boolean, canRedo: boolean) => {
    mark("undo", canUndo);
    mark("redo", canRedo);
  });
  const update = latestPerFrame<void>(() => show(store.canUndo, store.canRedo));
  store.subscribe(() => update.push());
  update.push();
}

/** The Boards and Help menus: each opens on its button, moves with the arrow keys, closes on Escape, Tab, a choice or a press outside. */
function setupBarMenus(): void {
  setupMenu($<HTMLButtonElement>("#boards-button"), $<HTMLElement>("#boards-menu"));
  setupMenu($<HTMLButtonElement>("#help-button"), $<HTMLElement>("#help-menu"));
}

/** The boards of this browser as the Boards menu reads them. */
function boardsSource(workspace: Workspace): BoardsSource {
  return {
    get list() {
      return workspace.list.map(({ id, name, keys }) => ({ id, name, shared: keys !== undefined }));
    },
    get currentId() {
      return workspace.current.id;
    },
    get name() {
      return workspace.store.name;
    },
    open: (id) => void completed(workspace.open(id)),
    rename: (name) => workspace.store.rename(name),
    onChange: (listener) => workspace.onChange(listener),
  };
}

/** `?` opens the help, Ctrl/⌘ + `/` the keyboard shortcuts. */
function setupHelpShortcuts(): void {
  const helpDialog = $<HTMLDialogElement>("#help-dialog");
  const shortcutsDialog = $<HTMLDialogElement>("#shortcuts-dialog");
  window.addEventListener("keydown", (e) => {
    if (isTypingTarget(e.target) || document.querySelector("dialog[open]")) return;
    const dialog = e.key === "/" && (e.metaKey || e.ctrlKey) ? shortcutsDialog : e.key === "?" ? helpDialog : undefined;
    if (!dialog) return;
    e.preventDefault();
    dialog.showModal();
  });
}

/**
 * The main colors, plus a panel of more colors that opens after hovering the row (or focusing into it), or, on
 * touch screens, with the row's "more colors" button; choosing a color or pressing elsewhere closes it again.
 */
function setupSwatches(target: ColorTarget, colors: string[], more: string[], controller: Controller): void {
  const row = $<HTMLElement>(`.swatches[data-target="${target}"]`);
  const swatch = (color: string): HTMLButtonElement => {
    const button = document.createElement("button");
    button.style.background = color;
    button.title = colorName(color);
    button.dataset.color = color;
    button.addEventListener("click", () => controller.setItemOption({ color, target }));
    return button;
  };
  const panel = document.createElement("div");
  panel.className = "swatches-more";
  panel.hidden = true;
  panel.append(...more.map(swatch));
  const moreButton = document.createElement("button");
  moreButton.className = "more-colors touch-only";
  moreButton.textContent = "+";
  moreButton.title = t("More colors");
  moreButton.setAttribute("aria-label", t("More colors"));
  moreButton.setAttribute("aria-expanded", "false");
  row.prepend(...colors.map(swatch), moreButton, panel);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const layer = closesOnEscape(() => setOpen(false, 0), panel);
  const setOpen = (open: boolean, delay: number): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      panel.hidden = !open;
      layer.set(open);
      moreButton.setAttribute("aria-expanded", String(open));
    }, delay);
  };
  moreButton.addEventListener("click", () => setOpen(panel.hidden === true, 0));
  panel.addEventListener("click", (e) => {
    if (e.target instanceof HTMLButtonElement && moreButton.offsetParent !== null) setOpen(false, 0);
  });
  document.addEventListener("pointerdown", (e) => {
    if (!panel.hidden && !row.contains(e.target as Node)) setOpen(false, 0);
  });
  row.addEventListener("pointerenter", (e) => {
    if (e.pointerType === "mouse") setOpen(true, panel.hidden ? MORE_COLORS_HOVER_MS : 0);
  });
  row.addEventListener("pointerleave", (e) => {
    if (e.pointerType === "mouse") setOpen(false, MORE_COLORS_LEAVE_MS);
  });
  row.addEventListener("focusin", (e) => {
    if (e.target instanceof Element && e.target.matches(":focus-visible")) setOpen(true, 0);
  });
  row.addEventListener("focusout", (e) => {
    if (!(e.relatedTarget instanceof Node && row.contains(e.relatedTarget))) setOpen(false, 0);
  });
}

/**
 * The context bar shows what applies to the selection and tool: swatches, selection actions, text size, arrange,
 * lock and group, connector route; what is needed least is behind More. Also keeps the zoom label and the empty-board hint current.
 */
function setupContextBar(store: Store, controller: Controller, renderer: Renderer): void {
  const contextBar = $<HTMLElement>(".contextbar");
  const fillSwatches = $<HTMLElement>('.swatches[data-target="fill"]');
  const strokeSwatches = $<HTMLElement>('.swatches[data-target="stroke"]');
  const selectionActions = $<HTMLElement>(".selection-actions");
  const editButton = $<HTMLButtonElement>('[data-action="edit"]');
  const zoomLabel = $<HTMLElement>("#zoom-label");
  const emptyHint = $<HTMLElement>("#empty-hint");
  const selectSeveralButton = $<HTMLButtonElement>('[data-action="select-several"]');
  controller.onSelectSeveralChange((on) => selectSeveralButton.setAttribute("aria-pressed", String(on)));
  const renderFontSize = setupFontSize(renderer);
  const renderArrange = setupArrangePanel(store, controller);
  const renderFont = setupFontPanel(store, controller);
  const renderOutline = setupOutlinePanel(store, controller);
  const renderRotate = setupRotatePanel(store, controller);
  const renderLockGroup = setupLockGroup(store);
  const splitButton = $<HTMLButtonElement>('[data-action="split-note"]');
  const renderRoute = setupRouteButtons(controller);
  const renderOptions = setupItemOptions(controller);
  const renderFormats = setupFormatButtons(controller);
  const renderMore = setupMore(store, contextBar);
  const renderColorButton = setupColorButton(store, contextBar);

  const renderSelection = whenChanged(
    (_items: Item[], _selection: ReadonlySet<string>, _tool: Tool, _route: ConnectorRoute, _ends: ConnectorEnds) => {
      const selected = store.items.filter((item) => store.selection.has(item.id));
      const state = optionsState(selected);
      fillSwatches.hidden = !state.colors.fill;
      strokeSwatches.hidden = controller.tool !== "pen" && !state.colors.stroke;
      selectionActions.hidden = store.selection.size === 0;
      editButton.hidden = !controller.canEditSelection();
      renderFontSize(state, selected);
      renderArrange();
      renderFont(state);
      renderOutline(state);
      renderRotate(state, selected);
      renderLockGroup();
      splitButton.hidden = !splittable(store.items, store.selection);
      const routeHidden = renderRoute(state);
      const optionsHidden = renderOptions(state, selected);
      const formatsHidden = renderFormats();
      renderMore();
      renderColorButton(selected);
      contextBar.hidden = fillSwatches.hidden && strokeSwatches.hidden && selectionActions.hidden && routeHidden && optionsHidden && formatsHidden;
      emptyHint.hidden = store.items.length > 0;
    },
  );
  const render = (): void => {
    zoomLabel.textContent = `${Math.round(store.view.zoom * 100)}%`;
    renderSelection(store.items, store.selection, controller.tool, controller.connectorRoute, controller.connectorEnds);
  };
  controller.onToolChange(render);
  store.subscribe(render);
}

/**
 * The More button. In small windows it shows everything but colors, Edit and Delete in the bar, until the selection
 * changes; the styles leave that out while the bar is `short`. In larger ones it opens a menu with what is needed
 * least and takes the focus, which a choice, Escape and a press elsewhere close too; turning keeps it open. A press on
 * More does not take the focus from a label being edited, which would end the edit. Returns the render function.
 */
function setupMore(store: Store, contextBar: HTMLElement): () => void {
  const button = $<HTMLButtonElement>("#bar-more");
  const menu = $<HTMLElement>(".bar-menu");
  const small = matchMedia(SMALL_WINDOW);
  let expanded = false;
  let lastSelection = store.selection;
  const layer = closesOnEscape(() => {
    closeMenu();
    button.focus();
  });
  const render = (): void => {
    if (store.selection !== lastSelection) expanded = false;
    layer.set(expanded && !small.matches);
    lastSelection = store.selection;
    menu.hidden = [...menu.children].every((child) => (child as HTMLElement).hidden);
    button.setAttribute("aria-expanded", String(expanded));
    contextBar.classList.toggle("short", store.selection.size > 0 && !expanded);
  };
  const closeMenu = (): void => {
    if (!expanded || small.matches) return;
    expanded = false;
    render();
  };
  for (const press of ["pointerdown", "mousedown"]) button.addEventListener(press, (e) => e.preventDefault());
  button.addEventListener("click", () => {
    expanded = !expanded;
    render();
    if (expanded && !small.matches && !isTypingTarget(document.activeElement)) focusInto(menu);
  });
  menu.addEventListener("click", (e) => {
    if (!(e.target as Element).closest("[data-action]") || small.matches) return;
    closeMenu();
    button.focus();
  });
  document.addEventListener("pointerdown", (e) => {
    if (!menu.contains(e.target as Node) && !button.contains(e.target as Node)) closeMenu();
  });
  return render;
}

/**
 * In small windows the colors of a selection are behind one button that shows the current color, so the bar keeps to
 * one row. Choosing a color or another selection puts them away again. Marks the current color in every window.
 * Returns the render function.
 */
function setupColorButton(store: Store, contextBar: HTMLElement): (selected: Item[]) => void {
  const button = $<HTMLButtonElement>("#bar-color");
  const dot = $<HTMLElement>("#bar-color-dot");
  const swatches = [...contextBar.querySelectorAll<HTMLButtonElement>(".swatches button[data-color]")];
  let open = false;
  let lastSelection = store.selection;
  const show = (): void => {
    button.setAttribute("aria-expanded", String(open));
    contextBar.classList.toggle("colors-away", !button.hidden && !open);
  };
  for (const press of ["pointerdown", "mousedown"]) button.addEventListener(press, (e) => e.preventDefault());
  button.addEventListener("click", () => {
    open = !open;
    show();
  });
  for (const swatch of swatches) {
    swatch.addEventListener("click", () => {
      open = false;
      show();
    });
  }
  return (selected) => {
    if (store.selection !== lastSelection) open = false;
    lastSelection = store.selection;
    const colors = sharedColors(selected);
    const applying = [colors.fill, colors.stroke].filter((color) => color !== undefined);
    button.hidden = applying.length === 0;
    const only = applying.length === 1 ? applying[0] : null;
    dot.style.background = only ?? "";
    dot.classList.toggle("mixed", only === null);
    for (const swatch of swatches) {
      const target = swatch.closest<HTMLElement>(".swatches")!.dataset.target as ColorTarget;
      swatch.setAttribute("aria-pressed", String(colors[target] === swatch.dataset.color));
    }
    show();
  };
}

/** The text size of the selection, with buttons that step it; returns the render function. */
function setupFontSize(renderer: Renderer): (state: OptionsState, selected: Item[]) => void {
  const group = $<HTMLElement>(".font-size");
  const label = $<HTMLElement>("#font-size-label");
  const smaller = $<HTMLButtonElement>('[data-action="font-smaller"]');
  const larger = $<HTMLButtonElement>('[data-action="font-larger"]');
  let only: FontSizedItem | undefined;
  label.addEventListener("pointerenter", () => {
    const shown = only && renderer.fittedSize(only.id);
    label.title = only && shown && shown < only.fontSize ? t("Shrunk to {size} to fit", { size: shown }) : t("Text size");
  });
  return ({ fontSize }, selected) => {
    const sized = selected.filter(hasFontSize);
    only = sized.length === 1 ? sized[0] : undefined;
    group.hidden = fontSize === undefined;
    const size = fontSize?.size ?? null;
    label.textContent = size === null ? "–" : String(Math.round(size));
    smaller.disabled = fontSize?.smallest === true;
    larger.disabled = fontSize?.largest === true;
  };
}

/** `value` of a `data-arrange` attribute, such as `align:left`, `distribute:x`, `grid` or `same-size`. */
function arrangeActionOf(value: string): ArrangeAction {
  const [kind, arg] = value.split(":");
  if (kind === "align") return { align: arg as Extract<ArrangeAction, { align: unknown }>["align"] };
  if (kind === "distribute") return { distribute: arg === "y" ? "y" : "x" };
  return kind === "grid" ? "grid" : "same-size";
}

/** Moves the focus to the choice in use in `panel`, or to its first button. */
function focusInto(panel: HTMLElement): void {
  const buttons = [...panel.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")].filter((button) => button.offsetParent !== null);
  (buttons.find((button) => button.getAttribute("aria-pressed") === "true") ?? buttons[0])?.focus();
}

/**
 * Lets `toggle` open and close `panel`, which takes the focus when it opens. Escape, a press outside `group` and
 * another selection close it too, and Escape gives the focus back to `toggle`. Returns what closes it, and what shows or hides the whole `group` whenever the selection bar is rendered.
 */
function setupPanel(store: Store, group: HTMLElement, toggle: HTMLButtonElement, panel: HTMLElement): { close: () => void; show: (applies: boolean) => void } {
  const layer = closesOnEscape(() => {
    setOpen(false);
    toggle.focus();
  }, panel);
  const setOpen = (open: boolean): void => {
    panel.hidden = !open;
    layer.set(open);
    toggle.setAttribute("aria-expanded", String(open));
  };
  toggle.addEventListener("click", () => {
    setOpen(panel.hidden === true);
    if (!panel.hidden) focusInto(panel);
  });
  document.addEventListener("pointerdown", (e) => {
    if (!group.contains(e.target as Node)) setOpen(false);
  });
  let lastSelection = store.selection;
  return {
    close: () => setOpen(false),
    show: (applies) => {
      group.hidden = !applies;
      if (store.selection !== lastSelection || !applies) setOpen(false);
      lastSelection = store.selection;
    },
  };
}

/** The Font panel for selected notes, text and shapes; it closes after a choice and when the selection changes. Returns the render function. */
function setupFontPanel(store: Store, controller: Controller): (state: OptionsState) => void {
  const group = $<HTMLElement>(".font-choice");
  const panel = $<HTMLElement>(".font-panel");
  const toggle = $<HTMLButtonElement>("#font-toggle");
  const { close, show } = setupPanel(store, group, toggle, panel);
  const wire = (button: HTMLButtonElement): void =>
    button.addEventListener("click", () => {
      controller.setItemOption({ font: button.dataset.font as Font });
      close();
      toggle.focus();
    });
  const buttons = [...panel.querySelectorAll<HTMLButtonElement>("[data-font]")];
  buttons.forEach(wire);
  let shown: OptionsState["font"];
  const mark = (): void => {
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.font === shown));
  };
  onRelayFonts(() => {
    const added = relayFonts().map(({ name }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.font = namedFont(name);
      button.textContent = button.title = name;
      button.style.fontFamily = `${familyOf(name)}, ${STANDARD_FAMILY}`;
      wire(button);
      return button;
    });
    panel.append(...added);
    buttons.push(...added);
    mark();
  });
  return ({ font }) => {
    shown = font;
    mark();
    show(font !== undefined);
  };
}

/** The Outline panel for selected shapes and frames; it closes when the selection changes. Returns the render function. */
function setupOutlinePanel(store: Store, controller: Controller): (state: OptionsState) => void {
  const group = $<HTMLElement>(".outline");
  const panel = $<HTMLElement>(".outline-panel");
  const { show } = setupPanel(store, group, $<HTMLButtonElement>("#outline-toggle"), panel);
  const widths = [...panel.querySelectorAll<HTMLButtonElement>("[data-line-width]")];
  const styles = [...panel.querySelectorAll<HTMLButtonElement>("[data-dashed]")];
  const colors = [...INK_COLORS, ...MORE_INK_COLORS].map((color) => {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.color = color;
    button.style.background = color;
    button.title = colorName(color);
    button.addEventListener("click", () => controller.setItemOption({ lineColor: color }));
    return button;
  });
  $<HTMLElement>(".outline-colors").append(...colors);
  for (const button of widths) button.addEventListener("click", () => controller.setItemOption({ lineWidth: Number(button.dataset.lineWidth) }));
  for (const button of styles) button.addEventListener("click", () => controller.setItemOption({ dashed: button.dataset.dashed === "true" }));
  $<HTMLButtonElement>("#outline-default").addEventListener("click", () => controller.setItemOption("default-outline"));
  return ({ outline }) => {
    show(outline !== undefined);
    for (const button of widths) button.setAttribute("aria-pressed", String(Number(button.dataset.lineWidth) === outline?.width));
    for (const button of styles) button.setAttribute("aria-pressed", String(outline?.width !== 0 && button.dataset.dashed === String(outline?.dashed)));
    for (const button of colors) button.setAttribute("aria-pressed", String(outline?.width !== 0 && button.dataset.color === outline?.color));
  };
}

/**
 * The Rotate panel for one selected item that can turn; it closes when the selection changes. A typed angle goes to
 * the item that was selected when the field got the focus, also if leaving the field selects another one. Returns the
 * render function.
 */
function setupRotatePanel(store: Store, controller: Controller): (state: OptionsState, selected: Item[]) => void {
  const group = $<HTMLElement>(".rotate");
  const panel = $<HTMLElement>(".rotate-panel");
  const input = $<HTMLInputElement>("#angle-input");
  const { show } = setupPanel(store, group, $<HTMLButtonElement>("#rotate-toggle"), panel);
  let typing: { id: string; typed: boolean } | undefined;
  let turnable: { id: string; angle: number } | undefined;
  const showAngle = (): void => {
    if (!typing?.typed) input.value = `${Math.round(turnable?.angle ?? 0)}°`;
  };
  const apply = (): void => {
    const angle = typing?.typed ? parseAngle(input.value) : undefined;
    const id = typing?.id;
    if (typing) typing.typed = false;
    if (id !== undefined && angle !== undefined) controller.setAngle(id, angle);
    showAngle();
  };
  for (const button of panel.querySelectorAll<HTMLButtonElement>("[data-turn]")) {
    button.addEventListener("click", () => {
      if (turnable) controller.setAngle(turnable.id, nextAngle(turnable.angle, button.dataset.turn === "1" ? 1 : -1));
    });
  }
  input.addEventListener("focus", () => {
    typing = turnable && { id: turnable.id, typed: false };
    input.select();
  });
  input.addEventListener("input", () => {
    if (typing) typing.typed = true;
  });
  input.addEventListener("blur", () => {
    apply();
    typing = undefined;
  });
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== "Escape") return;
    if (e.key === "Escape" && !typing?.typed) return;
    if (e.key === "Escape") {
      e.stopPropagation();
      if (typing) typing.typed = false;
      showAngle();
    } else apply();
    input.select();
  });
  return ({ angle }, selected) => {
    turnable = angle === undefined ? undefined : { id: selected[0].id, angle };
    showAngle();
    show(turnable !== undefined);
  };
}

/** The Arrange panel, shown for two or more units; it closes when the selection changes. Returns the render function. */
function setupArrangePanel(store: Store, controller: Controller): () => void {
  const group = $<HTMLElement>(".arrange");
  const panel = $<HTMLElement>(".arrange-panel");
  const { show } = setupPanel(store, group, $<HTMLButtonElement>("#arrange-toggle"), panel);
  for (const button of panel.querySelectorAll<HTMLButtonElement>("[data-arrange]")) {
    button.addEventListener("click", () => controller.arrangeSelection(arrangeActionOf(button.dataset.arrange ?? "")));
  }
  const distributeButtons = panel.querySelectorAll<HTMLButtonElement>('[data-arrange^="distribute"]');
  return () => {
    const units = arrangeUnits(store.items, store.selection).length;
    show(units >= 2);
    for (const button of distributeButtons) button.disabled = units < 3;
  };
}

/** Lock, Unlock, Group and Ungroup per `lockGroupState`; editing buttons hide while everything selected is locked. */
function setupLockGroup(store: Store): () => void {
  const lockButton = $<HTMLButtonElement>('[data-action="lock"]');
  const unlockButton = $<HTMLButtonElement>('[data-action="unlock"]');
  const groupButton = $<HTMLButtonElement>('[data-action="group"]');
  const ungroupButton = $<HTMLButtonElement>('[data-action="ungroup"]');
  const editOnlyButtons = ["front", "back", "delete"].map((action) => $<HTMLButtonElement>(`[data-action="${action}"]`));
  return () => {
    const state = lockGroupState(store.items, store.selection, store.canUnlock);
    lockButton.hidden = state.allLocked;
    unlockButton.hidden = !state.allLocked || !state.canToggleLock;
    groupButton.hidden = !state.canGroup;
    ungroupButton.hidden = !state.canUngroup;
    for (const button of editOnlyButtons) button.hidden = state.allLocked;
  };
}

/**
 * The connector route buttons, shown for selected connectors and in the connector tool; they mark the route of the
 * selected connectors (none if they differ) or the one new connectors get. Returns a render function that says
 * whether the buttons are hidden.
 */
function setupRouteButtons(controller: Controller): (state: OptionsState) => boolean {
  const group = $<HTMLElement>(".connector-route");
  const buttons = [...group.querySelectorAll<HTMLButtonElement>("[data-route]")];
  for (const button of buttons) {
    button.addEventListener("click", () => controller.setItemOption({ route: button.dataset.route as ConnectorRoute }));
  }
  return ({ route }) => {
    group.hidden = route === undefined && controller.tool !== "connector";
    const shown = route === undefined ? controller.connectorRoute : route;
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.route === shown));
    return group.hidden;
  };
}

/**
 * Bold, italic and strikethrough, for the text selected while a label is edited, else for whole labels. A press does
 * not take the focus from the label being edited, which would end the edit. Returns a
 * render function that says whether they are hidden.
 */
function setupFormatButtons(controller: Controller): () => boolean {
  const group = $<HTMLElement>(".text-formats");
  const buttons = [...group.querySelectorAll<HTMLButtonElement>("[data-format]")].map((button) => ({ button, format: button.dataset.format as Format }));
  for (const { button, format } of buttons) {
    for (const press of ["pointerdown", "mousedown"]) button.addEventListener(press, (e) => e.preventDefault());
    button.addEventListener("click", () => controller.toggleFormat(format));
  }
  const render = (): boolean => {
    const state = controller.formatState();
    group.hidden = state === undefined;
    for (const { button, format } of buttons) button.setAttribute("aria-pressed", String(state?.[format] === true));
    return group.hidden;
  };
  controller.onFormatsChange(render);
  return render;
}

/**
 * The item options: arrowheads (for selected connectors and in the connector tool, like the route buttons), kind of
 * shape, see-through fill (for shapes and frames), which stands with the colors and shows the current one. Returns a
 * render function that says whether all of them are hidden.
 */
function setupItemOptions(controller: Controller): (state: OptionsState, selected: Item[]) => boolean {
  const endsGroup = $<HTMLElement>(".connector-ends");
  const shapeGroup = $<HTMLElement>(".shape-kind");
  const endButtons = [...endsGroup.querySelectorAll<HTMLButtonElement>("[data-ends]")];
  const shapeButton = shapeGroup.querySelector<HTMLButtonElement>(".shape-kind-button")!;
  const shapePicker = setupShapePicker(shapeButton, shapeGroup.querySelector<HTMLElement>(".shape-picker")!, (shape) =>
    controller.setItemOption({ shape }),
  );
  shapeButton.addEventListener("click", () => shapePicker.setOpen(!shapePicker.isOpen()));
  const seeThrough = $<HTMLButtonElement>('[data-option="see-through"]');
  for (const button of endButtons) button.addEventListener("click", () => controller.setItemOption({ ends: button.dataset.ends as ConnectorEnds }));
  const pressed = (button: HTMLButtonElement): boolean => button.getAttribute("aria-pressed") === "true";
  seeThrough.addEventListener("click", () => controller.setItemOption({ seeThrough: !pressed(seeThrough) }));
  return (state, selected) => {
    const connectorTool = controller.tool === "connector";
    endsGroup.hidden = state.ends === undefined && !connectorTool;
    const ends = state.ends === undefined ? controller.connectorEnds : state.ends;
    for (const button of endButtons) button.setAttribute("aria-pressed", String(button.dataset.ends === ends));
    shapeGroup.hidden = state.shape === undefined;
    if (shapeGroup.hidden) shapePicker.setOpen(false);
    else shapePicker.setCurrent(state.shape ?? null);
    seeThrough.hidden = state.seeThrough === undefined;
    seeThrough.setAttribute("aria-pressed", String(state.seeThrough === true));
    seeThrough.style.setProperty("--fill", sharedColors(selected).fill ?? "transparent");
    return endsGroup.hidden && shapeGroup.hidden && seeThrough.hidden;
  };
}

/** The New dialog with its templates, and the import and image file inputs. */
function setupBoardControls(workspace: Workspace, controller: Controller, showToast: ShowToast, boards: BoardsMenu): void {
  const newDialog = $<HTMLDialogElement>("#new-dialog");
  const templateList = $<HTMLElement>("#template-list");
  const importInput = $<HTMLInputElement>("#import-input");
  const imageInput = $<HTMLInputElement>("#image-input");

  templateList.append(
    ...templates.map((template, index) => {
      const button = document.createElement("button");
      button.value = String(index);
      const part = (className: string, text: string): HTMLElement => {
        const element = document.createElement("span");
        element.className = className;
        element.textContent = text;
        return element;
      };
      button.append(part("template-name", template.name));
      if (template.minutes) button.append(part("template-minutes", t("{minutes} min", { minutes: template.minutes })));
      button.append(part("template-description", template.description));
      return button;
    }),
  );
  newDialog.addEventListener("close", async () => {
    const choice = newDialog.returnValue;
    if (choice === "blank") {
      if (await completed(workspace.create())) boards.startRename();
      return;
    }
    const template = templates[Number(choice)];
    if (!template) return;
    const board = await template.load();
    if (await completed(workspace.create(board.name, board.items))) controller.viewport.fitToContent();
  });

  const tellFailed = (error: Error): Promise<void> => tell(t("This file could not be imported"), error.message);
  importInput.addEventListener("change", async () => {
    const files = [...(importInput.files ?? [])];
    importInput.value = "";
    for (const file of files) {
      let skipped = 0;
      for (const read of (await boardsIn(file).catch(tellFailed)) ?? []) {
        const board = await read().catch(tellFailed);
        if (!board) continue;
        if (!(await completed(workspace.create(board.name, board.items)))) return;
        skipped += board.skipped;
      }
      if (skipped > 0) {
        showToast(tn(skipped, "1 item in {file} could not be imported.", "{count} items in {file} could not be imported.", { file: file.name }));
      }
    }
    controller.viewport.fitToContent();
  });
  imageInput.addEventListener("change", () => {
    const files = [...(imageInput.files ?? [])];
    imageInput.value = "";
    void controller.insertImages(files);
  });
}
