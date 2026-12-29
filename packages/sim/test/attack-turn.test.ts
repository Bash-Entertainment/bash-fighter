// A direction pressed together with attack, or while attack is held, must aim
// the attack. The turn used to happen only on ticks where no attack started,
// so holding attack locked the fighter's facing for good.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.ts';
import { BUTTON_ATTACK, BUTTON_SPECIAL, makeInputFrame } from '../src/types.ts';
import { FighterStateId } from '../src/entities/fighter.ts';
import * as fx from '../src/math/fixed.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';

const IDLE = makeInputFrame();
const LEFT = fx.neg(fx.ONE);

/** A grounded fighter facing right. */
function facingRight(): Sim {
  const sim = new Sim(1, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER]);
  for (let i = 0; i < 120 && !sim.getFighter(0).grounded; i++) sim.advance([IDLE, IDLE]);
  sim.advance([makeInputFrame(0, fx.ONE), IDLE]);
  sim.advance([IDLE, IDLE]);
  assert.equal(sim.getFighter(0).facing, 1);
  return sim;
}

describe('Sim: turning into an attack', () => {
  for (const [name, button] of [['attack', BUTTON_ATTACK], ['special', BUTTON_SPECIAL]] as const) {
    it(`${name} pressed on the same tick as left swings left`, () => {
      const sim = facingRight();
      sim.advance([makeInputFrame(button, LEFT), IDLE]);
      assert.equal(sim.getFighter(0).state, FighterStateId.ATTACK);
      assert.equal(sim.getFighter(0).facing, -1);
    });
  }

  it('holding attack while changing direction turns for the next swing', () => {
    const sim = facingRight();
    sim.advance([makeInputFrame(BUTTON_ATTACK, fx.ONE), IDLE]);
    assert.equal(sim.getFighter(0).facing, 1);
    for (let i = 0; i < 80; i++) sim.advance([makeInputFrame(BUTTON_ATTACK, LEFT), IDLE]);
    assert.equal(sim.getFighter(0).facing, -1);
  });

  it('a swing already under way does not turn', () => {
    const sim = facingRight();
    sim.advance([makeInputFrame(BUTTON_ATTACK), IDLE]);
    for (let i = 0; i < 4; i++) sim.advance([makeInputFrame(0, LEFT), IDLE]);
    assert.equal(sim.getFighter(0).state, FighterStateId.ATTACK);
    assert.equal(sim.getFighter(0).facing, 1);
  });
});
