// Presentation-only smoothing of the local fighter's prediction corrections.
// Each snapshot reconcile (prediction-replay.ts) can move the predicted
// fighter by a few units (the server applied an input a tick late, or a hit
// the client could not predict). Drawing that jump directly reads as the
// fighter snapping back and forth. Instead the jump becomes a visual offset
// that decays to zero over ~200ms. The sim is never touched: this only
// shifts where the fighter is drawn.

import { FighterStateId } from '@bash-fighter/sim';

/** Exponential decay time constant: ~95% of a correction is gone after
 * three of these (~200ms). Chosen with scripts/prediction-correction-metrics.mjs
 * --taus: 33ms still left >5-unit single-frame steps at 75ms one-way
 * latency; 66ms halved them while the drawn fighter trails its predicted
 * position by under 11 units at p99. */
export const CORRECTION_DECAY_TAU_MS = 66;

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

  private readonly tauMs: number;

  constructor(tauMs = CORRECTION_DECAY_TAU_MS) {
    this.tauMs = tauMs;
  }

  /** Call around each reconcile with the predicted position just before
   * and just after it. Keeps the drawn position where it was. */
  onReconcile(before: Point, after: Point): void {
    if (![before.x, before.y, after.x, after.y].every(Number.isFinite)) return;
    const dx = before.x - after.x;
    const dy = before.y - after.y;
    if (Math.hypot(dx, dy) > CORRECTION_SNAP_DISTANCE) {
      this.reset();
      return;
    }
    // Several corrections in a row can add up; never let the drawn fighter
    // trail by more than one snap distance.
    const x = this.offsetX + dx;
    const y = this.offsetY + dy;
    const length = Math.hypot(x, y);
    const scale = length > CORRECTION_SNAP_DISTANCE ? CORRECTION_SNAP_DISTANCE / length : 1;
    this.offsetX = x * scale;
    this.offsetY = y * scale;
  }

  /** Decays the offset by `dtMs` of wall-clock time and returns where to
   * draw a fighter whose predicted position is `predicted`. */
  apply(predicted: Point, dtMs: number): Point {
    const dt = Number.isFinite(dtMs) ? Math.max(0, dtMs) : 0;
    const keep = Math.exp(-dt / this.tauMs);
    this.offsetX *= keep;
    this.offsetY *= keep;
    return { x: predicted.x + this.offsetX, y: predicted.y + this.offsetY };
  }

  reset(): void {
    this.offsetX = 0;
    this.offsetY = 0;
  }
}

/** The parts of a fighter that change when it is knocked out, respawns or
 * is eliminated. */
export interface FighterLife {
  eliminated: boolean;
  stocks: number;
  deathCount: number;
  state: number;
}

const OUT_OF_PLAY_STATES: ReadonlySet<number> = new Set([FighterStateId.DEAD, FighterStateId.RESPAWN]);

/** True when the fighter was knocked out, respawned or eliminated between
 * `a` and `b`. The position jump that goes with it is a new life, not a
 * correction, so the caller resets the smoother rather than easing it. */
export function lifeChanged(a: FighterLife, b: FighterLife): boolean {
  return (
    a.eliminated !== b.eliminated ||
    a.stocks !== b.stocks ||
    a.deathCount !== b.deathCount ||
    OUT_OF_PLAY_STATES.has(a.state) !== OUT_OF_PLAY_STATES.has(b.state)
  );
}
