// Ticks until the next hazard spawn, given the current shrink progress
// (see HazardConfig in ./types.ts for the intent: the interval shrinks from
// spawnIntervalMaxTicks toward spawnIntervalMinTicks as the arena closes).
import * as fx from '../math/fixed.ts';
import type { Fixed } from '../math/fixed.ts';
import type { HazardConfig } from './types.ts';

const HALF: Fixed = fx.ONE >> 1;

/** `progress` is computeShrinkProgress's Q16.16 value in [0, fx.ONE], not a
 * 0..1 float (#216): the reduction is span * progress in fixed point,
 * rounded half up to whole ticks (what Math.round did for the
 * non-negative product), then clamped to the minimum. */
export function hazardSpawnInterval(
  cfg: Pick<HazardConfig, 'spawnIntervalMaxTicks' | 'spawnIntervalMinTicks'>,
  progress: Fixed,
): number {
  const span = cfg.spawnIntervalMaxTicks - cfg.spawnIntervalMinTicks;
  const reduction = fx.toInt(fx.add(fx.mul(fx.fromInt(span), progress), HALF));
  const interval = cfg.spawnIntervalMaxTicks - reduction;
  return interval < cfg.spawnIntervalMinTicks ? cfg.spawnIntervalMinTicks : interval;
}
