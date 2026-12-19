// Same-frame trades (#219). Hits are resolved attacker by attacker in slot
// order, and a hit puts its defender into HITSTUN. If the later attacker's
// own hitboxes were then read live, a lower slot's hit would cancel the
// higher slot's hit on that very tick: two fighters jabbing on the same
// frame would always resolve in the lower slot's favour. Both hits must
// land. A hit that lands a frame *before* the other fighter's active window
// still interrupts it, as before.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.ts';
import { makeInputFrame, BUTTON_ATTACK } from '../src/types.ts';
import * as fx from '../src/math/fixed.ts';
import type { ArenaData } from '../src/arena/types.ts';
import { FighterStateId } from '../src/entities/fighter.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';

const NEUTRAL = makeInputFrame(0, 0, 0);
const ATTACK = makeInputFrame(BUTTON_ATTACK, 0, 0);

/** Two fighters 12 units apart (inside jab range), facing each other.
 *  `lowSlotOnLeft` decides whether slot 0 or slot 1 stands on the left. */
function duel(lowSlotOnLeft: boolean): Sim {
  const left = { x: fx.fromInt(-6), y: fx.fromInt(0) };
  const right = { x: fx.fromInt(6), y: fx.fromInt(0) };
  const arena: ArenaData = {
    name: 'Trade Floor',
    platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
    blastMinX: fx.fromInt(-200),
    blastMaxX: fx.fromInt(200),
    blastMinY: fx.fromInt(-120),
    blastMaxY: fx.fromInt(220),
    spawnPoints: lowSlotOnLeft ? [left, right] : [right, left],
  };
  const sim = new Sim(219, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, { winCondition: 'timedKO' });
  // Face each other: one tap toward the opponent, then settle.
  const leftSlot = lowSlotOnLeft ? 0 : 1;
  const tapRight = makeInputFrame(0, fx.fromFloat(0.6), 0);
  const tapLeft = makeInputFrame(0, fx.fromFloat(-0.6), 0);
  sim.advance(leftSlot === 0 ? [tapRight, tapLeft] : [tapLeft, tapRight]);
  for (let t = 0; t < 30; t++) sim.advance([NEUTRAL, NEUTRAL]);
  const f0 = sim.getFighter(0);
  const f1 = sim.getFighter(1);
  assert.equal(f0.percent, 0);
  assert.equal(f1.percent, 0);
  assert.ok(fx.abs(fx.sub(f1.posX, f0.posX)) < fx.fromInt(16), 'fighters should be within jab range');
  assert.ok(f0.facing !== f1.facing, 'fighters should face each other');
  return sim;
}

/** Press attack for fighter 0 on tick `start0` and for fighter 1 on tick
 *  `start1` (relative), run until someone takes damage, plus a few ticks.
 *  Returns the tick (relative) of the first hit and each fighter's state
 *  and percent at that tick. */
function exchange(sim: Sim, start0: number, start1: number) {
  for (let t = 0; t < 60; t++) {
    sim.advance([t === start0 ? ATTACK : NEUTRAL, t === start1 ? ATTACK : NEUTRAL]);
    const f0 = sim.getFighter(0);
    const f1 = sim.getFighter(1);
    if (f0.percent > 0 || f1.percent > 0) {
      return {
        at: t,
        hit0: f0.percent > 0,
        hit1: f1.percent > 0,
        state0: f0.state,
        state1: f1.state,
      };
    }
  }
  assert.fail('no hit landed within 60 ticks');
}

describe('Same-frame trades are resolved both ways (#219)', () => {
  for (const lowSlotOnLeft of [true, false]) {
    const layout = lowSlotOnLeft ? 'slot 0 on the left' : 'slot 0 on the right';

    it(`two fighters jabbing on the same frame both get hit (${layout})`, () => {
      const r = exchange(duel(lowSlotOnLeft), 0, 0);
      assert.equal(r.hit0, true, 'slot 0 takes the trade hit');
      assert.equal(r.hit1, true, 'slot 1 takes the trade hit, not cancelled by slot 0 resolving first');
      assert.equal(r.state0, FighterStateId.HITSTUN);
      assert.equal(r.state1, FighterStateId.HITSTUN);
    });

    it(`a hit landing a frame earlier still interrupts the later jab (${layout})`, () => {
      // Lower slot first...
      const early0 = exchange(duel(lowSlotOnLeft), 0, 1);
      assert.equal(early0.hit1, true, 'slot 1 is hit by the earlier jab');
      assert.equal(early0.hit0, false, 'slot 0 is never hit: slot 1 was interrupted before its active frame');
      assert.equal(early0.state1, FighterStateId.HITSTUN);
      // ...and higher slot first: timing decides, not slot order.
      const early1 = exchange(duel(lowSlotOnLeft), 1, 0);
      assert.equal(early1.hit0, true, 'slot 0 is hit by the earlier jab');
      assert.equal(early1.hit1, false, 'slot 1 is never hit: slot 0 was interrupted before its active frame');
      assert.equal(early1.state0, FighterStateId.HITSTUN);
    });
  }
});
