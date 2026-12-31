/**
 * Serializes the native server-list sampler. Polls never queue extra work;
 * explicit refreshes invalidate older samples and coalesce behind one read.
 */
export function createServerRefreshQueue<T>(
  read: () => Promise<T>,
  apply: (value: T) => void,
  reportError: (error: unknown) => void,
) {
  let generation = 0;
  let pending = false;
  let running: Promise<void> | null = null;

  async function drain() {
    try {
      do {
        pending = false;
        const version = generation;
        try {
          // Yield once even when the caller's read throws synchronously.
          const result = await Promise.resolve().then(read);
          if (version === generation) apply(result);
        } catch (error) {
          if (version === generation) reportError(error);
        }
      } while (pending);
    } finally {
      running = null;
    }
  }

  return {
    /** Notify the queue when authoritative event/local state supersedes a read. */
    invalidate() {
      generation += 1;
    },
    refresh(poll = false): Promise<void> {
      if (poll && running) return running;
      if (!poll) {
        generation += 1;
        pending = true;
      }
      return running ?? (running = drain());
    },
  };
}
