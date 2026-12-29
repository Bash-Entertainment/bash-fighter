// Blocked melee hits must not record KO attribution. A shield absorbs a hit
// without damage or knockback, so the defender's last attacker and last hit
// tick must stay untouched, matching how blocked item and hazard hits already
// behave (#389). Otherwise a shielded fighter who dies to the ring or falls
// within COMBAT_ATTRIBUTION_TICKS of a blocked hit is miscredited as a
// knockout for the blocked attacker.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, FighterField, type FighterSnapshot } from '../src/sim.ts';
import { makeInputFrame, BUTTON_ATTACK, BUTTON_SHIELD } from '../src/types.ts';
import * as fx from '../src/math/fixed.ts';
import type { ArenaData } from '../src/arena/types.ts';
import { FighterStateId } from '../src/entities/fighter.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';

const NEUTRAL = makeInputFrame(0, 0, 0);
const ATTACK = makeInputFrame(BUTTON_ATTACK, 0, 0);
const SHIELD = makeInputFrame(BUTTON_SHIELD, 0, 0);

function poke(sim: Sim, index: number, field: number, value: number): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ((sim as any).data as Int32Array)[index * FighterField.FIELD_COUNT + field] = value;
}

/** Fighter 0 on the left, fighter 1 on the right, close enough for a jab. */
function duel(): Sim {
  const arena: ArenaData = {
    name: 'Shield Block Attribution Floor',
    platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
    blastMinX: fx.fromInt(-200),
    blastMaxX: fx.fromInt(200),
    blastMinY: fx.fromInt(-120),
    blastMaxY: fx.fromInt(220),
    spawnPoints: [
      { x: fx.fromInt(-6), y: fx.fromInt(0) },
      { x: fx.fromInt(6), y: fx.fromInt(0) },
    ],
  };
  const sim = new Sim(391, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, { winCondition: 'timedKO' });
  sim.advance([makeInputFrame(0, fx.fromFloat(0.6), 0), makeInputFrame(0, fx.fromFloat(-0.6), 0)]);
  for (let t = 0; t < 30; t++) sim.advance([NEUTRAL, NEUTRAL]);
  return sim;
}

/** Hold shield, then jab until the jab lands on it. */
function landBlockedJab(sim: Sim): FighterSnapshot {
  for (let t = 0; t < 5; t++) sim.advance([NEUTRAL, SHIELD]);
  const before = sim.getFighter(1);
  assert.equal(before.state, FighterStateId.SHIELD, 'test setup: defender is shielding');
  for (let t = 0; t < 20; t++) {
    sim.advance([t === 0 ? ATTACK : NEUTRAL, SHIELD]);
    const after = sim.getFighter(1);
    if (after.shieldHealth < before.shieldHealth) {
      assert.equal(after.percent, 0, 'the jab is blocked, no damage');
      assert.ok(after.shieldStun > 0, 'the jab is blocked, shieldstun applied');
      return after;
    }
  }
  assert.fail('the jab never landed on the shield');
}

describe('Blocked melee hits do not record KO attribution', () => {
  it('a blocked melee hit leaves lastAttacker and lastHitTick untouched', () => {
    const sim = duel();
    const after = landBlockedJab(sim);
    assert.equal(after.lastAttacker, -1, 'blocked hit must not record the attacker');
    assert.equal(after.lastHitTick, -1, 'blocked hit must not record a hit tick');
  });

  it('a ring death right after a blocked hit is a ring death, not a knockout', () => {
    const sim = duel();
    landBlockedJab(sim);
    // Cross the hard ring margin so the next blast-zone check eliminates
    // fighter 1 well inside COMBAT_ATTRIBUTION_TICKS of the blocked hit.
    poke(sim, 1, FighterField.POS_X, fx.fromInt(291));
    sim.advance([NEUTRAL, NEUTRAL]);
    const elimination = sim.eliminationEvents.find((e) => e.fighterIndex === 1);
    assert.ok(elimination, 'fighter 1 should be eliminated past the hard ring margin');
    assert.equal(elimination.cause, 'ring', 'a ring death after a blocked hit is not a knockout');
    assert.equal(elimination.attacker, -1, 'nobody is credited');
    assert.equal(sim.getFighter(0).koCount, 0, 'the blocked attacker gets no KO credit');
  });
});
