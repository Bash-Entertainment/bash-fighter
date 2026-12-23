// The Rooftops-specific layout checks complement the generic validation
// and spawn-clearance suites, which run against every registered arena.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { THE_ROOFTOPS_ARENA } from '../src/arenas/the-rooftops/data.ts';

describe('The Rooftops', () => {
  it('is registered with a stable id', async () => {
    const { ALL_ARENAS } = await import('../src/arenas.ts');
    const entry = ALL_ARENAS.find((arena) => arena.arena === THE_ROOFTOPS_ARENA);
    assert.ok(entry, 'The Rooftops is not registered in ALL_ARENAS');
    assert.equal(entry!.id, 'the-rooftops');
  });

  it('has separated roofs at multiple heights and pass-through platforms', () => {
    const solidRoofs = THE_ROOFTOPS_ARENA.platforms.filter((platform) => platform.kind !== 'pass-through');
    const heights = new Set(THE_ROOFTOPS_ARENA.platforms.map((platform) => platform.y));

    assert.ok(heights.size > 1, 'rooftops should sit at different heights');
    assert.ok(
      THE_ROOFTOPS_ARENA.platforms.some((platform) => platform.kind === 'pass-through'),
      'at least one raised roof should be pass-through',
    );
    assert.ok(solidRoofs.length >= 3, 'the low roofs should remain separated solid platforms');
    assert.ok(
      solidRoofs.some((left, i) => solidRoofs.slice(i + 1).some((right) => left.maxX < right.minX)),
      'the low roofs should have horizontal gaps between them',
    );
  });
});
