// Shields block item and hazard hits (#389): a raised shield absorbs a bat,
// bomb or falling debris the same way it absorbs a normal attack — shield
// health and shieldstun, no percent, no knockback, no KO credit. An unshielded
// hit still lands exactly as before, and a hit that empties the shield breaks
// it.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  Sim,
  FighterField,
  SHIELD_BREAK_HITSTUN_TICKS,
  SHIELD_MAX_HEALTH,
  type FighterSnapshot,
} from '../src/sim.ts';
import { makeInputFrame, BUTTON_ATTACK, BUTTON_SHIELD } from '../src/types.ts';
import { ItemTypeId } from '../src/items/types.ts';
import * as fx from '../src/math/fixed.ts';
import type { ArenaData } from '../src/arena/types.ts';
import { FighterStateId } from '../src/entities/fighter.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';
import { BASH_FIGHTER_ITEM_SET } from '../../content/src/items/data.ts';
import { BASH_FIGHTER_HAZARD } from '../../content/src/hazards/data.ts';

const NEUTRAL = makeInputFrame(0, 0, 0);
const ATTACK = makeInputFrame(BUTTON_ATTACK, 0, 0);
const SHIELD = makeInputFrame(BUTTON_SHIELD, 0, 0);

const NO_HAZARD = { ...BASH_FIGHTER_HAZARD, spawnIntervalMaxTicks: 1_000_000, spawnIntervalMinTicks: 1_000_000 };

function arena(spawnPoints: { x: number; y: number }[], blast = 200): ArenaData {
  return {
    name: 'Shield Item Test Floor',
    platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
    blastMinX: fx.fromInt(-blast),
    blastMaxX: fx.fromInt(blast),
    blastMinY: fx.fromInt(-120),
    blastMaxY: fx.fromInt(220),
    spawnPoints: spawnPoints.map((p) => ({ x: fx.fromInt(p.x), y: fx.fromInt(p.y) })),
  };
}

function poke(sim: Sim, index: number, field: number, value: number): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ((sim as any).data as Int32Array)[index * FighterField.FIELD_COUNT + field] = value;
}

/** Fighter 0 at -6 facing right, fighter 1 at 6 facing left, bat in hand. */
function batSim(): Sim {
  const sim = new Sim(
    389,
    2,
    [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER],
    arena([{ x: -6, y: 0 }, { x: 6, y: 0 }]),
    { winCondition: 'timedKO', weaponSlots: [0], weaponUntilTick: 600, itemSpawnIntervalTicks: 1_000_000 },
    BASH_FIGHTER_ITEM_SET,
    NO_HAZARD,
  );
  sim.advance([NEUTRAL, NEUTRAL]);
  return sim;
}

/** Fighter 0 far away, fighter 1 at x=0, an armed bomb at fighter 1's feet. */
function bombSim(): Sim {
  const sim = new Sim(
    389,
    2,
    [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER],
    arena([{ x: -50, y: 0 }, { x: 0, y: 0 }]),
    { winCondition: 'timedKO', itemSpawnIntervalTicks: 1_000_000 },
    BASH_FIGHTER_ITEM_SET,
    NO_HAZARD,
  );
  const bomb = BASH_FIGHTER_ITEM_SET.find((i) => i.id === ItemTypeId.BOMB)!;
  // Slot 0 of the private item buffer, in sim.ts's ItemField order.
  const fields = [1, ItemTypeId.BOMB, 0, 0, 0, 0, 3, -1, 0, bomb.despawnTicks, 10];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ((sim as any).itemsData as Int32Array).set(fields, 0);
  return sim;
}

/** Fighter 0 at -50, fighter 1 at x=0, falling debris spawning at x=0. */
function debrisSim(): Sim {
  const hazard = { ...BASH_FIGHTER_HAZARD, spawnIntervalMaxTicks: 1, spawnIntervalMinTicks: 1 };
  return new Sim(
    389,
    2,
    [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER],
    arena([{ x: -50, y: 0 }, { x: 0, y: 0 }]),
    { winCondition: 'timedKO', itemSpawnIntervalTicks: 1_000_000 },
    BASH_FIGHTER_ITEM_SET,
    hazard,
  );
}

function holdShield(sim: Sim, ticks = 5): void {
  for (let t = 0; t < ticks; t++) sim.advance([NEUTRAL, SHIELD]);
}

function assertBlocked(before: FighterSnapshot, after: FighterSnapshot, label: string): void {
  assert.equal(after.percent, before.percent, `${label}: no percent damage`);
  assert.equal(after.velX, 0, `${label}: no knockback`);
  assert.equal(after.velY, 0, `${label}: no knockback`);
  assert.equal(after.hitstun, 0, `${label}: no hitstun`);
  assert.notEqual(after.state, FighterStateId.HITSTUN, `${label}: not launched`);
  assert.ok(after.shieldHealth < before.shieldHealth, `${label}: shield health drained`);
  assert.ok(after.shieldStun > 0, `${label}: shieldstun applied`);
  assert.equal(after.lastAttacker, -1, `${label}: no KO credit`);
}

describe('Shields block item and hazard hits (#389)', () => {
  it('a shielded bat hit is blocked: shield health and shieldstun, no damage or knockback', () => {
    const sim = batSim();
    holdShield(sim);
    const before = sim.getFighter(1);
    assert.equal(before.state, FighterStateId.SHIELD, 'test setup: defender is shielding');
    sim.advance([ATTACK, SHIELD]);
    const after = sim.getFighter(1);
    assertBlocked(before, after, 'bat');
    assert.equal(after.state, FighterStateId.SHIELD, 'still shielding');
  });

  it('a shielded bomb is blocked: shield health and shieldstun, no damage or knockback', () => {
    const sim = bombSim();
    holdShield(sim, 3);
    const before = sim.getFighter(1);
    assert.equal(before.state, FighterStateId.SHIELD, 'test setup: defender is shielding');
    for (let t = 0; t < 20 && sim.getItem(0).active; t++) sim.advance([NEUTRAL, SHIELD]);
    assert.equal(sim.getItem(0).active, false, 'test setup: the bomb detonated');
    const after = sim.getFighter(1);
    assertBlocked(before, after, 'bomb');
  });

  it('shielded debris is blocked: shield health and shieldstun, no damage or knockback', () => {
    const sim = debrisSim();
    holdShield(sim);
    const before = sim.getFighter(1);
    assert.equal(before.state, FighterStateId.SHIELD, 'test setup: defender is shielding');
    let blocked = false;
    for (let t = 0; t < 200 && !blocked; t++) {
      sim.advance([NEUTRAL, SHIELD]);
      blocked = sim.getFighter(1).shieldHealth < before.shieldHealth;
    }
    assert.ok(blocked, 'test setup: the debris hit the shield');
    const after = sim.getFighter(1);
    assertBlocked(before, after, 'debris');
  });

  it('an item hit that empties the shield breaks it', () => {
    const sim = batSim();
    holdShield(sim);
    poke(sim, 1, FighterField.SHIELD_HEALTH, fx.fromInt(5));
    const before = sim.getFighter(1);
    sim.advance([ATTACK, SHIELD]);
    const after = sim.getFighter(1);
    assert.equal(after.shieldHealth, 0, 'shield emptied');
    assert.ok(
      after.shieldStun >= SHIELD_BREAK_HITSTUN_TICKS - 1,
      `break stun applied (got ${after.shieldStun})`,
    );
    assert.notEqual(after.state, FighterStateId.SHIELD, 'broken shield drops out of SHIELD');
    assert.equal(after.percent, before.percent, 'the breaking hit is still blocked');
    assert.equal(after.velX, 0, 'no knockback');
    assert.equal(after.velY, 0, 'no knockback');
  });

  it('unshielded bat, bomb and debris hits still land exactly as before', () => {
    const bat = batSim();
    bat.advance([ATTACK, NEUTRAL]);
    const batHit = bat.getFighter(1);
    assert.equal(batHit.percent, fx.fromInt(14), 'bat deals its full damage');
    assert.equal(batHit.state, FighterStateId.HITSTUN, 'bat launches');
    assert.equal(batHit.lastAttacker, 0, 'bat credits its holder');

    const bomb = bombSim();
    for (let t = 0; t < 10 && bomb.getItem(0).active; t++) bomb.advance([NEUTRAL, NEUTRAL]);
    const bombHit = bomb.getFighter(1);
    assert.equal(bombHit.percent, fx.fromInt(18), 'bomb deals its full damage');
    assert.equal(bombHit.state, FighterStateId.HITSTUN, 'bomb launches');
    assert.equal(bombHit.lastAttacker, 0, 'bomb credits its owner');

    const debris = debrisSim();
    let debrisHit: FighterSnapshot | null = null;
    for (let t = 0; t < 200 && debrisHit === null; t++) {
      debris.advance([NEUTRAL, NEUTRAL]);
      if (debris.getFighter(1).percent > 0) debrisHit = debris.getFighter(1);
    }
    assert.ok(debrisHit !== null, 'debris hit the unshielded fighter');
    assert.equal(debrisHit.percent, BASH_FIGHTER_HAZARD.damage, 'debris deals its full damage');
    assert.equal(debrisHit.state, FighterStateId.HITSTUN, 'debris launches');
    assert.equal(debrisHit.lastAttacker, -1, 'ownerless debris records no attacker');
  });

  it('a blocked hit leaves shield health below max and does not refill it', () => {
    const sim = batSim();
    holdShield(sim);
    sim.advance([ATTACK, SHIELD]);
    const after = sim.getFighter(1);
    assert.ok(after.shieldHealth > 0 && after.shieldHealth < SHIELD_MAX_HEALTH);
  });

  it('a sim restored from saved state blocks the bat exactly like the original', () => {
    const original = batSim();
    holdShield(original);
    const buf = original.createStateBuffer();
    original.saveState(buf);
    const restored = batSim();
    restored.loadState(buf);
    original.advance([ATTACK, SHIELD]);
    restored.advance([ATTACK, SHIELD]);
    assert.deepEqual(restored.getFighter(1), original.getFighter(1));
    assert.equal(restored.getFighter(1).percent, 0);
  });

  it('a shield dropped on the tick of the swing no longer blocks', () => {
    const sim = batSim();
    holdShield(sim);
    sim.advance([ATTACK, NEUTRAL]);
    assert.equal(sim.getFighter(1).percent, fx.fromInt(14));
  });
});
