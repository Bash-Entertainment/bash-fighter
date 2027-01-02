// Bounded per-client snapshot history for the 20-player load tests. A
// client's last snapshot tick can differ from another's -- eliminated
// connections get half the snapshot rate -- so the meaningful "final state"
// is the latest tick every client actually saw, not each client's own last
// frame. Keeping a few seconds of states lets the scripts find that common
// tick without hashing every snapshot along the way.
export class SnapshotTracker {
  constructor(maxTicks = 240) {
    this.byTick = new Map();
    this.maxTicks = maxTicks;
  }

  record(tick, state) {
    this.byTick.set(tick, state);
    if (this.byTick.size > this.maxTicks) {
      this.byTick.delete(this.byTick.keys().next().value);
    }
  }

  has(tick) {
    return this.byTick.has(tick);
  }

  get(tick) {
    return this.byTick.get(tick);
  }

  get size() {
    return this.byTick.size;
  }

  ticks() {
    return this.byTick.keys();
  }
}

/** Latest tick present in every tracker, or null if they share none. */
export function latestCommonTick(trackers) {
  if (trackers.length === 0) return null;
  const smallest = trackers.reduce((a, b) => (a.size <= b.size ? a : b));
  let common = null;
  for (const tick of smallest.ticks()) {
    if (common !== null && tick <= common) continue;
    if (trackers.every((t) => t.has(tick))) common = tick;
  }
  return common;
}
