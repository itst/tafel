import { lineWidthOf, type FrameItem, type IconItem, type InkItem, type ShapeItem } from "../board/model";
import { shapeGeometry } from "../board/shapes";
import { svgElement, type Attrs } from "./svg";
import { iconPaths } from "../board/svgIcon";

const SHAPE_LINE_COLOR = "rgba(0, 0, 0, 0.35)";
const FRAME_LINE_COLOR = "#b0bec5";

/** The line around a shape or frame. Dashes grow with a thick line, so that gaps stay visible. */
export function lineAttrs(item: ShapeItem | FrameItem): Attrs {
  const width = lineWidthOf(item);
  if (width === 0) return { stroke: "none" };
  const dash = Math.max(6, width * 3);
  return {
    stroke: item.lineColor ?? (item.kind === "frame" ? FRAME_LINE_COLOR : SHAPE_LINE_COLOR),
    "stroke-width": width,
    ...(item.lineStyle === "dashed" ? { "stroke-dasharray": `${dash} ${(dash * 2) / 3}` } : {}),
  };
}

/** The body of a shape (see `shapeGeometry`), with its fill made see-through by `fillOpacity`, plus any detail stroke. */
export function shapeBody(item: ShapeItem): SVGElement[] {
  const { path, detail } = shapeGeometry(item.shape, item.w, item.h);
  const attrs: Attrs = { class: "shape-body", fill: item.color, ...(item.fillOpacity === undefined ? {} : { "fill-opacity": item.fillOpacity }), ...lineAttrs(item) };
  return [svgElement("path", { d: path, ...attrs }), ...(detail ? [svgElement("path", { d: detail, class: "shape-detail", ...lineAttrs(item) })] : [])];
}

/** An icon's paths, built one by one from its checked fields and clipped to the area it shows. */
export function iconDrawing(item: IconItem): SVGElement {
  const paths = (data: string, rule: string): SVGElement[] =>
    iconPaths(data).map((d) => svgElement("path", { d, fill: item.color, "fill-rule": rule }));
  return svgElement(
    "svg",
    { width: item.w, height: item.h, viewBox: `${item.vx} ${item.vy} ${item.vw} ${item.vh}`, preserveAspectRatio: "none" },
    ...paths(item.path, "nonzero"),
    ...paths(item.evenOddPath, "evenodd"),
  );
}

/**
 * The nested svg of an ink item. An axis with no extent (size or view size 0, e.g. a perfectly straight stroke from
 * an import) would disable rendering, so it is drawn 1:1 in a 1 px band around its middle instead.
 */
export function inkViewport(item: Pick<InkItem, "w" | "h" | "vw" | "vh">): Attrs {
  const axis = (size: number, view: number): [number, number, number, number] =>
    size > 0 && view > 0 ? [0, size, 0, view] : [size / 2 - 0.5, 1, view / 2 - 0.5, 1];
  const [x, width, vx, vw] = axis(item.w, item.vw);
  const [y, height, vy, vh] = axis(item.h, item.vh);
  return { x, y, width, height, viewBox: `${vx} ${vy} ${vw} ${vh}` };
}
