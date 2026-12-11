import { fixed as fx, type FighterSnapshot } from '@bash-fighter/sim';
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
