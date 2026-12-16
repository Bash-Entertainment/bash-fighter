export const MAX_PENDING_EFFECT_AGE_MS = 250;

interface TimestampedEffect<T> {
  effect: T;
  queuedAtMs: number;
}

/**
 * Buffers presentation effects between snapshot arrival (`handleBinary`) and
 * `requestAnimationFrame` (`render()`), dropping anything older than
 * `maxAgeMs` so a hidden tab never flushes a burst of stale flashes when it
 * returns to the foreground.
 */
export class PendingEffectQueue<T> {
  private entries: TimestampedEffect<T>[] = [];

  push(effects: readonly T[], nowMs: number, maxAgeMs = MAX_PENDING_EFFECT_AGE_MS): void {
    this.prune(nowMs, maxAgeMs);
    for (const effect of effects) {
      this.entries.push({ effect, queuedAtMs: nowMs });
    }
  }

  flush(nowMs: number, maxAgeMs = MAX_PENDING_EFFECT_AGE_MS): T[] {
    if (this.entries.length === 0) return [];
    const fresh: T[] = [];
    for (const entry of this.entries) {
      if (nowMs - entry.queuedAtMs <= maxAgeMs) {
        fresh.push(entry.effect);
      }
    }
    this.entries = [];
    return fresh;
  }

  clear(): void {
    this.entries = [];
  }

  get size(): number {
    return this.entries.length;
  }

  private prune(nowMs: number, maxAgeMs: number): void {
    if (this.entries.length === 0) return;
    this.entries = this.entries.filter((entry) => nowMs - entry.queuedAtMs <= maxAgeMs);
  }
}
