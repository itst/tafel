import type { Drawable, Overlay, Renderer } from "../src/canvas/render";

/** Draws a board of which a test only gives what matters to it: unscaled, with nothing selected or hidden and nobody else there. */
export function draw(renderer: Renderer, board: Partial<Drawable> & Pick<Drawable, "items">, overlay: Overlay = {}): void {
  const none: ReadonlySet<string> = new Set();
  renderer.render({ view: { x: 0, y: 0, zoom: 1 }, selection: none, peers: [], concealed: none, covered: none, hiddenFrames: none, ...board }, overlay);
}
