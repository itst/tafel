import { describe, expect, it } from "vitest";
import { latestPerFrame } from "./frameBatch";

function fakeFrames() {
  let next = 1;
  const pending = new Map<number, () => void>();
  return {
    schedule: (callback: () => void): number => {
      pending.set(next, callback);
      return next++;
    },
    cancel: (handle: number): void => {
      pending.delete(handle);
    },
    tick: (): void => {
      const callbacks = [...pending.values()];
      pending.clear();
      for (const callback of callbacks) callback();
    },
    get scheduled(): number {
      return pending.size;
    },
  };
}

describe("latestPerFrame", () => {
  it("runs only the latest value once per frame", () => {
    const frames = fakeFrames();
    const seen: number[] = [];
    const batch = latestPerFrame((value: number) => seen.push(value), frames.schedule, frames.cancel);
    batch.push(1);
    batch.push(2);
    batch.push(3);
    expect(seen).toEqual([]);
    expect(frames.scheduled).toBe(1);
    frames.tick();
    expect(seen).toEqual([3]);
    frames.tick();
    expect(seen).toEqual([3]);
  });

  it("flush runs the pending value immediately and only once", () => {
    const frames = fakeFrames();
    const seen: number[] = [];
    const batch = latestPerFrame((value: number) => seen.push(value), frames.schedule, frames.cancel);
    batch.push(1);
    batch.flush();
    expect(seen).toEqual([1]);
    frames.tick();
    expect(seen).toEqual([1]);
  });

  it("flush without a pending value does nothing", () => {
    const frames = fakeFrames();
    const seen: number[] = [];
    latestPerFrame((value: number) => seen.push(value), frames.schedule, frames.cancel).flush();
    expect(seen).toEqual([]);
  });

  it("cancel drops the pending value", () => {
    const frames = fakeFrames();
    const seen: number[] = [];
    const batch = latestPerFrame((value: number) => seen.push(value), frames.schedule, frames.cancel);
    batch.push(1);
    batch.cancel();
    frames.tick();
    batch.flush();
    expect(seen).toEqual([]);
  });

  it("schedules a new frame for values pushed after a run", () => {
    const frames = fakeFrames();
    const seen: number[] = [];
    const batch = latestPerFrame((value: number) => seen.push(value), frames.schedule, frames.cancel);
    batch.push(1);
    frames.tick();
    batch.push(2);
    frames.tick();
    expect(seen).toEqual([1, 2]);
  });
});
