// Content schema validator tests (Engine Architecture part 2 section 7).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateCharacter,
  assertValidCharacter,
  validateItemSet,
  assertValidItemSet,
  validateHazardConfig,
  assertValidHazardConfig,
  validateArena,
  assertValidArena,
} from '../src/validate.ts';
import { PLACEHOLDER_CHARACTER } from '../src/characters/placeholder/data.ts';
import { BASH_FIGHTER_ITEM_SET } from '../src/items/data.ts';
import { BASH_FIGHTER_HAZARD } from '../src/hazards/data.ts';
import { BATTLE_ROYALE_20_ARENA } from '../src/arenas/battle-royale-20/data.ts';
import { THE_UNDERCROFT_ARENA } from '../src/arenas/the-undercroft/data.ts';
import { ALL_ARENAS } from '../src/arenas.ts';
import { MoveId, type CharacterData, type MoveIdValue } from '../../sim/src/moves/types.ts';
import type { ArenaData, Platform, SpawnPoint, Wall } from '../../sim/src/arena/types.ts';
import { fromInt, fromFloat } from '../../sim/src/math/fixed.ts';

function clone(): CharacterData {
  return JSON.parse(JSON.stringify(PLACEHOLDER_CHARACTER));
}

describe('validateCharacter: the shipped placeholder character', () => {
  it('has no validation errors', () => {
    assert.deepEqual(validateCharacter(PLACEHOLDER_CHARACTER), []);
  });

  it('assertValidCharacter does not throw', () => {
    assert.doesNotThrow(() => assertValidCharacter(PLACEHOLDER_CHARACTER));
  });
});

describe('validateCharacter: error cases', () => {
  it('rejects a non-positive weight', () => {
    const bad = clone();
    bad.weight = 0;
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.path === 'weight'));
  });

  it('rejects an empty character name', () => {
    const bad = clone();
    bad.name = '   ';
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.path === 'name'));
  });

  it('rejects a character with no moves', () => {
    const bad = clone();
    bad.moves = [];
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.path === 'moves'));
  });

  it('rejects duplicate move ids', () => {
    const bad = clone();
    bad.moves[1]!.id = bad.moves[0]!.id;
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.message.includes('duplicate move id')));
  });

  it('rejects an unknown move id', () => {
    const bad = clone();
    bad.moves[1]!.id = 99 as MoveIdValue;
    const errors = validateCharacter(bad);
    assert.ok(
      errors.some((e) => e.path === 'moves[99]' && e.message.includes('unknown move id')),
      `expected unknown move id error, got ${JSON.stringify(errors)}`,
    );
  });

  it('rejects a character without a jab move', () => {
    const bad = clone();
    bad.moves = bad.moves.filter((m) => m.id !== MoveId.JAB);
    const errors = validateCharacter(bad);
    assert.ok(
      errors.some((e) => e.path === 'moves' && e.message.includes('jab')),
      `expected missing jab error, got ${JSON.stringify(errors)}`,
    );
  });

  it('rejects a move with zero frame windows', () => {
    const bad = clone();
    bad.moves[0]!.windows = [];
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.message.includes('at least one frame window')));
  });

  it('rejects a non-active window that has hitboxes (orphaned hitboxes)', () => {
    const bad = clone();
    (bad.moves[0]!.windows[0] as unknown as { hitboxes: unknown[] }).hitboxes = [
      {
        id: 99,
        offsetX: fromInt(0),
        offsetY: fromInt(0),
        width: fromInt(1),
        height: fromInt(1),
        angleIdx: 0,
        damage: fromInt(1),
        baseKnockback: fromInt(1),
        knockbackGrowth: fromInt(0),
        priority: 1,
      },
    ];
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.message.includes('orphaned hitboxes')));
  });

  it('rejects a window with a non-positive duration', () => {
    const bad = clone();
    bad.moves[0]!.windows[0]!.duration = 0;
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.message.includes('duration must be a positive integer')));
  });

  it('rejects duplicate hitbox ids within the same move', () => {
    const bad = clone();
    const activeWindow = bad.moves[0]!.windows.find((w: { kind: string }) => w.kind === 'active') as unknown as
      | { hitboxes: Record<string, unknown>[] }
      | undefined;
    activeWindow!.hitboxes.push({ ...activeWindow!.hitboxes[0] });
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.message.includes('duplicate hitbox id')));
  });

  it('rejects duplicate hitbox ids across different windows of the same move', () => {
    const bad = clone();
    const activeWindow = bad.moves[0]!.windows.find((w) => w.kind === 'active')!;
    bad.moves[0]!.windows = [
      ...bad.moves[0]!.windows,
      {
        kind: 'active',
        duration: 2,
        hitboxes: [{ ...activeWindow.hitboxes[0]! }],
      },
    ];
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.message.includes('duplicate hitbox id within this move')));
  });

  it('rejects out-of-range angleIdx on a character hitbox (< 0 or >= 1024)', () => {
    for (const badAngle of [-3, -1, 1024, 5000]) {
      const bad = clone();
      const activeWindow = bad.moves[0]!.windows.find((w) => w.kind === 'active')!;
      activeWindow.hitboxes[0]!.angleIdx = badAngle;
      const errors = validateCharacter(bad);
      assert.ok(
        errors.some((e) => e.path.endsWith('.angleIdx')),
        `expected .angleIdx error for ${badAngle}, got ${JSON.stringify(errors)}`,
      );
    }
  });

  it('accepts boundary angleIdx values 0 and 1023 on a character hitbox', () => {
    for (const angle of [0, 1023]) {
      const ok = clone();
      const activeWindow = ok.moves[0]!.windows.find((w) => w.kind === 'active')!;
      activeWindow.hitboxes[0]!.angleIdx = angle;
      assert.deepEqual(validateCharacter(ok), []);
    }
  });

  it('rejects negative damage on a hitbox', () => {
    const bad = clone();
    const activeWindow = bad.moves[0]!.windows.find((w: { kind: string }) => w.kind === 'active') as unknown as
      | { hitboxes: Record<string, unknown>[] }
      | undefined;
    activeWindow!.hitboxes[0]!.damage = -1;
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.message.includes('damage must be >= 0')));
  });

  it('rejects non-positive hurtbox dimensions', () => {
    const bad = clone();
    bad.hurtboxWidth = 0;
    const errors = validateCharacter(bad);
    assert.ok(errors.some((e) => e.path === 'hurtboxWidth/hurtboxHeight'));
  });

  it('assertValidCharacter throws with all error paths listed', () => {
    const bad = clone();
    bad.weight = -fromFloat(1);
    bad.moves = [];
    assert.throws(() => assertValidCharacter(bad), /invalid character data/);
  });

  it('rejects NaN, Infinity, and fractional 0.5 on hitbox fixed-point fields', () => {
    for (const badVal of [Number.NaN, Number.POSITIVE_INFINITY, 0.5]) {
      for (const field of ['width', 'height', 'damage', 'baseKnockback', 'knockbackGrowth'] as const) {
        const bad = clone();
        const activeWindow = bad.moves[0]!.windows.find((w: { kind: string }) => w.kind === 'active') as unknown as {
          hitboxes: Record<string, unknown>[];
        };
        activeWindow.hitboxes[0]![field] = badVal;
        const errors = validateCharacter(bad);
        assert.ok(
          errors.some((e) => e.path.endsWith(`.${field}`)),
          `expected path ending in .${field} for ${String(badVal)}, got ${JSON.stringify(errors)}`,
        );
      }
    }
  });
});

describe('validateCharacter: hitbox offsets and priority', () => {
  for (const field of ['offsetX', 'offsetY', 'priority'] as const) {
    const invalid = [undefined, 0.5, NaN, Infinity, -Infinity];
    if (field === 'priority') invalid.push(-1);
    for (const value of invalid) {
      it(`rejects hitbox ${field} = ${String(value)}`, () => {
        const character = clone();
        const hitbox = character.moves[0]!.windows.find((w) => w.kind === 'active')!.hitboxes[0]!;
        if (value === undefined) delete (hitbox as Partial<typeof hitbox>)[field];
        else hitbox[field] = value;
        assert.ok(validateCharacter(character).some((e) => e.path.endsWith(`.hitboxes[0].${field}`)));
      });
    }
  }

  it('accepts negative and zero offsets with zero priority', () => {
    const character = clone();
    const hitbox = character.moves[0]!.windows.find((w) => w.kind === 'active')!.hitboxes[0]!;
    hitbox.priority = 0;
    for (const offset of [fromInt(-1), fromInt(0)]) {
      hitbox.offsetX = offset;
      hitbox.offsetY = offset;
      assert.deepEqual(validateCharacter(character), []);
    }
  });
});

describe('validateItemSet: the shipped item set', () => {
  it('has no validation errors', () => {
    assert.deepEqual(validateItemSet(BASH_FIGHTER_ITEM_SET), []);
  });

  it('assertValidItemSet does not throw', () => {
    assert.doesNotThrow(() => assertValidItemSet(BASH_FIGHTER_ITEM_SET));
  });
});

describe('validateItemSet: error cases', () => {
  it('rejects a thrown item with no projectile speed', () => {
    const bad = JSON.parse(JSON.stringify(BASH_FIGHTER_ITEM_SET));
    bad[0].projectileSpeed = 0;
    const errors = validateItemSet(bad);
    assert.ok(errors.some((e) => e.path.includes('projectileSpeed')));
  });

  it('rejects a duplicate item id', () => {
    const bad = JSON.parse(JSON.stringify(BASH_FIGHTER_ITEM_SET));
    bad[1].id = bad[0].id;
    const errors = validateItemSet(bad);
    assert.ok(errors.some((e) => e.message.startsWith('duplicate item id')));
  });

  it('rejects NaN, Infinity, and fractional 0.5 on item fixed-point fields', () => {
    for (const badVal of [Number.NaN, Number.POSITIVE_INFINITY, 0.5]) {
      for (const field of ['boxWidth', 'boxHeight', 'hitWidth', 'hitHeight', 'hitOffsetX', 'damage', 'baseKnockback', 'knockbackGrowth'] as const) {
        const bad = JSON.parse(JSON.stringify(BASH_FIGHTER_ITEM_SET));
        bad[0][field] = badVal;
        const errors = validateItemSet(bad);
        assert.ok(
          errors.some((e) => e.path.endsWith(`.${field}`)),
          `expected path ending in .${field} for ${String(badVal)}, got ${JSON.stringify(errors)}`,
        );
      }
    }
  });

  it('rejects NaN, Infinity, and fractional 0.5 on explosive item fuseTicks', () => {
    for (const badVal of [Number.NaN, Number.POSITIVE_INFINITY, 0.5]) {
      const bad = JSON.parse(JSON.stringify(BASH_FIGHTER_ITEM_SET));
      const item = bad.find((it: { kind: string }) => it.kind === 'explosive');
      item.fuseTicks = badVal;
      const errors = validateItemSet(bad);
      assert.ok(
        errors.some((e) => e.path.endsWith('.fuseTicks') && e.message.includes('finite integer')),
        `expected .fuseTicks error for ${String(badVal)}, got ${JSON.stringify(errors)}`,
      );
    }
  });

  it('rejects out-of-range angleIdx on an item (< 0 or >= 1024)', () => {
    for (const badAngle of [-3, 5000]) {
      const bad = JSON.parse(JSON.stringify(BASH_FIGHTER_ITEM_SET));
      bad[0].angleIdx = badAngle;
      const errors = validateItemSet(bad);
      assert.ok(
        errors.some((e) => e.path.endsWith('.angleIdx')),
        `expected .angleIdx error for ${badAngle}, got ${JSON.stringify(errors)}`,
      );
    }
  });
});

describe('validateHazardConfig: the shipped hazard', () => {
  it('has no validation errors', () => {
    assert.deepEqual(validateHazardConfig(BASH_FIGHTER_HAZARD), []);
  });

  it('assertValidHazardConfig does not throw', () => {
    assert.doesNotThrow(() => assertValidHazardConfig(BASH_FIGHTER_HAZARD));
  });

  it('rejects a spawn interval min greater than max', () => {
    const bad = { ...BASH_FIGHTER_HAZARD, spawnIntervalMinTicks: 999999 };
    const errors = validateHazardConfig(bad);
    assert.ok(errors.some((e) => e.path.includes('spawnInterval')));
  });

  it('rejects NaN, Infinity, and fractional 0.5 on hazard fixed-point fields', () => {
    for (const badVal of [Number.NaN, Number.POSITIVE_INFINITY, 0.5]) {
      for (const field of ['boxWidth', 'boxHeight', 'damage', 'baseKnockback', 'knockbackGrowth'] as const) {
        const bad = { ...JSON.parse(JSON.stringify(BASH_FIGHTER_HAZARD)), [field]: badVal };
        const errors = validateHazardConfig(bad);
        assert.ok(
          errors.some((e) => e.path === field),
          `expected path === ${field} for ${String(badVal)}, got ${JSON.stringify(errors)}`,
        );
      }
    }
  });

  it('rejects out-of-range angleIdx on a hazard (< 0 or >= 1024)', () => {
    for (const badAngle of [-3, 5000]) {
      const bad = { ...BASH_FIGHTER_HAZARD, angleIdx: badAngle };
      const errors = validateHazardConfig(bad);
      assert.ok(errors.some((e) => e.path === 'angleIdx'));
    }
  });
});

// A writable copy of a shipped arena, so a test can break exactly one thing.
type MutableArena = Omit<ArenaData, 'platforms' | 'spawnPoints' | 'walls'> & {
  platforms: Platform[];
  spawnPoints: SpawnPoint[];
  walls?: Wall[];
};

function cloneArena(): MutableArena {
  return JSON.parse(JSON.stringify(BATTLE_ROYALE_20_ARENA));
}

describe('validateArena: error cases', () => {
  it('the shipped arena it clones is valid to begin with', () => {
    assert.deepEqual(validateArena(cloneArena()), []);
  });

  it('rejects an empty arena name', () => {
    const bad = cloneArena();
    bad.name = '   ';
    assert.deepEqual(validateArena(bad), [{ path: 'name', message: 'arena name must be non-empty' }]);
  });

  it('rejects an arena with no platforms', () => {
    const bad = cloneArena();
    bad.platforms = [];
    assert.deepEqual(validateArena(bad), [
      { path: 'platforms', message: 'arena must define at least one platform' },
    ]);
  });

  it('rejects a platform whose minX is not below its maxX', () => {
    const bad = cloneArena();
    const p = bad.platforms[1]!;
    bad.platforms[1] = { ...p, minX: p.maxX, maxX: p.minX };
    assert.deepEqual(validateArena(bad), [{ path: 'platforms[1]', message: 'platform minX must be < maxX' }]);
  });

  it('rejects an inverted horizontal blast zone', () => {
    const bad = cloneArena();
    [bad.blastMinX, bad.blastMaxX] = [bad.blastMaxX, bad.blastMinX];
    assert.deepEqual(validateArena(bad)[0], {
      path: 'blastMinX/blastMaxX',
      message: 'blastMinX must be < blastMaxX',
    });
  });

  it('rejects an inverted vertical blast zone', () => {
    const bad = cloneArena();
    [bad.blastMinY, bad.blastMaxY] = [bad.blastMaxY, bad.blastMinY];
    assert.deepEqual(validateArena(bad)[0], {
      path: 'blastMinY/blastMaxY',
      message: 'blastMinY must be < blastMaxY',
    });
  });

  it('rejects a platform that lies outside the blast zone', () => {
    const bad = cloneArena();
    bad.platforms[1] = { ...bad.platforms[1]!, y: bad.blastMaxY + fromInt(1) };
    assert.deepEqual(validateArena(bad), [
      { path: 'platforms[1]', message: 'platform lies outside the blast zone rectangle (y range)' },
    ]);
  });

  it('reports distinct paths and axes when multiple platforms lie outside the blast zone', () => {
    const bad = cloneArena();
    bad.platforms[1] = { ...bad.platforms[1]!, y: bad.blastMaxY + fromInt(1) };
    bad.platforms[2] = { ...bad.platforms[2]!, maxX: bad.blastMaxX + fromInt(1) };
    assert.deepEqual(validateArena(bad), [
      { path: 'platforms[1]', message: 'platform lies outside the blast zone rectangle (y range)' },
      { path: 'platforms[2]', message: 'platform lies outside the blast zone rectangle (x range)' },
    ]);
  });

  it('rejects an arena with no spawn points', () => {
    const bad = cloneArena();
    bad.spawnPoints = [];
    assert.deepEqual(validateArena(bad), [
      { path: 'spawnPoints', message: 'arena must define at least one spawn point' },
    ]);
  });

  it('rejects a spawn point outside the blast zone', () => {
    const bad = cloneArena();
    bad.spawnPoints[2] = { ...bad.spawnPoints[2]!, x: bad.blastMinX - fromInt(1) };
    assert.deepEqual(validateArena(bad), [
      { path: 'spawnPoints[2]', message: 'spawn point lies outside the blast zone rectangle' },
    ]);
  });

  it('rejects a spawn point over a pit (x not on any platform)', () => {
    const bad: MutableArena = JSON.parse(JSON.stringify(THE_UNDERCROFT_ARENA));
    bad.spawnPoints[0] = { x: fromInt(0), y: fromInt(0) };
    const errors = validateArena(bad);
    assert.ok(
      errors.some((e) => e.path === 'spawnPoints[0]' && e.message.includes('platform')),
      `expected spawnPoints[0] platform error, got ${JSON.stringify(errors)}`,
    );
  });

  it('rejects a spawn point at the wrong height (y does not match any platform at x)', () => {
    const bad = cloneArena();
    bad.spawnPoints[0] = { ...bad.spawnPoints[0]!, y: fromInt(10) };
    const errors = validateArena(bad);
    assert.ok(
      errors.some((e) => e.path === 'spawnPoints[0]' && e.message.includes('platform')),
      `expected spawnPoints[0] platform error, got ${JSON.stringify(errors)}`,
    );
  });

  it('rejects NaN, Infinity, and fractional 0.5 on platform minX', () => {
    for (const badVal of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0.5, -0.5]) {
      const bad = cloneArena();
      bad.platforms[0]!.minX = badVal;
      const errors = validateArena(bad);
      assert.ok(
        errors.some((e) => e.path === 'platforms[0].minX' && e.message.includes('finite integer')),
        `expected platforms[0].minX finite-integer error for ${String(badVal)}, got ${JSON.stringify(errors)}`,
      );
    }
  });

  it('rejects NaN, Infinity, and fractional 0.5 on platform maxX', () => {
    for (const badVal of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0.5, -0.5]) {
      const bad = cloneArena();
      bad.platforms[0]!.maxX = badVal;
      const errors = validateArena(bad);
      assert.ok(
        errors.some((e) => e.path === 'platforms[0].maxX' && e.message.includes('finite integer')),
        `expected platforms[0].maxX finite-integer error for ${String(badVal)}, got ${JSON.stringify(errors)}`,
      );
    }
  });

  it('rejects NaN, Infinity, and fractional 0.5 on platform y', () => {
    for (const badVal of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0.5, -0.5]) {
      const bad = cloneArena();
      bad.platforms[0]!.y = badVal;
      const errors = validateArena(bad);
      assert.ok(
        errors.some((e) => e.path === 'platforms[0].y' && e.message.includes('finite integer')),
        `expected platforms[0].y finite-integer error for ${String(badVal)}, got ${JSON.stringify(errors)}`,
      );
    }
  });

  it('rejects NaN, Infinity, and fractional 0.5 on blastMinX/blastMaxX/blastMinY/blastMaxY', () => {
    for (const badVal of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0.5, -0.5]) {
      for (const field of ['blastMinX', 'blastMaxX', 'blastMinY', 'blastMaxY'] as const) {
        const bad = cloneArena();
        (bad as unknown as Record<string, number>)[field] = badVal;
        const errors = validateArena(bad);
        assert.ok(
          errors.some((e) => e.path === field && e.message.includes('finite integer')),
          `expected ${field} finite-integer error for ${String(badVal)}, got ${JSON.stringify(errors)}`,
        );
      }
    }
  });

  it('rejects NaN, Infinity, and fractional 0.5 on spawn point x and y', () => {
    for (const badVal of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0.5, -0.5]) {
      for (const field of ['x', 'y'] as const) {
        const bad = cloneArena();
        bad.spawnPoints[0] = { ...bad.spawnPoints[0]!, [field]: badVal };
        const errors = validateArena(bad);
        assert.ok(
          errors.some((e) => e.path === 'spawnPoints[0]' && e.message.includes('finite integer')),
          `expected spawnPoints[0].${field} finite-integer error for ${String(badVal)}, got ${JSON.stringify(errors)}`,
        );
      }
    }
  });

  it('assertValidArena throws with the arena name and each error path', () => {
    const bad = cloneArena();
    bad.spawnPoints = [];
    assert.throws(
      () => assertValidArena(bad),
      (err: Error) =>
        err.message.startsWith('invalid arena data for ' + bad.name) &&
        err.message.includes('spawnPoints: arena must define at least one spawn point'),
    );
  });
});

describe('validateArena: walls', () => {
  // A wall known to satisfy every check; each test breaks exactly one thing.
  function validWall(): Wall {
    return { x: fromInt(0), minY: fromInt(0), maxY: fromInt(100) };
  }

  function cloneArenaWithWall(): MutableArena {
    const arena = cloneArena();
    arena.walls = [validWall()];
    return arena;
  }

  it('accepts a valid wall inside the blast rect', () => {
    assert.deepEqual(validateArena(cloneArenaWithWall()), []);
  });

  it('accepts an arena with no walls', () => {
    const arena = cloneArena();
    delete arena.walls;
    assert.deepEqual(validateArena(arena), []);
  });

  it('rejects a wall whose minY is not below its maxY', () => {
    const bad = cloneArenaWithWall();
    bad.walls![0]!.minY = fromInt(100); // equal to maxY
    const errors = validateArena(bad);
    assert.ok(
      errors.some((e) => e.path === 'walls[0].maxY' && e.message.includes('minY must be < maxY')),
      `expected walls[0].maxY ordering error, got ${JSON.stringify(errors)}`,
    );
  });

  it('rejects a wall whose minY is above its maxY', () => {
    const bad = cloneArenaWithWall();
    bad.walls![0]!.minY = fromInt(200); // above maxY
    const errors = validateArena(bad);
    assert.ok(
      errors.some((e) => e.path === 'walls[0].maxY' && e.message.includes('minY must be < maxY')),
      `expected walls[0].maxY ordering error, got ${JSON.stringify(errors)}`,
    );
  });

  it('rejects NaN, Infinity, and fractional 0.5 on wall x', () => {
    for (const badVal of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0.5, -0.5]) {
      const bad = cloneArenaWithWall();
      bad.walls![0]!.x = badVal;
      const errors = validateArena(bad);
      assert.ok(
        errors.some((e) => e.path === 'walls[0].x' && e.message.includes('finite integer')),
        `expected walls[0].x finite-integer error for ${String(badVal)}, got ${JSON.stringify(errors)}`,
      );
    }
  });

  it('rejects NaN, Infinity, and fractional 0.5 on wall minY', () => {
    for (const badVal of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0.5, -0.5]) {
      const bad = cloneArenaWithWall();
      bad.walls![0]!.minY = badVal;
      const errors = validateArena(bad);
      assert.ok(
        errors.some((e) => e.path === 'walls[0].minY' && e.message.includes('finite integer')),
        `expected walls[0].minY finite-integer error for ${String(badVal)}, got ${JSON.stringify(errors)}`,
      );
    }
  });

  it('rejects NaN, Infinity, and fractional 0.5 on wall maxY', () => {
    for (const badVal of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0.5, -0.5]) {
      const bad = cloneArenaWithWall();
      bad.walls![0]!.maxY = badVal;
      const errors = validateArena(bad);
      assert.ok(
        errors.some((e) => e.path === 'walls[0].maxY' && e.message.includes('finite integer')),
        `expected walls[0].maxY finite-integer error for ${String(badVal)}, got ${JSON.stringify(errors)}`,
      );
    }
  });

  it('rejects a wall whose x lies outside the blast rect', () => {
    const bad = cloneArenaWithWall();
    bad.walls![0]!.x = bad.blastMaxX + fromInt(1);
    const errors = validateArena(bad);
    assert.ok(
      errors.some((e) => e.path === 'walls[0].x' && e.message.includes('blast zone')),
      `expected walls[0].x containment error, got ${JSON.stringify(errors)}`,
    );
  });

  it('rejects a wall whose minY lies outside the blast rect', () => {
    const bad = cloneArenaWithWall();
    bad.walls![0]!.minY = bad.blastMinY - fromInt(1);
    const errors = validateArena(bad);
    assert.ok(
      errors.some((e) => e.path === 'walls[0].minY' && e.message.includes('blast zone')),
      `expected walls[0].minY containment error, got ${JSON.stringify(errors)}`,
    );
  });

  it('rejects a wall whose maxY lies outside the blast rect', () => {
    const bad = cloneArenaWithWall();
    bad.walls![0]!.maxY = bad.blastMaxY + fromInt(1);
    const errors = validateArena(bad);
    assert.ok(
      errors.some((e) => e.path === 'walls[0].maxY' && e.message.includes('blast zone')),
      `expected walls[0].maxY containment error, got ${JSON.stringify(errors)}`,
    );
  });
});

describe('validateArena: platform kind', () => {
  it("rejects an unknown platform kind (e.g. a 'passthrough' typo)", () => {
    const bad = cloneArena();
    (bad.platforms[0]! as unknown as { kind: string }).kind = 'passthrough';
    const errors = validateArena(bad);
    assert.ok(
      errors.some((e) => e.path === 'platforms[0].kind'),
      `expected platforms[0].kind error, got ${JSON.stringify(errors)}`,
    );
  });

  it('rejects any platform kind other than solid or pass-through', () => {
    for (const badKind of ['Pass-Through', 'SOLID', 'solid ', '', 'pass_through', 'none', null, 0]) {
      const bad = cloneArena();
      (bad.platforms[0]! as unknown as { kind: unknown }).kind = badKind;
      const errors = validateArena(bad);
      assert.ok(
        errors.some((e) => e.path === 'platforms[0].kind'),
        `expected platforms[0].kind error for ${JSON.stringify(badKind)}, got ${JSON.stringify(errors)}`,
      );
    }
  });

  it("accepts kind 'solid'", () => {
    const arena = cloneArena();
    arena.platforms[0]!.kind = 'solid';
    assert.deepEqual(validateArena(arena), []);
  });

  it("accepts kind 'pass-through'", () => {
    const arena = cloneArena();
    arena.platforms[0]!.kind = 'pass-through';
    assert.deepEqual(validateArena(arena), []);
  });

  it('accepts an omitted kind', () => {
    const arena = cloneArena();
    delete arena.platforms[0]!.kind;
    assert.deepEqual(validateArena(arena), []);
  });
});

describe('validateArena: every shipped arena', () => {
  it('every shipped arena validates cleanly', () => {
    for (const { id, arena } of ALL_ARENAS) {
      assert.deepEqual(validateArena(arena), [], `${id} (${arena.name}) has validation errors`);
    }
  });
});
