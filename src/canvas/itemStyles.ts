import { HANDWRITING } from "../../shared/protocol";

export const STANDARD_FAMILY = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/**
 * The fonts are those of the device, since the local version carries no font files; only for Handwriting a relay brings
 * one along (`public/handwriting`). Georgia comes with Windows, macOS
 * and iOS, and Android shows its own serif for it. No handwriting font is on all of them; those named have a real bold.
 * Their letters are taller than the usual line, as those of a relay's fonts (`.named`) may be, so both keep the line
 * height of the font: else no size would seem to fit.
 */
export const ITEM_STYLES = `
.cell { width: 100%; height: 100%; box-sizing: border-box; display: flex; align-items: center; padding: 12px; overflow: hidden; }
.label { width: 100%; max-height: 100%; text-align: center; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.25; color: #212121; outline: none; font-family: ${STANDARD_FAMILY}; }
.text .cell { align-items: flex-start; padding: 2px 4px; overflow: visible; }
.text foreignObject { overflow: visible; }
.text .label { text-align: start; max-height: none; }
.label b { font-weight: 700; }
.label i { font-style: italic; }
.label s { text-decoration: line-through; }
.label.mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace; }
.label.serif { font-family: Georgia, "Noto Serif", "Times New Roman", serif; }
.label.hand { font-family: "${HANDWRITING}", "Segoe Print", Noteworthy, "Bradley Hand", cursive; }
.label.hand, .label.named { line-height: normal; }
.frame .cell { align-items: flex-end; padding: 0 2px 6px; }
.frame .label { text-align: start; font-size: 28px; font-weight: 600; color: #455a64; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sticky-body { filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.18)); }
.shape-detail { fill: none; }
.concealed { display: none; }
.frame.covered .frame-body { fill-opacity: 1; stroke-dasharray: 6 4; }
.frame-note { font: 600 13px system-ui, sans-serif; fill: #607d8b; pointer-events: none; }
.frame.covered .frame-note { font-size: 18px; }
.ink-line { fill: none; stroke-linecap: round; stroke-linejoin: round; }
.ink-hit { fill: none; stroke: transparent; stroke-width: 14; }
.icon-hit { fill: none; pointer-events: all; }
.connector-line { fill: none; stroke-width: 2; }
.connector-hit { fill: none; stroke: transparent; stroke-width: 14; }
@media (pointer: coarse) { .ink-hit, .connector-hit { stroke-width: 32px; vector-effect: non-scaling-stroke; } }
.connector-label-box { overflow: visible; pointer-events: none; }
.connector .cell { justify-content: center; padding: 0; overflow: visible; }
.connector-label { flex: none; width: fit-content; min-width: 1ch; max-width: 100%; max-height: none; box-sizing: border-box; padding: 2px 6px; border-radius: 4px; background: #ffffff; font-size: 14px; pointer-events: auto; }
.connector-label:empty:not([contenteditable]) { display: none; }
`;
