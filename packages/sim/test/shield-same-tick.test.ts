// Same-tick hits on a shielding defender (#264). Hits are resolved attacker
// by attacker in slot order. A defender who started the tick shielding must
// get the same outcome whichever attacker's slot is lower:
//  - a break plus a second hit on the same tick: broken (the second hit is
//    absorbed), never "broken, then launched by the second hit";
//  - two chips that don't break: same health, and the longer shieldstun.
// A hit on a *later* tick still ends a break and launches (#217).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, FighterField, SHIELD_BREAK_HITSTUN_TICKS, type FighterSnapshot } from '../src/sim.ts';
import { makeInputFrame, BUTTON_ATTACK, BUTTON_SHIELD } from '../src/types.ts';
import * as fx from '../src/math/fixed.ts';
import type { ArenaData } from '../src/arena/types.ts';
import { FighterStateId } from '../src/entities/fighter.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';

const NEUTRAL = makeInputFrame(0, 0, 0);
const SHIELD = makeInputFrame(BUTTON_SHIELD, 0, 0);
const JAB = makeInputFrame(BUTTON_ATTACK, 0, 0);
const FTILT_RIGHT = makeInputFrame(BUTTON_ATTACK, fx.fromFloat(0.9), 0);
// Forward tilt: 6 damage (shield loss 7.2, 6 ticks of shieldstun), 6
// startup ticks. Jab: 3 damage (shield loss 3.6, 3 ticks), 3 startup ticks.
// Pressing the jab 3 ticks after the tilt puts both first active frames on
// the same tick.
const JAB_DELAY = 3;

// Spaced so each attack reaches the defender (hurtbox -8..8) but not the
// other attacker: tilt hitbox -13..5, jab hitbox -5..11, attacker hurtboxes
// -28..-12 and 8..24.
const LEFT_X = fx.fromInt(-20);
const RIGHT_X = fx.fromInt(16);

type Who = 'tilt' | 'jab';

/** Defender in slot 0 at x=0, holding shield. The forward-tilt user stands
 *  on the left (facing right), the jab user on the right (facing left).
 *  `tiltSlot` decides which of slots 1/2 the tilt user gets, so swapping it
 *  only swaps resolution order, never positions or timing. */
function setup(tiltSlot: 1 | 2): { sim: Sim; slot: Record<Who, number> } {
  const slot = { tilt: tiltSlot, jab: tiltSlot === 1 ? 2 : 1 };
  const points = [{ x: fx.fromInt(0), y: fx.fromInt(0) }];
  points[slot.tilt] = { x: LEFT_X, y: fx.fromInt(0) };
  points[slot.jab] = { x: RIGHT_X, y: fx.fromInt(0) };
  const arena: ArenaData = {
    name: 'Shield Crossfire',
    platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
    blastMinX: fx.fromInt(-200),
    blastMaxX: fx.fromInt(200),
    blastMinY: fx.fromInt(-120),
    blastMaxY: fx.fromInt(220),
    spawnPoints: points,
  };
  const sim = new Sim(264, 3, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {
    winCondition: 'timedKO',
  });
  for (let t = 0; t < 30; t++) sim.advance(inputs(slot, SHIELD, NEUTRAL, NEUTRAL));
  assert.equal(sim.getFighter(0).state, FighterStateId.SHIELD, 'the defender should be shielding');
  return { sim, slot };
}

function inputs(slot: Record<Who, number>, defender: ReturnType<typeof makeInputFrame>, tilt: ReturnType<typeof makeInputFrame>, jab: ReturnType<typeof makeInputFrame>) {
  const frame = [defender, NEUTRAL, NEUTRAL];
  frame[slot.tilt] = tilt;
  frame[slot.jab] = jab;
  return frame;
}

function poke(sim: Sim, index: number, field: number, value: number): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ((sim as any).data as Int32Array)[index * FighterField.FIELD_COUNT + field] = value;
}

/** Keep the attackers on their marks, facing the defender. */
function pin(sim: Sim, slot: Record<Who, number>): void {
  poke(sim, slot.tilt, FighterField.POS_X, LEFT_X);
  poke(sim, slot.tilt, FighterField.FACING, 1);
  poke(sim, slot.jab, FighterField.POS_X, RIGHT_X);
  poke(sim, slot.jab, FighterField.FACING, -1);
}

/** Run the attack sequence with the given attackers (tilt at t=0, jab at
 *  t=JAB_DELAY + jabExtraDelay) against a shielding defender whose shield
 *  health is set to `health`. Returns the tick of the first hit on the
 *  defender and the defender's snapshot on that tick (and one tick later). */
function exchange(
  tiltSlot: 1 | 2,
  health: fx.Fixed,
  use: { tilt: boolean; jab: boolean },
  jabExtraDelay = 0,
): { hitTick: number; first: FighterSnapshot; next: FighterSnapshot; sim: Sim } {
  const { sim, slot } = setup(tiltSlot);
  poke(sim, 0, FighterField.SHIELD_HEALTH, health);
  let prev = sim.getFighter(0);
  for (let t = 0; t < 40; t++) {
    pin(sim, slot);
    const tilt = use.tilt && t === 0 ? FTILT_RIGHT : NEUTRAL;
    const jab = use.jab && t === JAB_DELAY + jabExtraDelay ? JAB : NEUTRAL;
    sim.advance(inputs(slot, SHIELD, tilt, jab));
    const f = sim.getFighter(0);
    if (f.shieldHealth !== prev.shieldHealth || f.percent !== prev.percent) {
      const hitTick = sim.getTick();
      pin(sim, slot);
      sim.advance(inputs(slot, SHIELD, NEUTRAL, NEUTRAL));
      return { hitTick, first: f, next: sim.getFighter(0), sim };
    }
    prev = f;
  }
  assert.fail('no hit landed on the defender');
}

/** The defender fields that must not depend on resolution order. */
function outcome(f: FighterSnapshot) {
  return {
    state: f.state,
    percent: f.percent,
    shieldHealth: f.shieldHealth,
    shieldStun: f.shieldStun,
    velX: f.velX,
    velY: f.velY,
  };
}

describe('Same-tick hits on a shielding defender do not depend on slot order (#264)', () => {
  it('test setup: the forward tilt and the jab land on the defender on the same tick', () => {
    const tiltAlone = exchange(1, fx.fromInt(100), { tilt: true, jab: false });
    const jabAlone = exchange(1, fx.fromInt(100), { tilt: false, jab: true });
    assert.equal(tiltAlone.hitTick, jabAlone.hitTick);
    assert.equal(tiltAlone.first.shieldStun, 6, 'forward tilt alone: 6 ticks of shieldstun');
    assert.equal(jabAlone.first.shieldStun, 3, 'jab alone: 3 ticks of shieldstun');
  });

  it('a break plus a second hit on the same tick: broken and not launched, in both slot orders', () => {
    // Shield health 5: the tilt (loss 7.2) breaks it, the jab (loss 3.6) alone would not.
    const results = ([1, 2] as const).map((tiltSlot) => {
      const r = exchange(tiltSlot, fx.fromInt(5), { tilt: true, jab: true });
      return { tiltSlot, o: outcome(r.first) };
    });
    for (const r of results) {
      const order = `tilt in slot ${r.tiltSlot}`;
      assert.equal(r.o.shieldStun, SHIELD_BREAK_HITSTUN_TICKS, `${order}: broken, full break stun`);
      assert.equal(r.o.shieldHealth, 0, `${order}: shield empty`);
      assert.notEqual(r.o.state, FighterStateId.SHIELD, `${order}: no longer shielding`);
      assert.notEqual(r.o.state, FighterStateId.HITSTUN, `${order}: not launched by the second hit`);
      assert.equal(r.o.percent, 0, `${order}: both hits landed on the shield, no percent`);
      assert.equal(r.o.velX, 0, `${order}: no knockback`);
      assert.equal(r.o.velY, 0, `${order}: no knockback`);
    }
    assert.deepEqual(results[0]!.o, results[1]!.o, 'identical defender outcome whichever attacker resolves first');
  });

  it('two same-tick chips that do not break: same health and the longer shieldstun, in both slot orders', () => {
    const results = ([1, 2] as const).map((tiltSlot) => {
      const r = exchange(tiltSlot, fx.fromInt(100), { tilt: true, jab: true });
      return { tiltSlot, o: outcome(r.first) };
    });
    for (const r of results) {
      const order = `tilt in slot ${r.tiltSlot}`;
      assert.equal(r.o.state, FighterStateId.SHIELD, `${order}: still shielding`);
      assert.equal(r.o.shieldStun, 6, `${order}: the longer of the two shieldstuns (tilt 6, jab 3)`);
      assert.ok(r.o.shieldHealth > 0 && r.o.shieldHealth < fx.fromInt(100), `${order}: both chips taken`);
    }
    assert.deepEqual(results[0]!.o, results[1]!.o, 'identical defender outcome whichever attacker resolves first');
  });

  it('control (#217): a hit on the tick after a break still ends the break and launches, in both slot orders', () => {
    const results = ([1, 2] as const).map((tiltSlot) => {
      // The tilt breaks the shield; the jab lands one tick later.
      const r = exchange(tiltSlot, fx.fromInt(5), { tilt: true, jab: true }, 1);
      assert.equal(r.first.shieldStun, SHIELD_BREAK_HITSTUN_TICKS, 'the tilt alone breaks the shield');
      assert.equal(r.first.percent, 0);
      return { tiltSlot, o: outcome(r.next) };
    });
    for (const r of results) {
      const order = `tilt in slot ${r.tiltSlot}`;
      assert.equal(r.o.state, FighterStateId.HITSTUN, `${order}: the next-tick jab launches the broken defender`);
      assert.ok(r.o.percent > 0, `${order}: and deals damage`);
      assert.equal(r.o.shieldStun, 0, `${order}: the hit ends the break`);
    }
    assert.deepEqual(results[0]!.o, results[1]!.o, 'identical defender outcome whichever attacker resolves first');
  });
});
