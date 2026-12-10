// Session-report telemetry for online prediction quality (2026-12-10, see
// docs/MEASUREMENT.md "Prediction corrections"): how often a snapshot
// reconcile moved the local fighter noticeably, the largest such move, and
// the input round trip the prediction has to cover. Reporting only; never
// read by the sim.

/** World units (~7px at desktop zoom) a reconcile must move the local
 * fighter by to count as a visible correction. scripts/prediction-
 * correction-metrics.mjs measured free movement at 0 units, so anything
 * past this is an unpredicted hit, a late/folded input or a teleport. */
export const PREDICTION_CORRECTION_MEDIUM_UNITS = 5;

export class PredictionCorrectionTracker {
  private count = 0;
  private maxUnits = 0;

  /** Call once per reconcile with the distance (world units) the local
   * fighter's predicted position moved. */
  record(distanceUnits: number): void {
    if (!Number.isFinite(distanceUnits)) return;
    if (distanceUnits > PREDICTION_CORRECTION_MEDIUM_UNITS) this.count += 1;
    if (distanceUnits > this.maxUnits) this.maxUnits = distanceUnits;
  }

  getCount(): number {
    return this.count;
  }

  getMaxUnits(): number {
    return Math.round(this.maxUnits * 10) / 10;
  }
}

/** Most recent round-trip samples kept for the median. */
const RTT_WINDOW = 200;

/** Unacknowledged sends remembered. Bounds memory if acks stop arriving
 * (stalled socket, spectating); at 60Hz this is ~4s of inputs. */
export const MAX_PENDING_INPUT_SENDS = 256;

/** Input round trip: time from sending the input for a client tick to
 * receiving the first snapshot that acknowledges it. That is the latency
 * prediction must hide, including the server's input backlog, so it runs a
 * tick or two above the raw network ping. */
export class InputAckRttTracker {
  private readonly sentAtMs = new Map<number, number>();
  private readonly samples: number[] = [];

  onInputSent(tick: number, atMs: number): void {
    this.sentAtMs.set(tick, atMs);
    // Map iteration is insertion order, so the first key is the oldest.
    while (this.sentAtMs.size > MAX_PENDING_INPUT_SENDS) {
      this.sentAtMs.delete(this.sentAtMs.keys().next().value as number);
    }
  }

  onSnapshotAck(ackedTick: number, atMs: number): void {
    const sentAt = this.sentAtMs.get(ackedTick);
    if (sentAt !== undefined) {
      this.samples.push(atMs - sentAt);
      if (this.samples.length > RTT_WINDOW) this.samples.shift();
    }
    for (const tick of this.sentAtMs.keys()) {
      if (tick <= ackedTick) this.sentAtMs.delete(tick);
    }
  }

  /** Median over the recent window, or null before any sample. */
  getMedianMs(): number | null {
    if (this.samples.length === 0) return null;
    const sorted = [...this.samples].sort((a, b) => a - b);
    return Math.round(sorted[Math.floor(sorted.length / 2)] as number);
  }
}
