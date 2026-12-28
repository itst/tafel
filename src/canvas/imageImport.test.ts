import { describe, expect, it } from "vitest";
import { classifyImageFiles, isHeic, MAX_IMAGE_SIZE, placeImages, reencodeNotices, type ReencodeResult } from "./imageImport";
import { isValidItem, MAX_IMAGE_BYTES } from "../board/sanitize";
import { MAX_IMPORT_BYTES } from "./imageImport";

const file = (name: string, type: string, size = 1000) => ({ name, type, size });
const encoded = (width: number, height: number): ReencodeResult => ({
  status: "fulfilled",
  value: { src: "data:image/png;base64,AA==", width, height },
});

describe("classifyImageFiles", () => {
  it("accepts supported images within the size limit", () => {
    const png = file("a.png", "image/png");
    expect(classifyImageFiles([png])).toEqual({ accepted: [png], notices: [] });
  });

  it("accepts SVGs up to the same size", () => {
    const svg = file("a.svg", "image/svg+xml");
    expect(classifyImageFiles([svg])).toEqual({ accepted: [svg], notices: [] });
    expect(classifyImageFiles([{ ...svg, size: MAX_IMPORT_BYTES + 1 }])).toEqual({
      accepted: [],
      notices: ["a.svg is larger than 25 MB and was not added."],
    });
  });

  it("accepts a photo larger than a stored image may be, since it is shrunk before it is stored", () => {
    const photo = file("photo.jpg", "image/jpeg", MAX_IMAGE_BYTES + 1);
    expect(classifyImageFiles([photo])).toEqual({ accepted: [photo], notices: [] });
    expect(classifyImageFiles([{ ...photo, size: MAX_IMPORT_BYTES }]).accepted).toHaveLength(1);
  });

  it("explains HEIC photos, other formats and files that are too large, in that order", () => {
    const { accepted, notices } = classifyImageFiles([
      file("big.jpg", "image/jpeg", MAX_IMPORT_BYTES + 1),
      file("doc.pdf", "application/pdf"),
      file("photo.HEIC", ""),
    ]);
    expect(accepted).toEqual([]);
    expect(notices).toHaveLength(3);
    expect(notices[0]).toMatch(/^photo\.HEIC: HEIC photos/);
    expect(notices[1]).toBe("doc.pdf: only PNG, JPEG, GIF, WebP, AVIF and SVG images can be added.");
    expect(notices[2]).toBe("big.jpg is larger than 25 MB and was not added.");
  });

  it("names pasted images without a file name and uses the plural for several", () => {
    const big = MAX_IMPORT_BYTES + 1;
    const { notices } = classifyImageFiles([file("", "image/png", big), file("b.png", "image/png", big)]);
    expect(notices).toEqual(["The pasted image, b.png are larger than 25 MB and were not added."]);
  });

  it("recognises HEIC by type or extension", () => {
    expect(isHeic(file("x", "image/heif"))).toBe(true);
    expect(isHeic(file("x.heic", ""))).toBe(true);
    expect(isHeic(file("x.jpg", "image/jpeg"))).toBe(false);
  });
});

describe("reencodeNotices", () => {
  it("reports unreadable files and files still too large after re-encoding", () => {
    const files = [file("ok.png", "image/png"), file("broken.png", "image/png"), file("huge.png", "image/png")];
    const results: ReencodeResult[] = [
      encoded(10, 10),
      { status: "rejected", reason: new Error() },
      { status: "fulfilled", value: undefined },
    ];
    expect(reencodeNotices(files, results)).toEqual([
      "broken.png could not be read as an image and was not added.",
      "huge.png is still larger than 4 MB after compression and was not added.",
    ]);
  });
});

describe("placeImages", () => {
  it("centres images on the point, scales them down and offsets each by its file's position", () => {
    const [first, second] = placeImages(
      [encoded(MAX_IMAGE_SIZE * 2, MAX_IMAGE_SIZE), { status: "rejected", reason: 0 }, encoded(100, 50)],
      { x: 0, y: 0 },
      24,
    );
    expect(first).toMatchObject({ kind: "image", x: -MAX_IMAGE_SIZE / 2, y: -MAX_IMAGE_SIZE / 4, w: MAX_IMAGE_SIZE });
    expect(second).toMatchObject({ x: -50 + 48, y: -25 + 48, w: 100, h: 50 });
  });

  it.each([
    [1200, 600, 480, 240],
    [24, 24, 480, 480],
    [200, 100, 480, 240],
  ])("draws a %i × %i icon at the size every SVG gets", (vw, vh, w, h) => {
    const value = { path: "M0 0h9v9z", evenOddPath: "", color: "#1e88e5", vx: 3, vy: 4, vw, vh };
    const [icon] = placeImages([{ status: "fulfilled", value }], { x: 1000, y: 1000 }, 24);
    expect(icon).toMatchObject({ ...value, kind: "icon", x: 1000 - w / 2, y: 1000 - h / 2, w, h });
    expect(isValidItem(icon)).toBe(true);
  });
});
