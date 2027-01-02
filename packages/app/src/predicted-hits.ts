// Plays the feedback for a hit the local player lands before the server
// reports it, and keeps the server's later report from playing it twice.
// A prediction is trusted only a few ticks past the newest snapshot: the
// further ahead, the more often the victim has moved or the local fighter was
// hit first. A hit predicted further ahead gets another chance when the next
// snapshot replays it. Presentation only and DOM-free.
import { fixed as fx, FighterStateId, type FighterSnapshot, type Sim } from '@bash-fighter/sim';
import { detectFighterEvents, type EffectEvent, type HitEvent } from './effects-events.ts';

/** How many ticks past the newest snapshot a hit is trusted. */
export const MOVING_VICTIM_TRUST_TICKS = 3;
export const STILL_VICTIM_TRUST_TICKS = 9;
const STILL_SPEED = 1; // world units per tick

function isTrusted(victim: FighterSnapshot, ticksPastSnapshot: number): boolean {
  // Replay gives opponents neutral input, which drops their shield.
  if (victim.state === FighterStateId.SHIELD) return false;
  const still = Math.hypot(fx.toFloat(victim.velX), fx.toFloat(victim.velY)) < STILL_SPEED;
  return ticksPastSnapshot <= (still ? STILL_VICTIM_TRUST_TICKS : MOVING_VICTIM_TRUST_TICKS);
}

/** The trusted hits `slot` landed on the tick `sim` has just advanced
 * through. `snapshot` is every fighter in the newest server snapshot, taken
 * at `snapshotTick`. */
export function trustedHitsThisTick(
  sim: Sim,
  slot: number,
  snapshot: readonly FighterSnapshot[],
  snapshotTick: number,
): HitEvent[] {
  const hitTick = sim.getTick() - 1;
  const ticksPastSnapshot = hitTick - snapshotTick;
  if (ticksPastSnapshot > STILL_VICTIM_TRUST_TICKS) return [];
  if (sim.getFighter(slot).hitstopTicks === 0) return []; // landing a hit always stops the attacker
  const predicted = snapshot.map((_, i) => sim.getFighter(i));
  return detectFighterEvents(snapshot, predicted, snapshot.length).filter(
    (e): e is HitEvent =>
      e.type === 'hit' &&
      e.attackerIndex === slot &&
      e.fighterIndex !== slot &&
      predicted[e.fighterIndex]?.lastHitTick === hitTick &&
      isTrusted(snapshot[e.fighterIndex] as FighterSnapshot, ticksPastSnapshot),
  );
}

/** How far apart the predicted and confirmed input ticks of one hit may be:
 * the victim can be touched earlier or later in the move's active window,
 * and the server repeats or folds inputs under jitter. Shorter than the
 * fastest attack, so two swings at one victim stay separate hits. */
export const HIT_MATCH_TICKS = 8;

interface PlayedHit {
  victim: number;
  inputTick: number;
  confirmed: boolean;
}

export class PredictedHitLedger {
  private hits: PlayedHit[] = [];

  /** True when this predicted hit is new and its feedback should play now. */
  predict(victim: number, inputTick: number): boolean {
    if (this.find(victim, inputTick)) return false;
    this.hits.push({ victim, inputTick, confirmed: false });
    return true;
  }

  /** Records a hit the server reported. True when its feedback already
   * played as a prediction. */
  confirm(victim: number, inputTick: number): boolean {
    const played = this.find(victim, inputTick, (h) => !h.confirmed);
    if (played) {
      played.confirmed = true;
      return true;
    }
    this.hits.push({ victim, inputTick, confirmed: true });
    return false;
  }

  /** Forgets hits the server can no longer report, once it has applied every
   * input up to `ackedTick`. */
  expire(ackedTick: number): void {
    this.hits = this.hits.filter((h) => h.inputTick + HIT_MATCH_TICKS > ackedTick);
  }

  /** Marks the hits in one snapshot's events that already played, so only
   * their launch still shows. `slot` is -1 for a spectator. */
  settle(
    events: readonly EffectEvent[],
    snapshot: readonly FighterSnapshot[],
    slot: number,
    snapshotTick: number,
    ackedTick: number,
  ): EffectEvent[] {
    const settled = events.map((e): EffectEvent => {
      if (slot < 0 || e.type !== 'hit' || e.attackerIndex !== slot || e.fighterIndex === slot) return e;
      const hitTick = snapshot[e.fighterIndex]?.lastHitTick;
      if (hitTick === undefined) return e;
      const inputTick = ackedTick - (snapshotTick - 1 - hitTick);
      return this.confirm(e.fighterIndex, inputTick) ? { ...e, part: 'launch' } : e;
    });
    this.expire(ackedTick);
    return settled;
  }

  reset(): void {
    this.hits = [];
  }

  private find(victim: number, inputTick: number, accept: (h: PlayedHit) => boolean = () => true): PlayedHit | undefined {
    let best: PlayedHit | undefined;
    for (const h of this.hits) {
      const distance = Math.abs(h.inputTick - inputTick);
      if (h.victim !== victim || distance > HIT_MATCH_TICKS || !accept(h)) continue;
      if (!best || distance < Math.abs(best.inputTick - inputTick)) best = h;
    }
    return best;
  }
}
