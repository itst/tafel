export const ITEM_STYLES = `
.cell { width: 100%; height: 100%; box-sizing: border-box; display: flex; align-items: center; padding: 12px; overflow: hidden; }
.label { width: 100%; max-height: 100%; text-align: center; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.25; color: #212121; outline: none; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
.text .cell { align-items: flex-start; padding: 2px 4px; overflow: visible; }
.text .label { text-align: start; max-height: none; }
.label.mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; }
.frame .cell { align-items: flex-end; padding: 0 2px 6px; }
.frame .label { text-align: start; font-size: 15px; font-weight: 600; color: #455a64; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sticky-body { filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.18)); }
.shape-body { stroke: rgba(0, 0, 0, 0.35); stroke-width: 1.5; }
.shape-detail { fill: none; stroke: rgba(0, 0, 0, 0.35); stroke-width: 1.5; }
.frame-body { fill-opacity: 0.6; stroke: #b0bec5; stroke-width: 1.5; }
.ink-line { fill: none; stroke-linecap: round; stroke-linejoin: round; }
.ink-hit { fill: none; stroke: transparent; stroke-width: 14; }
.connector-line { fill: none; stroke-width: 2; }
.connector-hit { fill: none; stroke: transparent; stroke-width: 14; }
@media (pointer: coarse) { .ink-hit, .connector-hit { stroke-width: 32px; vector-effect: non-scaling-stroke; } }
.connector-label-box { overflow: visible; pointer-events: none; }
.connector-label { position: relative; top: 50%; transform: translateY(-50%); width: fit-content; min-width: 1ch; max-width: 100%; max-height: none; margin: 0 auto; box-sizing: border-box; padding: 2px 6px; border-radius: 4px; background: #ffffff; font-size: 14px; pointer-events: auto; }
.connector-label:empty:not([contenteditable]) { display: none; }
`;
