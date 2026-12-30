// Same-tick heal + bat hit (#424). Pending item uses used to run in a single
// ascending slot-order loop, so if the healer had the higher slot they took
// the bat hit first (e.g. 10% -> 24% -> healed to 0%), whereas if the healer
// had the lower slot they healed first (10% -> 0% -> bat hit to 14%).
// Healing items now resolve in a first pass before all other items, so both
// slot orders produce the exact same result.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, MAX_ITEMS, FighterField } from '../src/sim.ts';
import { makeInputFrame, BUTTON_ATTACK } from '../src/types.ts';
import * as fx from '../src/math/fixed.ts';
import type { ArenaData } from '../src/arena/types.ts';
import { FighterStateId } from '../src/entities/fighter.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';
import { BASH_FIGHTER_ITEM_SET } from '../../content/src/items/data.ts';

const NEUTRAL = makeInputFrame(0, 0, 0);
const ATTACK = makeInputFrame(BUTTON_ATTACK, 0, 0);
const BAT_ITEM = BASH_FIGHTER_ITEM_SET.find((i) => i.kind === 'melee')!;
const HEAL_ITEM = BASH_FIGHTER_ITEM_SET.find((i) => i.kind === 'heal')!;
const BAT_AND_HEAL = [BAT_ITEM, HEAL_ITEM];

/** Sets up two facing fighters within bat reach: `healerSlot` at 10% holding
 *  a Medkit and the other slot holding a Slam Bat. */
function setupHealAndBatDuel(healerSlot: 0 | 1): { sim: Sim; batDamage: number } {
  const batterSlot = healerSlot === 0 ? 1 : 0;
  const healerPos = { x: fx.fromInt(-6), y: fx.fromInt(0) };
  const batterPos = { x: fx.fromInt(6), y: fx.fromInt(0) };
  const spawnPoints = healerSlot === 0 ? [healerPos, batterPos] : [batterPos, healerPos];
  const arena: ArenaData = {
    name: 'Heal Bat Arena',
    platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
    blastMinX: fx.fromInt(-200),
    blastMaxX: fx.fromInt(200),
    blastMinY: fx.fromInt(-120),
    blastMaxY: fx.fromInt(220),
    spawnPoints,
  };

  // Find a deterministic seed that spawns a HEAL item on the healer.
  for (let seed = 1; seed < 200; seed++) {
    const sim = new Sim(seed, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {
      winCondition: 'timedKO',
      weaponSlots: [batterSlot],
      weaponUntilTick: 1,
      itemSpawnIntervalTicks: 1,
    }, BAT_AND_HEAL);

    // Face each other first.
    const faceHealer = makeInputFrame(0, fx.fromFloat(0.6), 0);
    const faceBatter = makeInputFrame(0, fx.fromFloat(-0.6), 0);
    sim.advance(healerSlot === 0 ? [faceHealer, faceBatter] : [faceBatter, faceHealer]);
    for (let t = 0; t < 15; t++) sim.advance([NEUTRAL, NEUTRAL]);

    let healerHoldsHeal = false;
    let batterHoldsBat = false;
    for (let s = 0; s < MAX_ITEMS; s++) {
      const it = sim.getItem(s);
      if (!it.active || it.state !== 1) continue;
      if (it.holder === healerSlot && it.typeId === HEAL_ITEM.id) healerHoldsHeal = true;
      if (it.holder === batterSlot && it.typeId === BAT_ITEM.id) batterHoldsBat = true;
    }
    if (!healerHoldsHeal || !batterHoldsBat) continue;

    // Damage the healer to 10% so heal-then-bat (14%) differs from bat-then-heal (0%).
    const buf = sim.createStateBuffer();
    sim.saveState(buf);
    buf[healerSlot * FighterField.FIELD_COUNT + FighterField.PERCENT] = fx.fromInt(10);
    sim.loadState(buf);
    return { sim, batDamage: fx.toFloat(BAT_ITEM.damage) };
  }
  throw new Error('setup failed to spawn HEAL onto healer within seed search');
}

describe('Same-tick heal and bat use resolves identically in both slot orders (#424)', () => {
  const finalPercents: number[] = [];

  for (const healerSlot of [0, 1] as const) {
    const batterSlot = healerSlot === 0 ? 1 : 0;

    it(`healer in slot ${healerSlot} vs bat in slot ${batterSlot} applies heal before bat`, () => {
      const { sim, batDamage } = setupHealAndBatDuel(healerSlot);
      sim.advance([ATTACK, ATTACK]);
      const healer = sim.getFighter(healerSlot);
      const pct = fx.toFloat(healer.percent);
      finalPercents.push(pct);
      assert.equal(healer.state, FighterStateId.HITSTUN, 'bat hit should still connect');
      assert.ok(
        Math.abs(pct - batDamage) < 0.01,
        `expected heal to clear 10% before bat hit (${batDamage}%), got ${pct}%`,
      );
    });
  }

  it('both slot orders end at the exact same percent', () => {
    assert.equal(finalPercents.length, 2);
    assert.equal(finalPercents[0], finalPercents[1]);
  });
});
