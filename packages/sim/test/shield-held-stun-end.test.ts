// Held shield across shieldstun expiry (#328). When ordinary shieldstun ends
// while the defender is still grounded and holding shield, they must remain
// in SHIELD on that exact tick with no 1-tick IDLE gap for a follow-up hit to
// slip through. Releasing shield or ending a shield break must still exit to
// IDLE (and refill shield on break).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, FighterField, SHIELD_BREAK_HITSTUN_TICKS, SHIELD_MAX_HEALTH } from '../src/sim.ts';
import { makeInputFrame, BUTTON_ATTACK, BUTTON_SHIELD } from '../src/types.ts';
import * as fx from '../src/math/fixed.ts';
import type { ArenaData } from '../src/arena/types.ts';
import { FighterStateId } from '../src/entities/fighter.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';

const NEUTRAL = makeInputFrame(0, 0, 0);
const SHIELD = makeInputFrame(BUTTON_SHIELD, 0, 0);
const JAB = makeInputFrame(BUTTON_ATTACK, 0, 0);

const LEFT_X = fx.fromInt(-16);
const RIGHT_X = fx.fromInt(16);

function poke(sim: Sim, index: number, field: number, value: number): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ((sim as any).data as Int32Array)[index * FighterField.FIELD_COUNT + field] = value;
}

function pinAttackers(sim: Sim): void {
  poke(sim, 1, FighterField.POS_X, LEFT_X);
  poke(sim, 1, FighterField.FACING, 1);
  poke(sim, 2, FighterField.POS_X, RIGHT_X);
  poke(sim, 2, FighterField.FACING, -1);
}

function setupCrossfire(): Sim {
  const arena: ArenaData = {
    name: 'Shield Stun End Floor',
    platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
    blastMinX: fx.fromInt(-200),
    blastMaxX: fx.fromInt(200),
    blastMinY: fx.fromInt(-120),
    blastMaxY: fx.fromInt(220),
    spawnPoints: [
      { x: fx.fromInt(0), y: fx.fromInt(0) },
      { x: LEFT_X, y: fx.fromInt(0) },
      { x: RIGHT_X, y: fx.fromInt(0) },
    ],
  };
  const sim = new Sim(328, 3, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {
    winCondition: 'timedKO',
  });
  for (let t = 0; t < 30; t++) {
    pinAttackers(sim);
    sim.advance([SHIELD, NEUTRAL, NEUTRAL]);
  }
  assert.equal(sim.getFighter(0).state, FighterStateId.SHIELD, 'defender should start in SHIELD');
  return sim;
}

describe('Held shield stays active when shieldstun ends (#328)', () => {
  it('blocks a second hit landing on the exact tick shieldstun ends while shield is still held', () => {
    const sim = setupCrossfire();
    let firstHitTick = -1;

    // Attacker 1 jabs at t=0 (3 startup ticks, 3 ticks of shieldstun).
    // Attacker 2 jabs at t=3 so its hit lands on firstHitTick + 3, the exact
    // tick when the first hit's shieldstun reaches 0.
    for (let t = 0; t < 20; t++) {
      pinAttackers(sim);
      const a1 = t === 0 ? JAB : NEUTRAL;
      const a2 = t === 3 ? JAB : NEUTRAL;
      sim.advance([SHIELD, a1, a2]);
      const d = sim.getFighter(0);
      const tickSimulated = sim.getTick() - 1;
      if (firstHitTick < 0 && d.shieldStun > 0) {
        firstHitTick = tickSimulated;
        assert.equal(d.shieldStun, 3, 'first jab applies 3 ticks of shieldstun');
      } else if (firstHitTick >= 0 && tickSimulated === firstHitTick + 3) {
        assert.equal(d.percent, 0, 'held shield must block the second hit with no damage leak');
        assert.equal(d.state, FighterStateId.SHIELD, 'defender must stay in SHIELD on expiry tick');
        assert.ok(d.shieldHealth < fx.fromInt(97), 'second hit also drains shield health');
        assert.equal(d.shieldStun, 3, 'second blocked hit applies fresh shieldstun');
        return;
      }
    }
    assert.fail('second jab never reached the shieldstun-expiry tick');
  });

  it('drops to IDLE and takes the hit when shield is released on the tick shieldstun ends', () => {
    const sim = setupCrossfire();
    let firstHitTick = -1;

    for (let t = 0; t < 20; t++) {
      pinAttackers(sim);
      const releaseNow = firstHitTick >= 0 && sim.getTick() === firstHitTick + 3;
      sim.advance([releaseNow ? NEUTRAL : SHIELD, t === 0 ? JAB : NEUTRAL, t === 3 ? JAB : NEUTRAL]);
      const d = sim.getFighter(0);
      const tickSimulated = sim.getTick() - 1;
      if (firstHitTick < 0 && d.shieldStun > 0) {
        firstHitTick = tickSimulated;
      } else if (firstHitTick >= 0 && tickSimulated === firstHitTick + 3) {
        assert.ok(d.percent > 0, 'releasing shield on expiry tick lets the second hit land');
        assert.equal(d.state, FighterStateId.HITSTUN);
        return;
      }
    }
    assert.fail('second jab never reached the shieldstun-expiry tick');
  });

  it('still transitions to IDLE and refills shield when a shield break ends even if shield is held', () => {
    const sim = setupCrossfire();
    // Drain shield to just 1 so the first jab breaks it.
    poke(sim, 0, FighterField.SHIELD_HEALTH, fx.fromInt(1));
    let breakTick = -1;
    for (let t = 0; t < 10; t++) {
      pinAttackers(sim);
      sim.advance([SHIELD, t === 0 ? JAB : NEUTRAL, NEUTRAL]);
      if (sim.getFighter(0).shieldStun === SHIELD_BREAK_HITSTUN_TICKS) {
        breakTick = sim.getTick();
        break;
      }
    }
    assert.ok(breakTick >= 0, 'shield should break');

    for (let t = 1; t < SHIELD_BREAK_HITSTUN_TICKS; t++) {
      pinAttackers(sim);
      sim.advance([SHIELD, NEUTRAL, NEUTRAL]);
    }
    assert.equal(sim.getFighter(0).shieldStun, 1);
    pinAttackers(sim);
    sim.advance([SHIELD, NEUTRAL, NEUTRAL]);
    const ended = sim.getFighter(0);
    assert.equal(ended.shieldStun, 0);
    assert.equal(ended.shieldHealth, SHIELD_MAX_HEALTH, 'shield refills when break stun expires');
    assert.equal(ended.state, FighterStateId.IDLE, 'break stun still ends in IDLE');
  });
});
