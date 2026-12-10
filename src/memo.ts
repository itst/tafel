/** Wraps `run` so that it runs only when an argument differs, by identity (`Object.is`), from the previous call's. */
export function whenChanged<A extends readonly unknown[]>(run: (...args: A) => void): (...args: A) => void {
  let previous: A | undefined;
  return (...args) => {
    const last = previous;
    if (last && last.length === args.length && args.every((arg, i) => Object.is(arg, last[i]))) return;
    previous = args;
    run(...args);
  };
}
