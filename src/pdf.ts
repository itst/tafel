/** Largest page side Acrobat and most viewers accept, in points. */
export const MAX_PDF_PAGE_POINTS = 14400;

/** Points per CSS pixel (72 pt per inch, 96 px per inch). */
export const POINTS_PER_PIXEL = 0.75;

export type PdfImage = {
  /** Pixel size of the image. */
  width: number;
  height: number;
  /** Zlib-compressed (`FlateDecode`) 8-bit RGB rows, top to bottom. */
  data: Uint8Array;
};

/** Page size in points for a board area of `width` × `height` CSS pixels, scaled down to fit `MAX_PDF_PAGE_POINTS`. */
export function pdfPageSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(POINTS_PER_PIXEL, MAX_PDF_PAGE_POINTS / width, MAX_PDF_PAGE_POINTS / height);
  return { width: round(width * scale), height: round(height * scale) };
}

const round = (value: number): number => Math.round(value * 100) / 100;

/** A PDF text string as UTF-16BE hex, which needs no escaping and keeps every character. */
function pdfText(text: string): string {
  let hex = "FEFF";
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).padStart(4, "0").toUpperCase();
  return `<${hex}>`;
}

/** A one-page PDF of `page` points showing `image` across the whole page, with `title` in its document info. */
export function buildPdf(title: string, page: { width: number; height: number }, image: PdfImage): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const write = (part: string | Uint8Array): void => {
    const bytes = typeof part === "string" ? encoder.encode(part) : part;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (body: string, stream?: Uint8Array): void => {
    offsets.push(length);
    write(`${offsets.length} 0 obj\n${body}`);
    if (stream) {
      write("\nstream\n");
      write(stream);
      write("\nendstream");
    }
    write("\nendobj\n");
  };
  const content = encoder.encode(`q ${page.width} 0 0 ${page.height} 0 0 cm /Im0 Do Q`);

  write("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");
  object("<< /Type /Catalog /Pages 2 0 R >>");
  object("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  object(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${page.width} ${page.height}] ` +
      "/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>",
  );
  object(
    `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} ` +
      `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode /Length ${image.data.length} >>`,
    image.data,
  );
  object(`<< /Length ${content.length} >>`, content);
  object(`<< /Title ${pdfText(title)} /Producer ${pdfText("Tafel")} >>`);

  const xref = length;
  write(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
  for (const offset of offsets) write(`${String(offset).padStart(10, "0")} 00000 n \n`);
  write(`trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R /Info ${offsets.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const pdf = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) {
    pdf.set(chunk, at);
    at += chunk.length;
  }
  return pdf;
}

/** Compresses `bytes` in zlib format with the browser's built-in `CompressionStream`. */
export async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The RGB bytes of RGBA pixel data, dropping alpha (the export is drawn on an opaque white background). */
export function rgbOf(rgba: Uint8ClampedArray): Uint8Array {
  const rgb = new Uint8Array((rgba.length / 4) * 3);
  for (let from = 0, to = 0; from < rgba.length; from += 4, to += 3) {
    rgb[to] = rgba[from];
    rgb[to + 1] = rgba[from + 1];
    rgb[to + 2] = rgba[from + 2];
  }
  return rgb;
}
