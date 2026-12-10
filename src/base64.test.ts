import { describe, expect, it } from "vitest";
import { fromBase64, toBase64 } from "./base64";

const reference = (bytes: Uint8Array): string => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));

describe("base64", () => {
  it("encodes like btoa", () => {
    expect(toBase64(new Uint8Array([0, 1, 127, 128, 254, 255]))).toBe("AAF/gP7/");
    expect(toBase64(new Uint8Array())).toBe("");
  });

  it("round-trips data larger than one chunk", () => {
    const bytes = Uint8Array.from({ length: 100_003 }, (_, i) => (i * 31) % 256);
    const text = toBase64(bytes);
    expect(text).toBe(reference(bytes));
    expect(fromBase64(text)).toEqual(bytes);
  });
});
