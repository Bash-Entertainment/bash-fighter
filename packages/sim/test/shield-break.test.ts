// Shield break (#217). Draining a shield to zero must actually open the
// defender: they leave SHIELD for up to SHIELD_BREAK_HITSTUN_TICKS with an
// empty shield, unable to act. A hit in that window lands as a normal hit
// (not on the shield, and never as a small shieldstun) and ends the break:
// the fighter is launched, then free after hitstun with a full shield. A
// break nobody punishes refills the shield when the stun runs out.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, FighterField, SHIELD_BREAK_HITSTUN_TICKS, SHIELD_MAX_HEALTH, SHIELD_REGEN_PER_TICK, type FighterSnapshot } from '../src/sim.ts';
import { makeInputFrame, BUTTON_ATTACK, BUTTON_SHIELD } from '../src/types.ts';
import * as fx from '../src/math/fixed.ts';
import type { ArenaData } from '../src/arena/types.ts';
import { FighterStateId } from '../src/entities/fighter.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';

const NEUTRAL = makeInputFrame(0, 0, 0);
const ATTACK = makeInputFrame(BUTTON_ATTACK, 0, 0);
const SHIELD = makeInputFrame(BUTTON_SHIELD, 0, 0);

/** Fighter 0 on the left, fighter 1 on the right, 12 units apart (inside
 *  jab range) and facing each other, both idle on a wide flat stage. */
function duel(): Sim {
  const arena: ArenaData = {
    name: 'Shield Test Floor',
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
  const sim = new Sim(217, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, { winCondition: 'timedKO' });
  sim.advance([makeInputFrame(0, fx.fromFloat(0.6), 0), makeInputFrame(0, fx.fromFloat(-0.6), 0)]);
  for (let t = 0; t < 30; t++) sim.advance([NEUTRAL, NEUTRAL]);
  const f0 = sim.getFighter(0);
  const f1 = sim.getFighter(1);
  assert.ok(f0.facing > 0 && f1.facing < 0, 'fighters should face each other');
  return sim;
}

/** Fighter 1 holds shield while fighter 0 jabs (pressing on every other
 *  tick so each jab is a fresh activation) until the shield breaks.
 *  Returns fighter 1's snapshot on the break tick and the tick before it.
 *  (A jab can slip in on the last tick of an ordinary shieldstun, which
 *  ends in IDLE before the held shield is raised again, so fighter 1 may
 *  already have some percent here; tests compare against a baseline.) */
function breakShield(sim: Sim): { f1: FighterSnapshot; before: FighterSnapshot } {
  for (let t = 0; t < 2000; t++) {
    const before = sim.getFighter(1);
    sim.advance([t % 2 === 0 ? ATTACK : NEUTRAL, SHIELD]);
    const f1 = sim.getFighter(1);
    if (f1.shieldStun === SHIELD_BREAK_HITSTUN_TICKS) {
      assert.equal(before.state, FighterStateId.SHIELD, 'the breaking hit must land on a raised shield');
      return { f1, before };
    }
  }
  assert.fail('the shield never broke');
}

/** Let fighter 0 finish whatever jab it was in, without attacking again. */
function attackerRecovers(sim: Sim, defenderInput = SHIELD): void {
  for (let t = 0; t < 20; t++) sim.advance([NEUTRAL, defenderInput]);
}

describe('Shield break opens the defender (#217)', () => {
  it('repeated hits break the shield: out of SHIELD, full break stun, shield empty', () => {
    const sim = duel();
    const { f1, before } = breakShield(sim);
    assert.notEqual(f1.state, FighterStateId.SHIELD, 'a broken shield must drop the fighter out of SHIELD');
    assert.equal(f1.shieldStun, SHIELD_BREAK_HITSTUN_TICKS);
    assert.equal(f1.shieldHealth, 0, 'shield health stays empty while the shield is broken');
    assert.equal(f1.percent, before.percent, 'the breaking hit itself is still a blocked hit');
  });

  it('a broken fighter cannot shield or act during the break stun', () => {
    const sim = duel();
    breakShield(sim);
    const start = sim.getFighter(1);
    // Mash shield, attack and movement: nothing may happen until the stun ends.
    for (let t = 1; t < SHIELD_BREAK_HITSTUN_TICKS; t++) {
      const buttons = t % 2 === 0 ? BUTTON_SHIELD : BUTTON_ATTACK;
      sim.advance([NEUTRAL, makeInputFrame(buttons, fx.fromFloat(1), 0)]);
      const f1 = sim.getFighter(1);
      assert.notEqual(f1.state, FighterStateId.SHIELD, `tick ${t}: re-shielded during the break`);
      assert.notEqual(f1.state, FighterStateId.ATTACK, `tick ${t}: attacked during the break`);
      assert.equal(f1.posX, start.posX, `tick ${t}: moved during the break`);
      assert.equal(f1.shieldStun, SHIELD_BREAK_HITSTUN_TICKS - t);
      assert.equal(f1.shieldHealth, 0);
    }
  });

  it('a hit during the break window is a normal hit, not a blocked one or a small shieldstun', () => {
    const sim = duel();
    breakShield(sim);
    attackerRecovers(sim);
    const before = sim.getFighter(1);
    assert.ok(before.shieldStun > 60, 'still well inside the break window');

    let hit: FighterSnapshot | null = null;
    for (let t = 0; t < 20 && hit === null; t++) {
      sim.advance([t === 0 ? ATTACK : NEUTRAL, SHIELD]);
      const f1 = sim.getFighter(1);
      if (f1.percent > before.percent) hit = f1;
    }
    assert.ok(hit !== null, 'the jab should connect on the broken fighter');
    assert.equal(hit.state, FighterStateId.HITSTUN, 'a normal hit: HITSTUN, not a blocked hit');
    assert.ok(hit.hitstun > 0);
    assert.equal(hit.shieldStun, 0, 'the hit ends the break instead of replacing it with shieldstun');
    assert.equal(hit.shieldHealth, SHIELD_MAX_HEALTH, 'no shield loss, and the shield is back once the break ends');
  });

  it('after the break stun the fighter is IDLE with a full shield and can shield again', () => {
    const sim = duel();
    breakShield(sim);
    for (let t = 1; t < SHIELD_BREAK_HITSTUN_TICKS; t++) sim.advance([NEUTRAL, NEUTRAL]);
    assert.equal(sim.getFighter(1).shieldStun, 1);
    sim.advance([NEUTRAL, NEUTRAL]);
    const ended = sim.getFighter(1);
    assert.equal(ended.shieldStun, 0);
    assert.equal(ended.state, FighterStateId.IDLE);
    assert.equal(ended.shieldHealth, SHIELD_MAX_HEALTH, 'the shield refills when the break ends');
    sim.advance([NEUTRAL, SHIELD]);
    assert.equal(sim.getFighter(1).state, FighterStateId.SHIELD);
  });

  it('normal shieldstun (no break) keeps shield health while stunned, then regen resumes', () => {
    const sim = duel();
    let stunned: FighterSnapshot | null = null;
    for (let t = 0; t < 40 && stunned === null; t++) {
      sim.advance([t === 0 ? ATTACK : NEUTRAL, SHIELD]);
      const f1 = sim.getFighter(1);
      if (f1.shieldStun > 0) stunned = f1;
    }
    assert.ok(stunned !== null);
    assert.ok(stunned.shieldHealth > 0 && stunned.shieldHealth < SHIELD_MAX_HEALTH);
    for (let t = 1; t < stunned.shieldStun; t++) sim.advance([NEUTRAL, SHIELD]);
    assert.equal(sim.getFighter(1).shieldHealth, stunned.shieldHealth, 'no refill during shieldstun or with shield up');
    for (let t = 0; t < 40; t++) sim.advance([NEUTRAL, NEUTRAL]);
    const after = sim.getFighter(1);
    assert.equal(after.shieldStun, 0);
    assert.equal(after.shieldHealth, Math.min(SHIELD_MAX_HEALTH, stunned.shieldHealth + 40 * SHIELD_REGEN_PER_TICK), 'regen resumes once shieldstun ends');
  });

  it('a hit during the break ends it: the fighter is launched normally, then free after hitstun, with a full shield', () => {
    const sim = duel();
    breakShield(sim);
    attackerRecovers(sim, NEUTRAL);
    // High percent so the jab launches fighter 1 into the air and hitstun
    // ends while they are still airborne: the case where a leftover break
    // stun would freeze them in mid-air.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const view = (sim as any).data as Int32Array;
    view[FighterField.FIELD_COUNT + FighterField.PERCENT] = fx.fromInt(150);
    let hit: FighterSnapshot | null = null;
    for (let t = 0; t < 20 && hit === null; t++) {
      sim.advance([t === 0 ? ATTACK : NEUTRAL, NEUTRAL]);
      const f1 = sim.getFighter(1);
      if (f1.state === FighterStateId.HITSTUN) hit = f1;
    }
    assert.ok(hit !== null, 'the jab should launch the broken fighter');
    assert.equal(hit.shieldStun, 0, 'the hit ends the break');
    assert.equal(hit.shieldHealth, SHIELD_MAX_HEALTH, 'with a full shield');

    let f1 = sim.getFighter(1);
    while (f1.hitstun > 0) {
      sim.advance([NEUTRAL, NEUTRAL]);
      f1 = sim.getFighter(1);
    }
    assert.equal(f1.grounded, false, 'test setup: hitstun should end in the air');
    assert.equal(f1.shieldStun, 0);
    // Must not hang in mid-air: falls under gravity and lands.
    const yAtHitstunEnd = f1.posY;
    sim.advance([NEUTRAL, NEUTRAL]);
    sim.advance([NEUTRAL, NEUTRAL]);
    assert.notEqual(sim.getFighter(1).posY, yAtHitstunEnd, 'the fighter must not hang in mid-air after hitstun');
    let landed = false;
    for (let t = 0; t < 300 && !landed; t++) {
      sim.advance([NEUTRAL, NEUTRAL]);
      landed = sim.getFighter(1).grounded;
    }
    assert.ok(landed, 'the fighter falls and lands');
    sim.advance([NEUTRAL, NEUTRAL]);
    sim.advance([NEUTRAL, SHIELD]);
    assert.equal(sim.getFighter(1).state, FighterStateId.SHIELD, 'free to shield again once landed');
  });

  it('an item or hazard hit during the break also ends it, so the fighter is not frozen in mid-air', () => {
    const sim = duel();
    breakShield(sim);
    attackerRecovers(sim, NEUTRAL);
    assert.ok(sim.getFighter(1).shieldStun > 60, 'still inside the break window');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const anySim = sim as any;
    (anySim.data as Int32Array)[FighterField.FIELD_COUNT + FighterField.PERCENT] = fx.fromInt(150);
    // A falling-debris style hit (straight up), applied through the item/hazard damage path.
    anySim.applyItemDamage(-1, 1, fx.fromInt(10), fx.fromFloat(6), fx.fromFloat(0.1), 256, false); // no attacker, like debris
    let f1 = sim.getFighter(1);
    assert.equal(f1.state, FighterStateId.HITSTUN);
    assert.equal(f1.shieldStun, 0, 'the hit ends the break');
    assert.equal(f1.shieldHealth, SHIELD_MAX_HEALTH, 'with a full shield');
    while (f1.hitstun > 0) {
      sim.advance([NEUTRAL, NEUTRAL]);
      f1 = sim.getFighter(1);
    }
    assert.equal(f1.grounded, false, 'test setup: hitstun should end in the air');
    const y = f1.posY;
    sim.advance([NEUTRAL, NEUTRAL]);
    sim.advance([NEUTRAL, NEUTRAL]);
    assert.notEqual(sim.getFighter(1).posY, y, 'the fighter must not hang in mid-air after hitstun');
  });
});
