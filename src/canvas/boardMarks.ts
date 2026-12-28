import { t } from "../i18n";
import { FRAME_TITLE_HEIGHT, isBoxItem, type BoxItem, type FrameItem, type Item, type Placed, type Point } from "../board/model";
import { outerBox } from "../board/rotation";
import type { Spacing } from "./snap";
import type { Peer } from "../board/store";
import { svgElement, type Attrs } from "./svg";
import type { VoteResult } from "../session/voting";

const CURSOR_PATH = "M0 0L0 17L4.5 12.5L8 20L11 18.7L7.6 11.5L13.5 11.5Z";
const CURSOR_CHAR_WIDTH = 7.2;
const SPACING_TICK = 5;
const LOCK_BADGE_SIZE = 16;
const LOCK_PATH = "M4 7V5a4 4 0 0 1 8 0v2M3 7h10v8H3z";

export type VoteBadge = { id: string; x: number; y: number; text: string };

/** One badge per existing box item with a positive total, anchored at the top right of the box around it. */
export function voteBadges(items: Item[], result: VoteResult): VoteBadge[] {
  const badges: VoteBadge[] = [];
  for (const item of items) {
    if (!isBoxItem(item) || !Object.hasOwn(result.totals, item.id)) continue;
    const total = result.totals[item.id];
    if (total > 0) {
      const { x, y, w } = outerBox(item);
      badges.push({ id: item.id, x: x + w, y, text: String(total) });
    }
  }
  return badges;
}

export function cursorMarker(peer: Peer & { cursor: Point }, zoom: number): SVGGElement {
  const label = svgElement("text", { x: 18, y: 30, class: "cursor-name" });
  label.textContent = peer.name;
  return svgElement(
    "g",
    { transform: `translate(${peer.cursor.x} ${peer.cursor.y}) scale(${1 / zoom})` },
    svgElement("path", { d: CURSOR_PATH, fill: peer.color, class: "cursor-arrow" }),
    svgElement("rect", {
      x: 12,
      y: 16,
      width: peer.name.length * CURSOR_CHAR_WIDTH + 12,
      height: 20,
      rx: 4,
      fill: peer.color,
    }),
    label,
  );
}

const VOTE_RED = "#e53935";
const VOTE_FONT = "system-ui, -apple-system, sans-serif";

function voteText(text: string, x: number, y: number, size: number, fill: string): SVGTextElement {
  const el = svgElement("text", {
    x,
    y,
    "text-anchor": "middle",
    "dominant-baseline": "central",
    "font-family": VOTE_FONT,
    "font-size": size,
    "font-weight": 700,
    fill,
    "pointer-events": "none",
  });
  el.textContent = text;
  return el;
}

/** Badges keep their screen size, so the live view scales them by 1/zoom; exports use zoom 1 (board scale). */
export function badgeTransform(badge: VoteBadge, zoom: number): string {
  return `translate(${badge.x} ${badge.y}) scale(${1 / zoom})`;
}

export function badgeMarker(badge: VoteBadge, zoom: number): SVGGElement {
  return svgElement(
    "g",
    { transform: badgeTransform(badge, zoom), class: "vote-badge", "data-vote-badge": badge.id },
    svgElement("circle", { r: 13, fill: VOTE_RED, stroke: "#ffffff", "stroke-width": 2 }),
    voteText(badge.text, 0, 0, 13, "#ffffff"),
  );
}

/** A total on the board, with its name and, for a finger, a larger area to press. */
export function pressable(badge: SVGGElement, coarse: boolean): SVGGElement {
  const title = svgElement("title");
  title.textContent = t("Show the ranking");
  badge.prepend(title);
  if (coarse) badge.append(svgElement("circle", { r: 22, fill: "transparent" }));
  return badge;
}

const NO_VOTES_LEFT = "#757575";

/**
 * Controls below an item: add (+), and with votes of your own their count and remove (minus). Adding is dimmed without
 * votes left. For a finger (`coarse`) the buttons are larger and would cover neighboring items side by side, so an
 * item with votes shows only their count until it is the `open` one.
 */
export function voteControl(item: BoxItem, own: number, canAdd: boolean, zoom: number, coarse: boolean, open: boolean): SVGGElement {
  const radius = coarse ? 22 : 13;
  const reach = coarse ? 46 : 30;
  const button = (cx: number, glyph: string, attrs: Attrs, enabled: boolean, quiet = false): SVGGElement =>
    svgElement(
      "g",
      { ...attrs, style: "cursor: pointer", opacity: enabled || coarse ? 1 : 0.4 },
      svgElement("circle", { cx, cy: 0, r: radius, fill: quiet ? "#ffffff" : enabled ? VOTE_RED : coarse ? NO_VOTES_LEFT : "#9e9e9e", stroke: "#ffffff", "stroke-width": 2 }),
      voteText(glyph, cx, 0, coarse ? 26 : 18, quiet ? VOTE_RED : "#ffffff"),
    );
  const count = voteText(String(own), 0, 0, coarse ? 18 : 14, "#212121");
  const add = (cx: number): SVGGElement => button(cx, "+", { class: "vote-add", "data-vote-add": item.id }, canAdd);
  const parts: SVGElement[] =
    own === 0 ? [add(0)]
    : coarse && !open ? [
        svgElement(
          "g",
          { class: "vote-own", "data-vote-open": item.id, style: "cursor: pointer" },
          svgElement("circle", { r: radius - 1.5, fill: "#ffffff", stroke: VOTE_RED, "stroke-width": 3 }),
          count,
        ),
      ]
    : [
        svgElement("rect", { x: -reach - radius - 3, y: -radius - 3, width: 2 * (reach + radius + 3), height: 2 * (radius + 3), rx: radius + 3, fill: "#ffffff", stroke: VOTE_RED, "stroke-width": 1.5 }),
        button(-reach, "\u2212", { class: "vote-remove", "data-vote-remove": item.id }, true, coarse),
        count,
        add(reach),
      ];
  const box = outerBox(item);
  return svgElement(
    "g",
    { transform: `translate(${box.x + box.w / 2} ${box.y + box.h}) scale(${1 / zoom}) translate(0 20)`, class: "vote-control", "data-vote-item": item.id },
    ...parts,
  );
}

const STEP_BUTTON_HEIGHT = 32;
const TOUCH_STEP_BUTTON_HEIGHT = 44;
const STEP_BUTTON_CHAR_WIDTH = 7.2;
const STEP_BUTTON_PADDING = 12;
/** Screen px left free between the button and the frame below it, where the title line is lower than the button. */
const STEP_BUTTON_LIFT = 2;

/** The width of the button with `label`, estimated from its length. */
export const stepButtonWidth = (label: string): number => Math.ceil(label.length * STEP_BUTTON_CHAR_WIDTH) + 2 * STEP_BUTTON_PADDING;

/** The button at the right end of a frame's title line, at the same size on the screen at every zoom; without a `width` it is as wide as high. */
export function stepButton(frame: FrameItem, text: string, width: number | undefined, zoom: number, coarse: boolean): SVGGElement {
  const h = coarse ? TOUCH_STEP_BUTTON_HEIGHT : STEP_BUTTON_HEIGHT;
  const w = width ?? h;
  const middle = -Math.max((FRAME_TITLE_HEIGHT / 2) * zoom, h / 2 + STEP_BUTTON_LIFT);
  const hint = t("Copy stickies to next step");
  const title = svgElement("title");
  title.textContent = hint;
  const label = svgElement("text", { x: -w / 2, y: middle, "text-anchor": "middle", "dominant-baseline": "central" });
  label.textContent = text;
  return svgElement(
    "g",
    { transform: `translate(${frame.x + frame.w} ${frame.y}) scale(${1 / zoom})`, class: "step-button", role: "button", "aria-label": hint, "data-step-button": frame.id },
    title,
    svgElement("rect", { x: -w, y: middle - h / 2, width: w, height: h, rx: 8 }),
    label,
  );
}

export function lockBadge(item: Placed, zoom: number): SVGGElement {
  const box = outerBox(item);
  const size = LOCK_BADGE_SIZE;
  return svgElement(
    "g",
    { transform: `translate(${box.x + box.w} ${box.y}) scale(${1 / zoom}) translate(${-size - 4} 4)`, class: "lock-badge" },
    svgElement("rect", { width: size, height: size, rx: 4 }),
    svgElement("path", { d: LOCK_PATH }),
  );
}

export function spacingMarker(spacing: Spacing, zoom: number): SVGGElement {
  const tick = SPACING_TICK / zoom;
  const along = (position: number, offset: number): Point =>
    spacing.axis === "x" ? { x: position, y: spacing.at + offset } : { x: spacing.at + offset, y: position };
  const line = (a: Point, b: Point): SVGLineElement =>
    svgElement("line", { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: "spacing" });
  const middle = along((spacing.from + spacing.to) / 2, 0);
  const label = svgElement("text", { class: "spacing-label", y: -6 });
  label.textContent = String(Math.round(spacing.to - spacing.from));
  return svgElement(
    "g",
    {},
    line(along(spacing.from, 0), along(spacing.to, 0)),
    line(along(spacing.from, -tick), along(spacing.from, tick)),
    line(along(spacing.to, -tick), along(spacing.to, tick)),
    svgElement("g", { transform: `translate(${middle.x} ${middle.y}) scale(${1 / zoom})` }, label),
  );
}
