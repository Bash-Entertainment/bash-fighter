// Same-tick bat swings (#390). Item swings used to resolve inside the
// per-fighter step, so the lower slot's bat hit put the higher slot into
// HITSTUN before its own swing was processed: the lower slot always won.
// Both swings are now applied after every fighter has stepped, so both
// bats land whichever slot each fighter occupies.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, MAX_ITEMS } from '../src/sim.ts';
import { makeInputFrame, BUTTON_ATTACK } from '../src/types.ts';
import * as fx from '../src/math/fixed.ts';
import type { ArenaData } from '../src/arena/types.ts';
import { FighterStateId } from '../src/entities/fighter.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';
import { BASH_FIGHTER_ITEM_SET } from '../../content/src/items/data.ts';

const NEUTRAL = makeInputFrame(0, 0, 0);
const ATTACK = makeInputFrame(BUTTON_ATTACK, 0, 0);
const BAT_ONLY = [BASH_FIGHTER_ITEM_SET.find((i) => i.kind === 'melee')!];

/** Two fighters face to face with bats. `slot0OnLeft` swaps which slot
 *  stands on the left, so the same scenario runs with the slots reversed. */
function duel(slot0OnLeft: boolean): Sim {
  const left = { x: fx.fromInt(-6), y: fx.fromInt(0) };
  const right = { x: fx.fromInt(6), y: fx.fromInt(0) };
  const arena: ArenaData = {
    name: 'Bat Trade Floor',
    platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
    blastMinX: fx.fromInt(-200),
    blastMaxX: fx.fromInt(200),
    blastMinY: fx.fromInt(-120),
    blastMaxY: fx.fromInt(220),
    spawnPoints: slot0OnLeft ? [left, right] : [right, left],
  };
  const sim = new Sim(390, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {
    winCondition: 'timedKO',
    weaponSlots: [0, 1],
    weaponUntilTick: 1,
    itemSpawnIntervalTicks: 1_000_000,
  }, BAT_ONLY);
  // Face each other: one tap toward the opponent, then settle.
  const tapRight = makeInputFrame(0, fx.fromFloat(0.6), 0);
  const tapLeft = makeInputFrame(0, fx.fromFloat(-0.6), 0);
  sim.advance(slot0OnLeft ? [tapRight, tapLeft] : [tapLeft, tapRight]);
  for (let t = 0; t < 30; t++) sim.advance([NEUTRAL, NEUTRAL]);
  for (const f of [0, 1]) {
    let held = false;
    for (let s = 0; s < MAX_ITEMS; s++) {
      const it = sim.getItem(s);
      if (it.active && it.state === 1 && it.holder === f) held = true;
    }
    assert.ok(held, `setup: fighter ${f} should hold a bat`);
  }
  const f0 = sim.getFighter(0);
  const f1 = sim.getFighter(1);
  assert.equal(f0.percent, 0);
  assert.equal(f1.percent, 0);
  assert.ok(f0.facing !== f1.facing, 'fighters should face each other');
  return sim;
}

describe('Same-tick bat swings both land (#390)', () => {
  for (const slot0OnLeft of [true, false]) {
    const layout = slot0OnLeft ? 'slot 0 on the left' : 'slot 0 on the right';

    it(`two fighters swinging bats on the same tick both get hit (${layout})`, () => {
      const sim = duel(slot0OnLeft);
      sim.advance([ATTACK, ATTACK]);
      const f0 = sim.getFighter(0);
      const f1 = sim.getFighter(1);
      assert.ok(f0.percent > 0, 'slot 0 takes the bat hit');
      assert.ok(f1.percent > 0, 'slot 1 takes the bat hit, not cancelled by slot 0 resolving first');
      assert.equal(f0.state, FighterStateId.HITSTUN);
      assert.equal(f1.state, FighterStateId.HITSTUN);
    });
  }
});
