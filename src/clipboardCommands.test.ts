import { describe, expect, it } from "vitest";
import { pastedFiles } from "./clipboardCommands";

const file = (name: string, type: string): File => new File(["x"], name, { type });

describe("pastedFiles", () => {
  const pdf = file("doc.pdf", "application/pdf");
  const png = file("a.png", "image/png");

  it("takes every file when an image is among them, also next to text", () => {
    expect(pastedFiles([png, pdf], "some text")).toEqual([png, pdf]);
  });

  it("takes HEIC photos whose type the browser does not know", () => {
    const heic = file("photo.heic", "");
    expect(pastedFiles([heic], "photo.heic")).toEqual([heic]);
  });

  it("takes other files, so they are reported, when there is no text but their names", () => {
    expect(pastedFiles([pdf], "")).toEqual([pdf]);
    expect(pastedFiles([pdf, file("b.zip", "")], "doc.pdf\r\nb.zip\n")).toHaveLength(2);
  });

  it("leaves other files out when there is text to paste", () => {
    expect(pastedFiles([pdf], "some text")).toEqual([]);
    expect(pastedFiles([], "some text")).toEqual([]);
  });
});
