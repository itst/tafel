import type { Box } from "./model";

const CELL = 256;
/** Boxes or areas touching more cells than this are not looked up by cell. */
const MAX_CELLS = 64;

type Cells = { x0: number; x1: number; y0: number; y1: number; count: number };

function cellsOf({ x, y, w, h }: Box): Cells {
  const [x0, x1] = [Math.floor(x / CELL), Math.floor((x + w) / CELL)];
  const [y0, y1] = [Math.floor(y / CELL), Math.floor((y + h) / CELL)];
  return { x0, x1, y0, y1, count: (x1 - x0 + 1) * (y1 - y0 + 1) };
}

/** Finds the few of many boxes near an area without looking at all of them. */
export class BoxGrid<T extends Box> {
  private readonly cells = new Map<string, T[]>();
  private readonly large: T[] = [];

  constructor(private readonly boxes: T[]) {
    for (const box of boxes) {
      const { x0, x1, y0, y1, count } = cellsOf(box);
      if (count > MAX_CELLS) {
        this.large.push(box);
        continue;
      }
      for (let x = x0; x <= x1; x++) {
        for (let y = y0; y <= y1; y++) {
          const cell = this.cells.get(`${x} ${y}`);
          if (cell) cell.push(box);
          else this.cells.set(`${x} ${y}`, [box]);
        }
      }
    }
  }

  /** Every box that touches `area`, and some that only come near it. */
  near(area: Box): Iterable<T> {
    const { x0, x1, y0, y1, count } = cellsOf(area);
    if (count > MAX_CELLS) return this.boxes;
    const found = new Set(this.large);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) for (const box of this.cells.get(`${x} ${y}`) ?? []) found.add(box);
    return found;
  }
}
