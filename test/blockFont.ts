const u16 = (...values: number[]): Buffer => {
  const buffer = Buffer.alloc(values.length * 2);
  values.forEach((value, index) => buffer.writeUInt16BE(value & 0xffff, index * 2));
  return buffer;
};
const u32 = (...values: number[]): Buffer => {
  const buffer = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => buffer.writeUInt32BE(value >>> 0, index * 4));
  return buffer;
};

/** A TrueType font in which every letter from "!" to "~" is a black block as wide as the font size, so that neighbors touch. */
export function blockFont(): Buffer {
  const em = 1000;
  const glyph = Buffer.concat([u16(1, 0, 0, em, 800, 3, 0), Buffer.from([1, 1, 1, 1]), u16(0, 0, em, 0, 0, 800, 0, -800)]);
  const name = Buffer.from("Block", "utf16le").swap16();
  const tables: Record<string, Buffer> = {
    "OS/2": Buffer.concat([u16(4, em, 400, 5, 0), Buffer.alloc(32), u32(1, 0, 0, 0), Buffer.from("TEST"), u16(0x40, 32, 126, 800, -200, 0, 800, 200), u32(1, 0), u16(500, 800, 0, 32, 1)]),
    cmap: Buffer.concat([u16(0, 1, 3, 1), u32(12), segments()]),
    glyf: glyph,
    head: Buffer.concat([u32(0x10000, 0x10000, 0, 0x5f0f3cf5), u16(3, em), Buffer.alloc(16), u16(0, 0, em, 800, 0, 8, 2, 1, 0)]),
    hhea: Buffer.concat([u32(0x10000), u16(800, -200, 0, em, 0, 0, em, 1, 0, 0, 0, 0, 0, 0, 0, 2)]),
    hmtx: u16(em, 0, em, 0),
    loca: u32(0, 0, glyph.length),
    maxp: Buffer.concat([u32(0x10000), u16(2, 4, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0)]),
    name: Buffer.concat([u16(0, 4, 6 + 4 * 12), ...[1, 2, 4, 6].map((id) => u16(3, 1, 0x409, id, name.length, 0)), name]),
    post: u32(0x30000, 0, 0, 0, 0, 0, 0, 0),
  };
  const entries = Object.entries(tables);
  let offset = 12 + entries.length * 16;
  const directory: Buffer[] = [];
  const bodies: Buffer[] = [];
  for (const [tag, body] of entries) {
    const padded = Buffer.concat([body, Buffer.alloc((4 - (body.length % 4)) % 4)]);
    let sum = 0;
    for (let at = 0; at < padded.length; at += 4) sum = (sum + padded.readUInt32BE(at)) >>> 0;
    directory.push(Buffer.from(tag), u32(sum, offset, body.length));
    bodies.push(padded);
    offset += padded.length;
  }
  return Buffer.concat([u32(0x10000), u16(entries.length, 128, 3, entries.length * 16 - 128), ...directory, ...bodies]);
}

/** A format 4 character map: the space is glyph 0, which is empty, and "!" to "~" are all glyph 1. */
function segments(): Buffer {
  const count = 2;
  const letters = 126 - 33 + 1;
  const length = 16 + count * 8 + letters * 2;
  return Buffer.concat([u16(4, length, 0, count * 2, 4, 1, 0, 126, 0xffff, 0, 33, 0xffff, 0, 1, 4, 0), u16(...Array<number>(letters).fill(1))]);
}
