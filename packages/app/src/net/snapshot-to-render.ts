import { fixed as fx, FighterStateId, type FighterSnapshot } from '@bash-fighter/sim';
import type { RenderFighterState } from '@bash-fighter/render';

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function snapshotToRenderFighter(s: FighterSnapshot): RenderFighterState {
  return {
    x: fx.toFloat(s.posX),
    y: fx.toFloat(s.posY),
    facing: s.facing,
    state: s.state,
    moveId: s.moveId,
    moveFrame: s.moveFrame,
    percent: s.percent,
    stocks: s.stocks,
    shieldHealth: s.shieldHealth,
    hitstun: s.hitstun,
    eliminated: s.eliminated,
    inRingDanger: s.inRingDanger,
  } as RenderFighterState;
}

/** Interpolates one fighter between snapshots, using curr directly when the
 *  previous state was RESPAWN or DEAD (where the body is parked off-stage)
 *  so a freshly respawned fighter never sweeps across the camera bounds. */
export function interpolateFighterSnapshot(
  prev: FighterSnapshot,
  curr: FighterSnapshot,
  alpha: number,
): RenderFighterState {
  const base = snapshotToRenderFighter(curr);
  if (prev.state === FighterStateId.RESPAWN || prev.state === FighterStateId.DEAD) {
    return base;
  }
  return {
    ...base,
    x: lerp(fx.toFloat(prev.posX), base.x, alpha),
    y: lerp(fx.toFloat(prev.posY), base.y, alpha),
  };
}
