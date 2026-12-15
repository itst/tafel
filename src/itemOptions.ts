import { type ConnectorEnds, fillOpacityOf, type Font, type Format, isLocked, type Item, SEE_THROUGH_OPACITY, type ShapeKind } from "./model";
import { allHave, contentOf, formatAll, FORMATS, isFormattable, runsOf, withContent } from "./runs";

/**
 * One choice from the context bar's item options: arrowheads, shape outline, see-through fill (shapes and frames),
 * monospace font or a format for the whole label.
 */
export type ItemOption = { ends: ConnectorEnds } | { shape: ShapeKind } | { seeThrough: boolean } | { mono: boolean } | { format: Format; on: boolean };

/**
 * What the item options show for the editable `selected` items: `undefined` hides an option (nothing selected it
 * applies to), `null` marks a mixed selection, otherwise the value they share.
 */
export type OptionsState = {
  ends?: ConnectorEnds | null;
  shape?: ShapeKind | null;
  seeThrough?: boolean;
  mono?: boolean;
  /** Whether all the text in all of them has each format. */
  formats?: Record<Format, boolean>;
};

const shared = <T>(values: T[]): T | null | undefined => (values.length === 0 ? undefined : values.every((v) => v === values[0]) ? values[0] : null);

/** The item with `option` applied, or the same object when it does not apply or changes nothing. */
export function applyOption(item: Item, option: ItemOption): Item {
  if (isLocked(item)) return item;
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
  const filled = editable.flatMap((item) => (item.kind === "shape" || item.kind === "frame" ? [item] : []));
  const seeThrough = shared(filled.map((item) => fillOpacityOf(item) < 1));
  const mono = shared(labelled.map((item) => "font" in item && item.font === "mono"));
  const texts = editable.filter(isFormattable).map(runsOf).filter((runs) => runs.length > 0);
  const formats = Object.fromEntries(FORMATS.map((format) => [format, texts.every((runs) => allHave(runs, format))])) as Record<Format, boolean>;
  return {
    ends: shared(connectors.map((item) => item.ends ?? "end")),
    shape: shared(shapes.map((item) => item.shape)),
    seeThrough: seeThrough === undefined ? undefined : seeThrough === true,
    mono: mono === undefined ? undefined : mono === true,
    formats: texts.length === 0 ? undefined : formats,
  };
}
