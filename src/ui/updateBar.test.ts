import { describe, expect, it } from "vitest";
import { saveThenReload } from "./updateBar";

function steps(save: () => Promise<void>) {
  const calls: string[] = [];
  return {
    calls,
    steps: {
      blur: () => calls.push("blur"),
      save: async () => {
        calls.push("save");
        await save();
      },
      reload: () => calls.push("reload"),
      failed: () => calls.push("failed"),
    },
  };
}

describe("saveThenReload", () => {
  it("ends text editing, saves, then reloads", async () => {
    const { calls, steps: s } = steps(async () => undefined);
    await saveThenReload(s);
    expect(calls).toEqual(["blur", "save", "reload"]);
  });

  it("does not reload when saving fails, so no edits are lost", async () => {
    const { calls, steps: s } = steps(async () => {
      throw new Error("QuotaExceededError");
    });
    await saveThenReload(s);
    expect(calls).toEqual(["blur", "save", "failed"]);
  });
});
