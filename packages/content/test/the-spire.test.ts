// The Spire-specific geometry checks: the tower's ground floor is the one
// solid platform, wide enough to hold all 20 spawns; every raised tier is
// pass-through (escapable straight down, no camp-forever perch), narrower
// than the ground and left/right mirrored -- properties specific to this
// stage's design, on top of the generic checks in arenas.test.ts and
// spawn-clearance.test.ts that already run against every registered
// arena including this one.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { THE_SPIRE_ARENA } from '../src/arenas/the-spire/data.ts';
import * as fx from '../../sim/src/math/fixed.ts';

describe('The Spire', () => {
  it('is registered with a stable id', async () => {
    const { ALL_ARENAS } = await import('../src/arenas.ts');
    const entry = ALL_ARENAS.find((a) => a.arena === THE_SPIRE_ARENA);
    assert.ok(entry, 'The Spire is not registered in ALL_ARENAS');
    assert.equal(entry!.id, 'the-spire');
  });

  it('has one solid ground floor at y=0 and every raised platform above it is pass-through', () => {
    const [ground, ...tiers] = THE_SPIRE_ARENA.platforms;
    assert.equal(fx.toFloat(ground!.y), 0, 'the ground floor should sit at y=0');
    assert.equal(ground!.kind, undefined, 'the ground floor should be solid (no kind), not pass-through');
    for (const tier of tiers) {
      assert.ok(fx.toFloat(tier!.y) > 0, 'every raised tier must sit above the ground floor');
      assert.equal(tier!.kind, 'pass-through', 'every raised tier must be pass-through so it cannot be camped');
    }
  });

  it('holds all 20 spawn points on the ground floor', () => {
    const ground = THE_SPIRE_ARENA.platforms[0]!;
    assert.equal(THE_SPIRE_ARENA.spawnPoints.length, 20, 'the stage should define 20 spawn points');
    for (const spawn of THE_SPIRE_ARENA.spawnPoints) {
      const x = fx.toFloat(spawn.x);
      assert.ok(
        x >= fx.toFloat(ground.minX) && x <= fx.toFloat(ground.maxX),
        `spawn at x=${x} lies outside the ground floor [${fx.toFloat(ground.minX)}, ${fx.toFloat(ground.maxX)}]`,
      );
    }
  });

  it('every raised tier is narrower than the ground floor', () => {
    const ground = THE_SPIRE_ARENA.platforms[0]!;
    const groundWidth = fx.toFloat(ground.maxX) - fx.toFloat(ground.minX);
    for (const p of THE_SPIRE_ARENA.platforms.filter((platform) => fx.toFloat(platform.y) !== 0)) {
      const width = fx.toFloat(p.maxX) - fx.toFloat(p.minX);
      assert.ok(
        width < groundWidth,
        `platform [${fx.toFloat(p.minX)},${fx.toFloat(p.maxX)}]@y=${fx.toFloat(p.y)} is wider than the ground floor`,
      );
    }
  });

  it('the raised tiers are left/right symmetric around x=0', () => {
    const raised = THE_SPIRE_ARENA.platforms.filter((p) => fx.toFloat(p.y) !== 0);
    for (const p of raised) {
      const minX = fx.toFloat(p.minX);
      const maxX = fx.toFloat(p.maxX);
      const mirrored = raised.find((q) => {
        const qMinX = fx.toFloat(q.minX);
        const qMaxX = fx.toFloat(q.maxX);
        return fx.toFloat(q.y) === fx.toFloat(p.y) && Math.abs(qMinX - -maxX) < 1e-6 && Math.abs(qMaxX - -minX) < 1e-6;
      });
      assert.ok(mirrored, `platform [${minX},${maxX}]@y=${fx.toFloat(p.y)} has no left/right mirror (apex platforms spanning x=0 are exempt via self-match)`);
    }
  });
});
