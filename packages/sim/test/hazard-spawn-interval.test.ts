// The hazard spawn interval shrinks from spawnIntervalMaxTicks to
// spawnIntervalMinTicks as computeShrinkProgress goes from 0 to fx.ONE.
// That progress is Q16.16, not a 0..1 float (#216): treating it as one made
// the interval clamp to the minimum from the first re-arm on, so debris
// rained at full rate for the whole match.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as fx from '../src/math/fixed.ts';
import { Sim, MAX_HAZARDS } from '../src/sim.ts';
import { makeInputFrame } from '../src/types.ts';
import { hazardSpawnInterval } from '../src/hazards/spawn-interval.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';
import { BASH_FIGHTER_ITEM_SET } from '../../content/src/items/data.ts';
import { BASH_FIGHTER_HAZARD } from '../../content/src/hazards/data.ts';

const MAX = BASH_FIGHTER_HAZARD.spawnIntervalMaxTicks;
const MIN = BASH_FIGHTER_HAZARD.spawnIntervalMinTicks;

describe('hazardSpawnInterval (Q16.16 shrink progress, #216)', () => {
  it('progress 0 gives the maximum interval', () => {
    assert.equal(hazardSpawnInterval(BASH_FIGHTER_HAZARD, 0), MAX);
  });

  it('progress fx.ONE (fully closed) gives the minimum interval', () => {
    assert.equal(hazardSpawnInterval(BASH_FIGHTER_HAZARD, fx.ONE), MIN);
  });

  it('progress fx.ONE / 2 gives the midpoint', () => {
    const mid = (MAX + MIN) / 2;
    const got = hazardSpawnInterval(BASH_FIGHTER_HAZARD, fx.ONE / 2);
    assert.ok(Math.abs(got - mid) <= 1, `expected ~${mid}, got ${got}`);
  });

  it('never goes below the minimum, and never rises as progress grows', () => {
    let prev = Infinity;
    for (let p = 0; p <= fx.ONE; p += 1024) {
      const got = hazardSpawnInterval(BASH_FIGHTER_HAZARD, p);
      assert.ok(got >= MIN && got <= MAX, `progress ${p}: ${got} outside [${MIN}, ${MAX}]`);
      assert.ok(got <= prev, `progress ${p}: ${got} rose above ${prev}`);
      prev = got;
    }
  });
});

describe('hazard spawning in a fresh shrinking match (#216)', () => {
  it('the gap after the first spawn is near the maximum, not the minimum', () => {
    // Battle royale turns arenaShrink on; two idle fighters keep the match
    // going while the first couple of spawns happen.
    const sim = new Sim(216, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], undefined, { winCondition: 'battleRoyale' }, BASH_FIGHTER_ITEM_SET, BASH_FIGHTER_HAZARD);
    const idle = [makeInputFrame(0, 0, 0), makeInputFrame(0, 0, 0)];
    const wasActive = new Array<boolean>(MAX_HAZARDS).fill(false);
    const spawnTicks: number[] = [];
    for (let t = 0; t < 3 * MAX && spawnTicks.length < 2; t++) {
      sim.advance(idle);
      for (let slot = 0; slot < MAX_HAZARDS; slot++) {
        const active = sim.getHazard(slot).active;
        if (active && !wasActive[slot]) spawnTicks.push(sim.getTick());
        wasActive[slot] = active;
      }
    }
    assert.equal(spawnTicks.length, 2, 'expected two hazard spawns');
    const [first, second] = spawnTicks as [number, number];
    const gap = second - first;
    assert.ok(gap > MIN, `second spawn came ${gap} ticks after the first: the minimum interval (${MIN}) from the start`);
    // Shrink progress is only a few percent this early, so the gap is
    // within a few percent of the maximum.
    assert.ok(gap >= MAX - (MAX - MIN) / 10, `gap ${gap} should be close to the maximum ${MAX}`);
  });
});
