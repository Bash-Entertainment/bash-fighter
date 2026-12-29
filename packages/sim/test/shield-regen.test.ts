// Shield regen (#391): shield health slowly climbs back to SHIELD_MAX_HEALTH
// while the shield is down and the fighter is not in shieldstun, and never
// while the shield is up or the fighter is out of the match.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, FighterField, SHIELD_MAX_HEALTH, SHIELD_REFILL_TICKS, SHIELD_REGEN_PER_TICK } from '../src/sim.ts';
import { makeInputFrame, BUTTON_SHIELD } from '../src/types.ts';
import * as fx from '../src/math/fixed.ts';
import type { ArenaData } from '../src/arena/types.ts';
import { FighterStateId } from '../src/entities/fighter.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';

const NEUTRAL = makeInputFrame(0, 0, 0);
const SHIELD = makeInputFrame(BUTTON_SHIELD, 0, 0);

function floorSim(): Sim {
  const arena: ArenaData = {
    name: 'Shield Regen Test Floor',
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
  sim.advance([NEUTRAL, NEUTRAL]);
  return sim;
}

function poke(sim: Sim, index: number, field: number, value: number): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ((sim as any).data as Int32Array)[index * FighterField.FIELD_COUNT + field] = value;
}

describe('Shield health regen (#391)', () => {
  it('refills from empty to full in SHIELD_REFILL_TICKS while idle', () => {
    const sim = floorSim();
    poke(sim, 0, FighterField.SHIELD_HEALTH, 0);
    sim.advance([NEUTRAL, NEUTRAL]);
    assert.equal(sim.getFighter(0).shieldHealth, SHIELD_REGEN_PER_TICK, 'one tick of regen');
    for (let t = 1; t < SHIELD_REFILL_TICKS - 1; t++) sim.advance([NEUTRAL, NEUTRAL]);
    assert.ok(sim.getFighter(0).shieldHealth < SHIELD_MAX_HEALTH, 'still short just before the full refill');
    sim.advance([NEUTRAL, NEUTRAL]);
    assert.equal(sim.getFighter(0).shieldHealth, SHIELD_MAX_HEALTH, 'full at SHIELD_REFILL_TICKS');
  });

  it('stops at the maximum', () => {
    const sim = floorSim();
    for (let t = 0; t < SHIELD_REFILL_TICKS + 60; t++) sim.advance([NEUTRAL, NEUTRAL]);
    assert.equal(sim.getFighter(0).shieldHealth, SHIELD_MAX_HEALTH);
  });

  it('does not refill while the shield is up', () => {
    const sim = floorSim();
    sim.advance([SHIELD, NEUTRAL]);
    assert.equal(sim.getFighter(0).state, FighterStateId.SHIELD, 'test setup: fighter is shielding');
    poke(sim, 0, FighterField.SHIELD_HEALTH, fx.fromInt(10));
    for (let t = 0; t < 60; t++) sim.advance([SHIELD, NEUTRAL]);
    assert.equal(sim.getFighter(0).shieldHealth, fx.fromInt(10), 'no refill while shielding');
  });

  it('does not refill while out of the match (dead or respawning)', () => {
    const sim = floorSim();
    poke(sim, 0, FighterField.SHIELD_HEALTH, fx.fromInt(10));
    poke(sim, 0, FighterField.STATE, FighterStateId.DEAD);
    for (let t = 0; t < 60; t++) sim.advance([NEUTRAL, NEUTRAL]);
    assert.equal(sim.getFighter(0).shieldHealth, fx.fromInt(10), 'no refill while dead');

    const respawning = floorSim();
    poke(respawning, 0, FighterField.SHIELD_HEALTH, fx.fromInt(10));
    poke(respawning, 0, FighterField.STATE, FighterStateId.RESPAWN);
    poke(respawning, 0, FighterField.RESPAWN_TIMER, 1000);
    for (let t = 0; t < 60; t++) respawning.advance([NEUTRAL, NEUTRAL]);
    assert.equal(respawning.getFighter(0).shieldHealth, fx.fromInt(10), 'no refill while respawning');
  });
});
