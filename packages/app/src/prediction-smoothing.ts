// Presentation-only smoothing of the local fighter's prediction corrections.
// Each snapshot reconcile (prediction-replay.ts) can move the predicted
// fighter by a few units (the server applied an input a tick late, or a hit
// the client could not predict). Drawing that jump directly reads as the
// fighter snapping back and forth. Instead the jump becomes a visual offset
// that decays to zero over ~100ms. The sim is never touched: this only
// shifts where the fighter is drawn.

/** Exponential decay time constant: ~95% of a correction is gone after
 * three of these (~100ms). */
export const CORRECTION_DECAY_TAU_MS = 33;

/** Corrections this large (world units) are teleports -- respawn, a
 * resumed match, a KO launch the client never saw coming -- and are drawn
 * immediately: easing across the stage would look worse than the snap.
 * About three fighter heights (fighter-scale.ts: 36 units). */
export const CORRECTION_SNAP_DISTANCE = 100;

export interface Point {
  x: number;
  y: number;
}

export class PredictionSmoother {
  private offsetX = 0;
  private offsetY = 0;

  /** Call around each reconcile with the predicted position just before
   * and just after it. Keeps the drawn position where it was. */
  onReconcile(before: Point, after: Point): void {
    const x = this.offsetX + before.x - after.x;
    const y = this.offsetY + before.y - after.y;
    if (Math.hypot(x, y) > CORRECTION_SNAP_DISTANCE) {
      this.reset();
      return;
    }
    this.offsetX = x;
    this.offsetY = y;
  }

  /** Decays the offset by `dtMs` of wall-clock time and returns where to
   * draw a fighter whose predicted position is `predicted`. */
  apply(predicted: Point, dtMs: number): Point {
    const keep = Math.exp(-Math.max(0, dtMs) / CORRECTION_DECAY_TAU_MS);
    this.offsetX *= keep;
    this.offsetY *= keep;
    return { x: predicted.x + this.offsetX, y: predicted.y + this.offsetY };
  }

  reset(): void {
    this.offsetX = 0;
    this.offsetY = 0;
  }
}
