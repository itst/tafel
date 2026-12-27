import { markActive } from "./dom";
import { isShapeKind, type ShapeKind } from "./model";
import { svgElement } from "./render";
import { cloudPath, gridStep, SHAPE_ROWS, SHAPE_TITLES, shapeGeometry } from "./shapes";
import { read, write } from "./storage";
import type { Controller } from "./controller";

const LAST_SHAPE_KEY = "tafel:shape";
const ICON_CLOUD_BUMPS = 6;
const ICON_CLOUD_BUMP_RADIUS = 0.2;

/** Where each shape's icon sits in a 20 × 20 view box, so all icons look about the same size. */
const ICON_BOXES: Record<ShapeKind, [number, number, number, number]> = {
  rect: [3, 5, 14, 10],
  ellipse: [3, 5, 14, 10],
  triangle: [3, 3.5, 14, 13],
  diamond: [3, 3, 14, 14],
  cylinder: [4.5, 3, 11, 14],
  chevron: [2.5, 5, 15, 10],
  speech: [3, 3.5, 14, 13],
  cloud: [2, 4.5, 16, 11],
  star: [2.5, 2.5, 15, 14.5],
};

/** The short name of a shape: its tooltip up to the colon. */
export const shapeName = (shape: ShapeKind): string => SHAPE_TITLES[shape].split(":")[0];

/** Fills `svg` (20 × 20 view box) with the outline of `shape`. */
export function drawShapeIcon(svg: SVGSVGElement, shape: ShapeKind): void {
  const [x, y, w, h] = ICON_BOXES[shape];
  const geometry = shapeGeometry(shape, w, h, 2);
  const path = shape === "cloud" ? cloudPath(w, h, ICON_CLOUD_BUMPS, ICON_CLOUD_BUMP_RADIUS) : geometry.path;
  const { detail } = geometry;
  const transform = `translate(${x} ${y})`;
  svg.replaceChildren(svgElement("path", { d: path, transform }), ...(detail ? [svgElement("path", { d: detail, transform })] : []));
}

const iconSvg = (shape: ShapeKind): SVGSVGElement => {
  const svg = svgElement("svg", { viewBox: "0 0 20 20", "aria-hidden": "true" });
  drawShapeIcon(svg, shape);
  return svg;
};

export type ShapePicker = { setOpen(open: boolean): void; isOpen(): boolean; setCurrent(shape: ShapeKind | null): void };

/**
 * A 3 × 3 grid of shapes (basic, diagram, workshop) in `panel`, opened by `opener`'s owner via `setOpen`. Arrow keys
 * move through it; a choice, Escape, Tab or a press outside `panel` and `opener` closes it. `setCurrent` marks the
 * shape in use and draws it on the opener.
 */
export function setupShapePicker(opener: HTMLButtonElement, panel: HTMLElement, onPick: (shape: ShapeKind) => void): ShapePicker {
  const buttons: HTMLButtonElement[] = [];
  panel.replaceChildren(
    ...SHAPE_ROWS.map((row) => {
      const group = document.createElement("div");
      group.className = "shape-row";
      group.setAttribute("role", "group");
      group.setAttribute("aria-label", row.name);
      const name = document.createElement("span");
      name.className = "shape-row-name";
      name.textContent = row.name;
      group.append(
        name,
        ...row.shapes.map((shape) => {
          const button = document.createElement("button");
          button.dataset.shape = shape;
          button.title = SHAPE_TITLES[shape];
          button.setAttribute("aria-label", shapeName(shape));
          button.setAttribute("aria-pressed", "false");
          button.append(iconSvg(shape));
          button.addEventListener("click", () => {
            onPick(shape);
            setOpen(false);
          });
          buttons.push(button);
          return button;
        }),
      );
      return group;
    }),
  );
  const openerIcon = opener.querySelector("svg") ?? opener.appendChild(svgElement("svg", { viewBox: "0 0 20 20", "aria-hidden": "true" }));
  let open = false;
  function setOpen(next: boolean): void {
    open = next;
    panel.hidden = !next;
    opener.setAttribute("aria-expanded", String(next));
    if (next) (buttons.find((button) => button.getAttribute("aria-pressed") === "true") ?? buttons[0]).focus();
  }
  panel.addEventListener("keydown", (e) => {
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Tab") return setOpen(false);
    if (e.key === "Escape") {
      setOpen(false);
      opener.focus();
    } else if (at >= 0 && e.key.startsWith("Arrow")) {
      buttons[gridStep(at, e.key, buttons.length, 3)].focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  document.addEventListener("pointerdown", (e) => {
    if (open && !panel.contains(e.target as Node) && !opener.contains(e.target as Node)) setOpen(false);
  });
  return {
    setOpen,
    isOpen: () => open,
    setCurrent(shape) {
      for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.shape === shape));
      drawShapeIcon(openerIcon, shape ?? "rect");
    },
  };
}

/**
 * The toolbar's shape button: it arms the last shape used (remembered in this browser) and opens the picker, a
 * second click closes it; R and O still choose rectangle and ellipse directly.
 */
export function setupShapeTool(controller: Controller): void {
  const opener = document.querySelector<HTMLButtonElement>("#shape-tool-button")!;
  const panel = document.querySelector<HTMLElement>("#shape-tool-picker")!;
  const stored = read(LAST_SHAPE_KEY);
  let last: ShapeKind = isShapeKind(stored) ? stored : "rect";
  const picker = setupShapePicker(opener, panel, (shape) => controller.setTool(shape));
  picker.setCurrent(last);
  opener.addEventListener("click", () => {
    if (picker.isOpen()) return picker.setOpen(false);
    controller.setTool(last);
    picker.setOpen(true);
  });
  controller.onToolChange((tool) => {
    const active = isShapeKind(tool);
    markActive(opener, active);
    if (!active) return picker.setOpen(false);
    if (tool !== last) write(LAST_SHAPE_KEY, tool);
    last = tool;
    picker.setCurrent(tool);
  });
}
