import { center, type Box, type View } from "../board/model";

/** Screen px along each edge of the canvas covered by floating controls (toolbar, zoom bar). */
export type Insets = { top: number; right: number; bottom: number; left: number };

export const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** Screen px kept free between a fitted box and an uncovered canvas edge. */
export const FIT_PADDING = 60;
/** Screen px kept free between a fitted box and a control covering an edge. */
export const FIT_GAP = 16;
/** A side panel is ignored when it would leave a canvas narrower than this (screen px). */
export const MIN_FIT_WIDTH = 320;

/**
 * The part of a `width` × `height` canvas (screen px) a fitted box may fill: clear of the `covered` edges and of a
 * side panel `panel` px wide on the right, with a margin on every side. The panel is ignored when it would leave
 * less than `MIN_FIT_WIDTH` beside the covered edges, so on narrow screens the box goes under it.
 */
export function fitArea(width: number, height: number, covered: Insets, panel = 0): Box {
  const withPanel = Math.max(covered.right, panel);
  const right = width - covered.left - withPanel >= MIN_FIT_WIDTH ? withPanel : covered.right;
  const margin = (px: number): number => Math.max(FIT_PADDING, px + FIT_GAP);
  const x = margin(covered.left);
  const y = margin(covered.top);
  return { x, y, w: width - x - margin(right), h: height - y - margin(covered.bottom) };
}

/**
 * The smallest zoom at which someone brought to a frame (on joining, or for private writing) can still read notes.
 * A frame too large for that, as most are on a phone, is shown from its top left at this zoom, not whole.
 */
export const READABLE_ZOOM = 0.5;

/** The largest zoom someone going to a frame sees it at, so a small frame does not fill the window. */
export const JUMP_MAX_ZOOM = 1;

/**
 * The view showing `box` centred in `area` (screen px), as large as fits within `minZoom`..`maxZoom`. Along an axis
 * where `box` does not fit even at `minZoom`, the view shows the box's start (left or top) instead of its middle,
 * which on a sparse board may be empty.
 */
export function fitView(box: Box, area: Box, minZoom: number, maxZoom: number): View {
  const zoom = Math.min(maxZoom, Math.max(minZoom, Math.min(area.w / box.w, area.h / box.h)));
  const c = center(box);
  const place = (start: number, length: number, middle: number, areaStart: number, areaLength: number): number =>
    length * zoom > areaLength ? areaStart - start * zoom : areaStart + areaLength / 2 - middle * zoom;
  return { x: place(box.x, box.w, c.x, area.x, area.w), y: place(box.y, box.h, c.y, area.y, area.h), zoom };
}
