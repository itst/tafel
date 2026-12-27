import { describe, expect, it } from "vitest";
import { obstacles } from "./activities";

const nothing = { timer: false, writing: false, vote: false };

describe("what keeps a moderator from starting something", () => {
  it("is nothing while nothing runs", () => {
    expect(obstacles(nothing)).toEqual({});
  });

  it("lets private writing and a vote join a running timer", () => {
    expect(obstacles({ ...nothing, timer: true })).toEqual({ timer: "A timer is running" });
  });

  it("lets only a timer join private writing without a limit", () => {
    expect(obstacles({ ...nothing, writing: true })).toEqual({ writing: "Private writing is running", vote: "Private writing is running" });
  });

  it("names the time limit once private writing has one", () => {
    expect(obstacles({ ...nothing, timer: true, writing: true }).timer).toBe("Private writing already has a time limit");
  });

  it("lets only a timer join a vote", () => {
    expect(obstacles({ ...nothing, vote: true })).toEqual({ writing: "A vote is running", vote: "A vote is running" });
    expect(obstacles({ ...nothing, timer: true, vote: true })).toEqual({ timer: "A timer is running", writing: "A vote is running", vote: "A vote is running" });
  });
});
