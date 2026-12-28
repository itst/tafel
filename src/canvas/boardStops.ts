import { colorName } from "../board/colorNames";
import { frameOutline, frameTitle, readingOrder } from "../board/frameIndex";
import { t, tn } from "../i18n";
import { boundsOf, center, containsBox, frameBox, intersects, isBoxItem, isLocked, textOf, type Box, type BoxItem, type ConnectorItem, type FrameItem, type Item } from "../board/model";
import { shapeName } from "../board/shapes";

/** What Tab selects at once: one item, or all items of a group. */
export type Stop = {
  items: Item[];
  box: Box;
  /** The innermost frame around it, if any. */
  frame?: FrameItem;
};

const MAX_SPOKEN_TEXT = 300;

const boxOf = (item: BoxItem): Box => (item.kind === "frame" ? frameBox(item) : item);

/** The smallest of `frames` that holds the middle of `box`. */
function frameAround(frames: FrameItem[], box: Box): FrameItem | undefined {
  const middle = { ...center(box), w: 0, h: 0 };
  let around: FrameItem | undefined;
  for (const frame of frames) {
    if (containsBox(frameBox(frame), middle) && (!around || frame.w * frame.h < around.w * around.h)) around = frame;
  }
  return around;
}

/** The box items other than frames as stops, a group as one, in z-order. */
function looseStops(items: BoxItem[], frames: FrameItem[]): Stop[] {
  const groups = new Map<string, BoxItem[]>();
  for (const item of items) {
    const key = item.group === undefined ? `item ${item.id}` : `group ${item.group}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return [...groups.values()].flatMap((members) => {
    if (members.length === 1 && members[0].kind === "frame") return [];
    const box = boundsOf(members.map(boxOf))!;
    const outer = frames.filter((frame) => !members.includes(frame));
    return [{ items: members, box, frame: frameAround(outer, box) }];
  });
}

/**
 * What Tab goes through, in order: what lies outside all frames, then frame by frame as the Frames panel lists them,
 * each in reading order; connectors follow the item they start from. Items in `unseen` are left out.
 */
export function boardStops(items: Item[], unseen: ReadonlySet<string>): Stop[] {
  const seen = items.filter((item) => !unseen.has(item.id));
  const boxes = seen.filter(isBoxItem);
  const frames = boxes.filter((item): item is FrameItem => item.kind === "frame");
  const loose = looseStops(boxes, frames);
  const grouped = new Set(loose.flatMap((stop) => stop.items.map((item) => item.id)));
  const inside = new Map<string | undefined, Stop[]>();
  for (const stop of loose) inside.set(stop.frame?.id, [...(inside.get(stop.frame?.id) ?? []), stop]);
  const within = (id?: string): Stop[] => readingOrder((inside.get(id) ?? []).map((stop, index) => ({ stop, box: stop.box, index }))).map(({ stop }) => stop);
  const frameById = new Map(frames.map((frame) => [frame.id, frame]));
  const boxStops = [
    ...within(),
    ...frameOutline(frames).flatMap((entry) => {
      const frame = frameById.get(entry.id)!;
      const parent = entry.parent === undefined ? undefined : frameById.get(entry.parent);
      return [...(grouped.has(entry.id) ? [] : [{ items: [frame], box: frameBox(frame), frame: parent }]), ...within(entry.id)];
    }),
  ];
  return withConnectors(boxStops, seen.filter((item) => item.kind === "connector"), new Map(boxes.map((item) => [item.id, item])));
}

function withConnectors(stops: Stop[], connectors: ConnectorItem[], boxes: ReadonlyMap<string, BoxItem>): Stop[] {
  const leaving = new Map<string, Stop[]>();
  const lost: Stop[] = [];
  for (const connector of connectors) {
    const ends = [connector.from, connector.to].flatMap((id) => boxes.get(id) ?? []);
    const box = boundsOf(ends.map(boxOf));
    if (!box) continue;
    const stop = { items: [connector], box };
    if (boxes.has(connector.from)) leaving.set(connector.from, [...(leaving.get(connector.from) ?? []), stop]);
    else lost.push(stop);
  }
  return [...stops.flatMap((stop) => [stop, ...stop.items.flatMap((item) => leaving.get(item.id) ?? [])]), ...lost];
}

/**
 * The stop after the selected one, or before it with `back`; undefined at the end, where the focus leaves the board.
 * From several selected stops it goes to the first of them, with `back` to the last.
 */
export function nextStop(stops: Stop[], selection: ReadonlySet<string>, back: boolean): Stop | undefined {
  const at = stops.flatMap((stop, index) => (stop.items.some((item) => selection.has(item.id)) ? [index] : []));
  if (at.length === 0) return stops.at(back ? -1 : 0);
  if (at.length > 1) return stops[back ? at.at(-1)! : at[0]];
  return stops[at[0] + (back ? -1 : 1)];
}

/** Where someone starts who looks at `visible`: the first stop wholly in view, else the first partly in view, else the first. */
export function firstStop(stops: Stop[], visible: Box): Stop | undefined {
  return (
    stops.find((stop) => containsBox(visible, stop.box)) ??
    stops.find((stop) => stop.items[0].kind !== "frame" && intersects(visible, stop.box)) ??
    stops[0]
  );
}

const spokenText = (item: Item): string => {
  const text = textOf(item).replace(/\s+/g, " ").trim();
  return text.length > MAX_SPOKEN_TEXT ? `${text.slice(0, MAX_SPOKEN_TEXT)}…` : text;
};

function kindOf(item: Item): string {
  switch (item.kind) {
    case "sticky":
      return t("Sticky note");
    case "text":
      return t("Text");
    case "frame":
      return t("Frame");
    case "shape":
      return shapeName(item.shape);
    case "ink":
      return t("Drawing");
    case "image":
      return t("Image");
    case "icon":
      return t("Icon");
    case "connector":
      return t("Connector");
  }
}

function connectorName(connector: ConnectorItem, items: Item[]): string {
  const [from, to] = [connector.from, connector.to].map((id) => items.find((item) => item.id === id));
  if (!from || !to) return kindOf(connector);
  return t("Connector from “{from}” to “{to}”", { from: spokenText(from) || kindOf(from), to: spokenText(to) || kindOf(to) });
}

/** The color of a note or shape in words; none if it has no name. */
function colorOf(item: Item): string {
  if (item.kind !== "sticky" && item.kind !== "shape") return "";
  const name = colorName(item.color);
  return name === item.color ? "" : name;
}

/** What a screen reader says when `stop`, one of `stops`, gets selected; `items` are all of the board. */
export function describeStop(stops: Stop[], stop: Stop, items: Item[]): string {
  const [first] = stop.items;
  const what =
    stop.items.length > 1 ? [tn(stop.items.length, "Group of 1 item", "Group of {count} items")]
    : first.kind === "connector" ? [connectorName(first, items)]
    : [kindOf(first), colorOf(first)];
  return [
    ...what,
    ...stop.items.map(spokenText),
    stop.frame ? t("in {frame}", { frame: frameTitle(stop.frame) }) : "",
    stop.items.every(isLocked) ? t("locked") : "",
    t("{at} of {count}", { at: stops.indexOf(stop) + 1, count: stops.length }),
  ]
    .filter((part) => part !== "")
    .join(", ");
}
