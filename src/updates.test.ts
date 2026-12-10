import { describe, expect, it } from "vitest";
import { atMostEvery, isNewerBuild } from "./updates";

const OWN = "0123456789ab";
const LIVE = "ba9876543210";

describe("isNewerBuild", () => {
  it("is true when the server has a different build", () => {
    expect(isNewerBuild(OWN, LIVE, undefined)).toBe(true);
  });

  it("is false for the same build", () => {
    expect(isNewerBuild(OWN, OWN, undefined)).toBe(false);
  });

  it("is false in a dev build, whose id is still the placeholder", () => {
    expect(isNewerBuild("__TAFEL_BUILD_ID__", LIVE, undefined)).toBe(false);
  });

  it("is false when the server reports no build, e.g. an older server", () => {
    expect(isNewerBuild(OWN, undefined, undefined)).toBe(false);
  });

  it("is false for the build dismissed with Later, true for a newer one after it", () => {
    expect(isNewerBuild(OWN, LIVE, LIVE)).toBe(false);
    expect(isNewerBuild(OWN, "cccccccccccc", LIVE)).toBe(true);
  });
});

describe("atMostEvery", () => {
  const setup = () => {
    let time = 0;
    let finish = (): void => {};
    let runs = 0;
    const check = atMostEvery(
      5_000,
      () => {
        runs++;
        return new Promise<void>((resolve) => (finish = resolve));
      },
      () => time,
    );
    return {
      check,
      runs: () => runs,
      finish: async () => {
        finish();
        await Promise.resolve();
      },
      advance: (ms: number) => (time += ms),
    };
  };

  it("runs once for events arriving together, e.g. focus and visibilitychange", async () => {
    const { check, runs, finish } = setup();
    check();
    check();
    await finish();
    check();
    expect(runs()).toBe(1);
  });

  it("runs again once the gap has passed", async () => {
    const { check, runs, finish, advance } = setup();
    check();
    await finish();
    advance(5_000);
    check();
    expect(runs()).toBe(2);
  });

  it("never runs while the previous run is still in flight", () => {
    const { check, runs, advance } = setup();
    check();
    advance(60_000);
    check();
    expect(runs()).toBe(1);
  });

  it("runs again after a failed run once the gap has passed", async () => {
    let time = 0;
    let runs = 0;
    const check = atMostEvery(
      5_000,
      () => {
        runs++;
        return Promise.reject(new Error("offline"));
      },
      () => time,
    );
    check();
    await new Promise((resolve) => setTimeout(resolve));
    time += 5_000;
    check();
    expect(runs).toBe(2);
  });
});
