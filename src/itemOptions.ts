import { type ConnectorEnds, DEFAULT_LINE_WIDTH, fillOpacityOf, type Font, type Format, isLocked, type FrameItem, type Item, type ShapeItem, SEE_THROUGH_OPACITY, type ShapeKind } from "./model";
import { allHave, contentOf, formatAll, FORMATS, isFormattable, runsOf, withContent } from "./runs";

/**
 * One choice from the context bar's item options: arrowheads, kind of shape, see-through fill and outline (shapes and
 * frames), monospace font or a format for the whole label.
 */
export type ItemOption = OutlineOption | { ends: ConnectorEnds } | { shape: ShapeKind } | { seeThrough: boolean } | { mono: boolean } | { format: Format; on: boolean };

/** A choice for the line around shapes and frames; "default-outline" takes off whatever was chosen before. */
export type OutlineOption = { lineWidth: number } | { lineColor: string } | { dashed: boolean } | "default-outline";

/**
 * What the item options show for the editable `selected` items: `undefined` hides an option (nothing selected it
 * applies to), `null` marks a mixed selection, otherwise the value they share.
 */
export type OptionsState = {
  ends?: ConnectorEnds | null;
  shape?: ShapeKind | null;
  seeThrough?: boolean;
  mono?: boolean;
  /** `color` is "" for the default color. */
  outline?: { width: number | null; color: string | null; dashed: boolean | null };
  /** Whether all the text in all of them has each format. */
  formats?: Record<Format, boolean>;
};

const shared = <T>(values: T[]): T | null | undefined => (values.length === 0 ? undefined : values.every((v) => v === values[0]) ? values[0] : null);

const isOutlinedItem = (item: Item): item is ShapeItem | FrameItem => item.kind === "shape" || item.kind === "frame";

/** `item` with `option` applied to its outline; one that was off shows again once it gets a color or dashes. */
function applyOutline(item: ShapeItem | FrameItem, option: OutlineOption): Item {
  const { lineWidth, lineColor, lineStyle, ...rest } = item;
  const shown = lineWidth === 0 ? undefined : lineWidth;
  const next =
    option === "default-outline" ? {}
    : "lineWidth" in option ? { lineWidth: option.lineWidth === DEFAULT_LINE_WIDTH ? undefined : option.lineWidth, lineColor, lineStyle }
    : "lineColor" in option ? { lineWidth: shown, lineColor: option.lineColor, lineStyle }
    : { lineWidth: option.dashed ? shown : lineWidth, lineColor, lineStyle: option.dashed ? "dashed" : undefined };
  if (next.lineWidth === lineWidth && next.lineColor === lineColor && next.lineStyle === lineStyle) return item;
  return { ...rest, ...Object.fromEntries(Object.entries(next).filter(([, value]) => value !== undefined)) };
}

/** The item with `option` applied, or the same object when it does not apply or changes nothing. */
export function applyOption(item: Item, option: ItemOption): Item {
  if (isLocked(item)) return item;
  if (option === "default-outline" || "lineWidth" in option || "lineColor" in option || "dashed" in option) {
    return isOutlinedItem(item) ? applyOutline(item, option) : item;
  }
  if ("ends" in option) {
    if (item.kind !== "connector" || (item.ends ?? "end") === option.ends) return item;
    const { ends: _previous, ...rest } = item;
    return option.ends === "end" ? rest : { ...rest, ends: option.ends };
  }
  if ("shape" in option) return item.kind === "shape" && item.shape !== option.shape ? { ...item, shape: option.shape } : item;
  if ("seeThrough" in option) {
    if ((item.kind !== "shape" && item.kind !== "frame") || fillOpacityOf(item) < 1 === option.seeThrough) return item;
    if (option.seeThrough) return { ...item, fillOpacity: SEE_THROUGH_OPACITY };
    if (item.kind === "frame") return { ...item, fillOpacity: 1 };
    const { fillOpacity: _previous, ...rest } = item;
    return rest;
  }
  if ("format" in option) {
    if (!isFormattable(item)) return item;
    const runs = runsOf(item);
    if (runs.every((run) => (run.attributes?.[option.format] === true) === option.on)) return item;
    return withContent(item, contentOf(formatAll(runs, option.format, option.on)));
  }
  if (item.kind !== "sticky" && item.kind !== "text" && item.kind !== "shape") return item;
  if ((item.font === "mono") === option.mono) return item;
  const { font: _previous, ...rest } = item;
  const font: Font = "mono";
  return option.mono ? { ...rest, font } : rest;
}

/** The options' state for the editable items among `selected`; see `OptionsState`. */
export function optionsState(selected: Item[]): OptionsState {
  const editable = selected.filter((item) => !isLocked(item));
  const connectors = editable.flatMap((item) => (item.kind === "connector" ? [item] : []));
  const shapes = editable.flatMap((item) => (item.kind === "shape" ? [item] : []));
  const labelled = editable.filter((item) => item.kind === "sticky" || item.kind === "text" || item.kind === "shape");
  const filled = editable.filter(isOutlinedItem);
  const seeThrough = shared(filled.map((item) => fillOpacityOf(item) < 1));
  const mono = shared(labelled.map((item) => "font" in item && item.font === "mono"));
  const texts = editable.filter(isFormattable).map(runsOf).filter((runs) => runs.length > 0);
  const formats = Object.fromEntries(FORMATS.map((format) => [format, texts.every((runs) => allHave(runs, format))])) as Record<Format, boolean>;
  return {
    ends: shared(connectors.map((item) => item.ends ?? "end")),
    shape: shared(shapes.map((item) => item.shape)),
    seeThrough: seeThrough === undefined ? undefined : seeThrough === true,
    mono: mono === undefined ? undefined : mono === true,
    outline:
      filled.length === 0
        ? undefined
        : {
            width: shared(filled.map((item) => item.lineWidth ?? DEFAULT_LINE_WIDTH)) ?? null,
            color: shared(filled.map((item) => item.lineColor ?? "")) ?? null,
            dashed: shared(filled.map((item) => item.lineStyle === "dashed")) ?? null,
          },
    formats: texts.length === 0 ? undefined : formats,
  };
}
