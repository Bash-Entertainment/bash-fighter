import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUTTON_ATTACK, FighterStateId, fixed as fx, makeInputFrame, type FighterSnapshot, type Sim } from '@bash-fighter/sim';
import { createMatchSim, PLACEHOLDER_CHARACTER } from '@bash-fighter/content';
import type { EffectEvent, HitEvent } from '../src/effects-events.ts';
import {
  MOVING_VICTIM_TRUST_TICKS,
  PredictedHitLedger,
  STILL_VICTIM_TRUST_TICKS,
  trustedHitsThisTick,
} from '../src/predicted-hits.ts';

const ME = 0;
const VICTIM = 1;
const SNAPSHOT_TICK = 500;

const hit = (over: Partial<HitEvent> = {}): HitEvent => ({
  type: 'hit', fighterIndex: VICTIM, attackerIndex: ME, strength: 0.5, strong: false, medium: true, damage: 6, dirX: 1, dirY: 0, ...over,
});

/** The server reports hits on VICTIM that connected on client input tick `inputTick`. */
function report(ledger: PredictedHitLedger, inputTick: number, ackedTick: number, events: EffectEvent[] = [hit()], slot = ME): EffectEvent[] {
  const lastHitTick = SNAPSHOT_TICK - 1 - (ackedTick - inputTick);
  const snapshot = [{ lastHitTick: -1 }, { lastHitTick }] as FighterSnapshot[];
  return ledger.settle(events, snapshot, slot, SNAPSHOT_TICK, ackedTick);
}

const partOf = (e: EffectEvent | undefined): string | undefined => (e?.type === 'hit' ? e.part : undefined);

test('a predicted hit plays once across replays, and its confirmation only launches the victim', () => {
  const ledger = new PredictedHitLedger();
  assert.equal(ledger.predict(VICTIM, 100), true);
  assert.equal(ledger.predict(VICTIM, 100), false, 'the next replay sees the same hit');
  assert.equal(ledger.predict(VICTIM, 101), false, 'a replay may move the contact by a tick');
  assert.equal(partOf(report(ledger, 101, 102)[0]), 'launch');
  assert.equal(ledger.predict(VICTIM, 100), false, 'still not replayable after the confirmation');
});

test('an unpredicted hit plays in full, and a late prediction of it stays silent', () => {
  const ledger = new PredictedHitLedger();
  assert.equal(partOf(report(ledger, 100, 102)[0]), undefined);
  assert.equal(ledger.predict(VICTIM, 100), false);
});

test('a rejected prediction expires and does not swallow a later real hit', () => {
  const ledger = new PredictedHitLedger();
  ledger.predict(VICTIM, 100);
  assert.equal(partOf(report(ledger, 113, 114)[0]), undefined, 'the next swing on the same victim');

  ledger.predict(VICTIM, 200);
  report(ledger, 0, 220, []);
  assert.equal(partOf(report(ledger, 200, 221)[0]), undefined, 'forgotten once the server is past it');
});

test('two swings on one victim are two hits', () => {
  const ledger = new PredictedHitLedger();
  assert.equal(ledger.predict(VICTIM, 100), true);
  assert.equal(ledger.predict(VICTIM, 113), true);
  assert.equal(partOf(report(ledger, 100, 101)[0]), 'launch');
  assert.equal(partOf(report(ledger, 113, 114)[0]), 'launch');
});

test('spectators, other fighters\' hits and other events pass through untouched', () => {
  const ledger = new PredictedHitLedger();
  ledger.predict(VICTIM, 100);
  const asSpectator = [hit()];
  assert.deepEqual(report(ledger, 100, 102, asSpectator, -1), asSpectator);
  const others: EffectEvent[] = [hit({ attackerIndex: 2 }), { type: 'knockout', fighterIndex: VICTIM }];
  assert.deepEqual(report(ledger, 100, 102, others), others);
});

/** Swings beside the nearest fighter until a swing connects. */
function landHit(): { sim: Sim; snapshot: FighterSnapshot[]; hitTick: number } {
  const sim = createMatchSim(1, 20, { introFreezeTicks: 0 }, new Array(20).fill(PLACEHOLDER_CHARACTER));
  const all = (): FighterSnapshot[] => Array.from({ length: 20 }, (_, i) => sim.getFighter(i));
  for (let tick = 0; tick < 600; tick++) {
    const snapshot = all();
    const [me, ...others] = snapshot as [FighterSnapshot, ...FighterSnapshot[]];
    const distance = (f: FighterSnapshot): number => Math.hypot(f.posX - me.posX, f.posY - me.posY);
    const target = others.reduce((a, b) => (distance(b) < distance(a) ? b : a));
    const inputs = snapshot.map(() => makeInputFrame());
    const gap = target.posX - me.posX;
    const inReach = Math.abs(gap) < fx.fromFloat(15);
    inputs[ME] = makeInputFrame(inReach && tick % 2 ? BUTTON_ATTACK : 0, inReach ? 0 : Math.sign(gap) * fx.ONE, 0);
    sim.advance(inputs);
    if (sim.getFighter(ME).hitstopTicks > 0 && all().some((f) => f.lastAttacker === ME)) return { sim, snapshot, hitTick: tick };
  }
  throw new Error('no swing connected');
}

test('a hit is trusted only close to the snapshot, and less so on a moving or shielding victim', () => {
  const { sim, snapshot, hitTick } = landHit();
  const count = (over: Partial<FighterSnapshot>, ticksPast: number): number =>
    trustedHitsThisTick(sim, ME, snapshot.map((f) => ({ ...f, ...over })), hitTick - ticksPast).length;
  const still = { velX: 0, velY: 0, state: FighterStateId.IDLE };
  const moving = { ...still, velX: fx.fromFloat(3) };

  assert.ok(count(still, STILL_VICTIM_TRUST_TICKS) > 0);
  assert.equal(count(still, STILL_VICTIM_TRUST_TICKS + 1), 0);
  assert.ok(count(moving, MOVING_VICTIM_TRUST_TICKS) > 0);
  assert.equal(count(moving, MOVING_VICTIM_TRUST_TICKS + 1), 0);
  assert.equal(count({ ...still, state: FighterStateId.SHIELD }, 0), 0);
});
