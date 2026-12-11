/** The listeners for one kind of event, called in the order they were added. */
export class Listeners<Args extends unknown[] = []> {
  private readonly set = new Set<(...args: Args) => void>();

  /** Adds `listener` and returns a function that removes it again. */
  add(listener: (...args: Args) => void): () => void {
    this.set.add(listener);
    return () => {
      this.set.delete(listener);
    };
  }

  emit(...args: Args): void {
    for (const listener of this.set) listener(...args);
  }
}
