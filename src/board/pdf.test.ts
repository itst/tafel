import { describe, expect, it } from "vitest";
import { buildPdf, deflate, MAX_PDF_PAGE_POINTS, pdfPageSize, rgbOf } from "./pdf";

const latin1 = (bytes: Uint8Array): string => new TextDecoder("latin1").decode(bytes);

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

describe("pdfPageSize", () => {
  it("maps CSS pixels to points", () => {
    expect(pdfPageSize(800, 600)).toEqual({ width: 600, height: 450 });
  });

  it("scales huge boards down to the largest page, keeping the aspect ratio", () => {
    const page = pdfPageSize(40000, 10000);
    expect(page.width).toBe(MAX_PDF_PAGE_POINTS);
    expect(page.height).toBe(MAX_PDF_PAGE_POINTS / 4);
  });
});

describe("rgbOf", () => {
  it("drops the alpha channel", () => {
    expect([...rgbOf(new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 128]))]).toEqual([1, 2, 3, 4, 5, 6]);
  });
});

describe("buildPdf", () => {
  const pixels = new Uint8Array([255, 0, 0, 0, 0, 255]);

  async function pdf(title = "Retro ✓"): Promise<string> {
    return latin1(buildPdf(title, { width: 150, height: 75 }, { width: 2, height: 1, data: await deflate(pixels) }));
  }

  it("writes a cross-reference table whose offsets point at each object", async () => {
    const text = await pdf();
    const startxref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1]);
    expect(text.slice(startxref, startxref + 4)).toBe("xref");
    const entries = [...text.slice(startxref).matchAll(/^(\d{10}) 00000 n $/gm)].map((match) => Number(match[1]));
    expect(entries).toHaveLength(6);
    entries.forEach((offset, i) => expect(text.slice(offset).startsWith(`${i + 1} 0 obj\n`)).toBe(true));
  });

  it("embeds the image as a Flate-compressed RGB stream of the declared length", async () => {
    const bytes = buildPdf("x", { width: 150, height: 75 }, { width: 2, height: 1, data: await deflate(pixels) });
    const text = latin1(bytes);
    const length = Number(/\/Width 2 \/Height 1 .*\/Length (\d+) >>/.exec(text)![1]);
    const start = text.indexOf("stream\n") + "stream\n".length;
    expect(text.slice(start + length, start + length + 10)).toBe("\nendstream");
    expect([...(await inflate(bytes.subarray(start, start + length)))]).toEqual([...pixels]);
  });

  it("sizes the page and stretches the image across it", async () => {
    const text = await pdf();
    expect(text).toContain("/MediaBox [0 0 150 75]");
    expect(text).toContain("q 150 0 0 75 0 0 cm /Im0 Do Q");
  });

  it("stores the title as UTF-16 hex, so any name is safe", async () => {
    expect(await pdf("a) ✓")).toContain("/Title <FEFF0061002900202713>");
  });
});
