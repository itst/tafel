import { SHAPE_KINDS, isShapeKind, type Tool } from "../board/model";

/** The choices moderators have for what participants add; `undefined` is everything. */
export const TOOLSETS: Record<"all" | "notes" | "notesAndArrows", readonly Tool[] | undefined> = {
  all: undefined,
  notes: ["sticky"],
  notesAndArrows: ["sticky", "text", "connector"],
};
export type ToolsetName = keyof typeof TOOLSETS;

const TOOLS: ReadonlySet<string> = new Set<Tool>(["select", "sticky", "text", "frame", "pen", "connector", ...SHAPE_KINDS]);

/** A stored toolset; anything but a list of known tools counts as all tools. */
export function parseToolset(value: unknown): ReadonlySet<Tool> | undefined {
  if (!Array.isArray(value) || value.length === 0 || !value.every((tool) => typeof tool === "string" && TOOLS.has(tool))) return undefined;
  return new Set(value as Tool[]);
}

/** Whether `tool` is offered: always to someone not guided, always Select, and all shapes when one is listed. */
export function toolAllowed(tool: Tool, toolset: ReadonlySet<Tool> | undefined, guided: boolean): boolean {
  if (!guided || toolset === undefined || tool === "select" || toolset.has(tool)) return true;
  return isShapeKind(tool) && SHAPE_KINDS.some((shape) => toolset.has(shape));
}

/** The preset `toolset` equals, if any. */
export function toolsetName(toolset: ReadonlySet<Tool> | undefined): ToolsetName | undefined {
  return (Object.keys(TOOLSETS) as ToolsetName[]).find((name) => {
    const preset = TOOLSETS[name];
    if (preset === undefined || toolset === undefined) return preset === toolset;
    return preset.length === toolset.size && preset.every((tool) => toolset.has(tool));
  });
}
