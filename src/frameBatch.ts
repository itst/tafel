/** Coalesces values into at most one `run` per animation frame, with the latest value. */
export type FrameBatch<T> = {
  push: (value: T) => void;
  /** Runs the pending value now, if any. */
  flush: () => void;
  /** Drops the pending value. */
  cancel: () => void;
};

export function latestPerFrame<T>(
  run: (value: T) => void,
  schedule: (callback: () => void) => number = requestAnimationFrame,
  unschedule: (handle: number) => void = cancelAnimationFrame,
): FrameBatch<T> {
  let pending: { value: T } | undefined;
  let handle: number | undefined;
  const cancel = (): void => {
    if (handle !== undefined) unschedule(handle);
    handle = undefined;
    pending = undefined;
  };
  const flush = (): void => {
    const current = pending;
    cancel();
    if (current) run(current.value);
  };
  return {
    push: (value) => {
      pending = { value };
      handle ??= schedule(flush);
    },
    flush,
    cancel,
  };
}
