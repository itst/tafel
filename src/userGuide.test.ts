import { describe, expect, it } from "vitest";
import { userGuideUrl } from "./userGuide";

describe("userGuideUrl", () => {
  it("opens the English guide at its root", () => {
    expect(userGuideUrl("en")).toBe("https://itst.github.io/tafel/");
  });

  it("opens the guide in the reader's language", () => {
    expect(userGuideUrl("de")).toBe("https://itst.github.io/tafel/de/");
  });
});
