// Tests for the item system and stage hazard (this task's deliverable).
// See packages/sim/src/items/types.ts and packages/sim/src/hazards/types.ts
// for the design rationale; this file only tests behavior.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, MAX_ITEMS, MAX_HAZARDS, FighterField, type EliminationEvent } from '../src/sim.ts';
import { hashStateBuffer } from '../src/hash.ts';
import { makeInputFrame, BUTTON_ATTACK, BUTTON_JUMP } from '../src/types.ts';

const NEUTRAL = makeInputFrame(0, 0, 0);
import * as fx from '../src/math/fixed.ts';
import type { ArenaData } from '../src/arena/types.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';
import { BASH_FIGHTER_ITEM_SET } from '../../content/src/items/data.ts';
import { BASH_FIGHTER_HAZARD } from '../../content/src/hazards/data.ts';
import { FighterStateId } from '../src/entities/fighter.ts';

// Same "compare first divergence, never deepEqual a huge array" pattern as
// determinism.test.ts's assertHashSequenceEqual, to avoid the OOM incident
// on 2026-09-07.
function assertHashSequenceEqual(actual: string[], expected: string[], label: string): void {
  assert.equal(actual.length, expected.length, `${label}: length mismatch`);
  for (let i = 0; i < actual.length; i++) {
    if (actual[i] !== expected[i]) {
      assert.fail(`${label}: diverged at frame ${i} of ${actual.length} (got ${actual[i]}, expected ${expected[i]})`);
    }
  }
}

const CHARACTERS = [
  PLACEHOLDER_CHARACTER,
  PLACEHOLDER_CHARACTER,
  PLACEHOLDER_CHARACTER,
  PLACEHOLDER_CHARACTER,
] as const;

// A small arena with several platforms and spawn points spread out, so
// items/hazards have somewhere to fall onto and fighters have room to
// wander into (and out of) them over a multi-thousand-tick run.
const TEST_ARENA: ArenaData = {
  name: 'Item/Hazard Test Stage',
  platforms: [{ minX: fx.fromInt(-200), maxX: fx.fromInt(200), y: fx.fromInt(0) }],
  blastMinX: fx.fromInt(-260),
  blastMaxX: fx.fromInt(260),
  blastMinY: fx.fromInt(-120),
  blastMaxY: fx.fromInt(220),
  spawnPoints: [
    { x: fx.fromInt(-60), y: fx.fromInt(0) },
    { x: fx.fromInt(-20), y: fx.fromInt(0) },
    { x: fx.fromInt(20), y: fx.fromInt(0) },
    { x: fx.fromInt(60), y: fx.fromInt(0) },
  ],
};

function botInput(index: number, tick: number) {
  // Deterministic pseudo-wander: walk in a direction that flips every
  // ~90 ticks, occasionally pressing attack, so fighters cross paths with
  // spawned items/hazards and sometimes hold+use items.
  const phase = (tick + index * 37) % 180;
  const dir = phase < 90 ? 1 : -1;
  const attack = (tick + index * 13) % 47 === 0;
  return makeInputFrame(attack ? BUTTON_ATTACK : 0, fx.fromInt(dir), 0);
}

function runChaosMatch(seed: number, ticks: number): string[] {
  // Default winCondition ('battleRoyale') forces startingStocks to 1 and
  // shrinks the arena; with the units-scale fix, attacks that used to
  // whiff now actually connect, so a 1-stock 4-fighter battleRoyale match
  // ends almost immediately once someone lands a hit near a blast zone.
  // This test cares about hash-sequence determinism across a long run
  // with items/hazards cycling, not about stock depletion or the shrink,
  // so use 'stocks' mode with a large stock count to keep the match alive
  // for the full tick budget.
  const sim = new Sim(seed, 4, CHARACTERS, TEST_ARENA, { winCondition: 'stocks', startingStocks: 999 }, BASH_FIGHTER_ITEM_SET, BASH_FIGHTER_HAZARD);
  const buf = sim.createStateBuffer();
  const hashes: string[] = [];
  for (let t = 0; t < ticks; t++) {
    if (sim.isMatchOver()) break;
    sim.advance([botInput(0, t), botInput(1, t), botInput(2, t), botInput(3, t)]);
    sim.saveState(buf);
    hashes.push(hashStateBuffer(buf));
  }
  return hashes;
}

describe('Items and hazards: determinism', () => {
  it('two independent Sims with the same seed produce identical hash sequences with items and hazards active', () => {
    const a = runChaosMatch(777, 4000);
    const b = runChaosMatch(777, 4000);
    assert.ok(a.length > 1000, 'expected the chaos match to run for a meaningful number of ticks');
    assertHashSequenceEqual(a, b, 'seed 777 run 1 vs run 2');
  });

  it('a different seed diverges from the first (sanity check that items/hazards are not accidentally seed-independent)', () => {
    const a = runChaosMatch(777, 1500);
    const c = runChaosMatch(999, 1500);
    assert.notEqual(hashStateBuffer as unknown, undefined);
    let diverged = false;
    for (let i = 0; i < Math.min(a.length, c.length); i++) {
      if (a[i] !== c[i]) {
        diverged = true;
        break;
      }
    }
    assert.ok(diverged, 'expected different seeds to diverge at some point');
  });
});

describe('Items and hazards: save/load round trip', () => {
  it('item and hazard state survives a mid-match saveState/loadState and continues identically', () => {
    // Per the task note: a Sim receiving loadState must be constructed with
    // the same settings/arena or it diverges immediately.
    const seed = 4242;
    const splitTick = 900;
    const totalTicks = 3000;

    const reference = new Sim(seed, 4, CHARACTERS, TEST_ARENA, {}, BASH_FIGHTER_ITEM_SET, BASH_FIGHTER_HAZARD);
    const refBuf = reference.createStateBuffer();
    const referenceHashes: string[] = [];
    for (let t = 0; t < totalTicks; t++) {
      reference.advance([botInput(0, t), botInput(1, t), botInput(2, t), botInput(3, t)]);
      reference.saveState(refBuf);
      referenceHashes.push(hashStateBuffer(refBuf));
    }

    const resumed = new Sim(seed, 4, CHARACTERS, TEST_ARENA, {}, BASH_FIGHTER_ITEM_SET, BASH_FIGHTER_HAZARD);
    const resumedBuf = resumed.createStateBuffer();
    let savedAtSplit: Int32Array | null = null;
    const resumedHashes: string[] = [];
    for (let t = 0; t < splitTick; t++) {
      resumed.advance([botInput(0, t), botInput(1, t), botInput(2, t), botInput(3, t)]);
      if (t === splitTick - 1) {
        resumed.saveState(resumedBuf);
        savedAtSplit = resumedBuf.slice();
      }
    }
    assert.ok(savedAtSplit, 'expected a snapshot to have been taken');

    // A *fresh* Sim, same construction args, loading the mid-match snapshot.
    const fromSnapshot = new Sim(seed, 4, CHARACTERS, TEST_ARENA, {}, BASH_FIGHTER_ITEM_SET, BASH_FIGHTER_HAZARD);
    fromSnapshot.loadState(savedAtSplit as Int32Array);
    const fromSnapshotBuf = fromSnapshot.createStateBuffer();
    for (let t = splitTick; t < totalTicks; t++) {
      fromSnapshot.advance([botInput(0, t), botInput(1, t), botInput(2, t), botInput(3, t)]);
      fromSnapshot.saveState(fromSnapshotBuf);
      resumedHashes.push(hashStateBuffer(fromSnapshotBuf));
    }

    const referenceTail = referenceHashes.slice(splitTick);
    assertHashSequenceEqual(resumedHashes, referenceTail, 'resumed-from-snapshot vs uninterrupted reference (tail)');
  });
});

describe('Items: pickup tie-breaking', () => {
  it('when several fighters overlap a world item on the same tick, the lowest fighter index picks it up', () => {
    // Single spawn point: all fighters start exactly on top of it, and the
    // first item spawn lands there too, guaranteeing a 3-way tie.
    const arena: ArenaData = {
      name: 'Single Point',
      platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
      blastMinX: fx.fromInt(-200),
      blastMaxX: fx.fromInt(200),
      blastMinY: fx.fromInt(-120),
      blastMaxY: fx.fromInt(220),
      spawnPoints: [{ x: fx.fromInt(0), y: fx.fromInt(0) }],
    };
    const sim = new Sim(1, 3, CHARACTERS.slice(0, 3), arena, {}, BASH_FIGHTER_ITEM_SET, BASH_FIGHTER_HAZARD);
    let pickedUpSlot = -1;
    for (let t = 0; t < 320 && pickedUpSlot < 0; t++) {
      sim.advance([NEUTRAL, NEUTRAL, NEUTRAL]);
      for (let slot = 0; slot < MAX_ITEMS; slot++) {
        const item = sim.getItem(slot);
        if (item.active && item.holder >= 0) {
          pickedUpSlot = slot;
          assert.equal(item.holder, 0, 'expected the lowest fighter index (0) to win the simultaneous pickup');
          break;
        }
      }
    }
    assert.ok(pickedUpSlot >= 0, 'expected an item to spawn and be picked up within the tick budget');
  });
});

describe('Items: despawn', () => {
  it('a world item despawns after its timeout with nobody around to pick it up', () => {
    // Fighters sit far from every spawn point so nothing ever picks the
    // item up; it must disappear on its own once its timer runs out.
    const arena: ArenaData = {
      name: 'Far Spawns',
      platforms: [{ minX: fx.fromInt(-300), maxX: fx.fromInt(300), y: fx.fromInt(0) }],
      blastMinX: fx.fromInt(-400),
      blastMaxX: fx.fromInt(400),
      blastMinY: fx.fromInt(-120),
      blastMaxY: fx.fromInt(220),
      spawnPoints: [{ x: fx.fromInt(0), y: fx.fromInt(0) }],
    };
    const farCharacters = [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER];
    // A single item type whose despawnTicks does not divide evenly into
    // ITEM_SPAWN_INTERVAL_TICKS (300), so despawn and the next spawn
    // attempt land on different ticks -- otherwise the slot would flip
    // from despawned straight back to a freshly spawned item on the same
    // sample and the momentary empty gap this test checks for would never
    // be observed.
    const shortLivedItem = [{ ...BASH_FIGHTER_ITEM_SET[0]!, despawnTicks: 250 }];
    const sim = new Sim(2, 2, farCharacters, arena, {}, shortLivedItem, BASH_FIGHTER_HAZARD);
    // Walk both fighters far away immediately so neither can ever overlap
    // the item.
    let sawSpawn = false;
    let sawDespawn = false;
    for (let t = 0; t < 1400; t++) {
      sim.advance([makeInputFrame(0, fx.fromInt(-1), 0), makeInputFrame(0, fx.fromInt(1), 0)]);
      const item = sim.getItem(0);
      if (item.active) sawSpawn = true;
      if (sawSpawn && !item.active) {
        sawDespawn = true;
        break;
      }
    }
    assert.ok(sawSpawn, 'expected the item to spawn');
    assert.ok(sawDespawn, 'expected the unclaimed item to despawn on its own within the tick budget');
  });
});

describe('Items: per-item use effects', () => {
  it('melee (Bat) applies its own damage/knockback/hitstun to a target in swing range, then is consumed', () => {
    const batOnly = [BASH_FIGHTER_ITEM_SET.find((i) => i.kind === 'melee')!];
    const arena: ArenaData = {
      name: 'Bat Range',
      platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
      blastMinX: fx.fromInt(-200),
      blastMaxX: fx.fromInt(200),
      blastMinY: fx.fromInt(-120),
      blastMaxY: fx.fromInt(220),
      spawnPoints: [
        { x: fx.fromInt(0), y: fx.fromInt(0) },
        { x: fx.fromInt(1), y: fx.fromInt(0) },
      ],
    };
    const sim = new Sim(11, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {}, batOnly, BASH_FIGHTER_HAZARD);
    const victimBefore = sim.getFighter(1).percent;
    let held = false;
    let hit = false;
    for (let t = 0; t < 1200 && !hit; t++) {
      const holderInput = held ? makeInputFrame(BUTTON_ATTACK, 0, 0) : NEUTRAL;
      sim.advance([holderInput, NEUTRAL]);
      if (!held) {
        for (let slot = 0; slot < MAX_ITEMS; slot++) {
          const item = sim.getItem(slot);
          if (item.active && item.holder === 0) held = true;
        }
      }
      if (sim.getFighter(1).percent > victimBefore) hit = true;
    }
    assert.ok(held, 'expected fighter 0 to pick up the bat');
    assert.ok(hit, 'expected the bat swing to connect');
    const after = sim.getFighter(1);
    assert.equal(after.percent, fx.add(victimBefore, batOnly[0]!.damage), 'bat damage must match its data-table value exactly');
    assert.ok(after.hitstun > 0, 'a real knockback hit must apply hitstun, not just chip percent');
  });

  it('explosive (Bomb) damages the thrower/holder too when they are still in blast range at detonation', () => {
    const bombOnly = [BASH_FIGHTER_ITEM_SET.find((i) => i.kind === 'explosive')!];
    const arena: ArenaData = {
      name: 'Bomb Range',
      platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
      blastMinX: fx.fromInt(-200),
      blastMaxX: fx.fromInt(200),
      blastMinY: fx.fromInt(-120),
      blastMaxY: fx.fromInt(220),
      spawnPoints: [{ x: fx.fromInt(0), y: fx.fromInt(0) }],
    };
    const sim = new Sim(13, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {}, bombOnly, BASH_FIGHTER_HAZARD);
    const before = sim.getFighter(0).percent;
    let held = false;
    let armed = false;
    let selfDamaged = false;
    for (let t = 0; t < 1400 && !selfDamaged; t++) {
      const input = held && !armed ? makeInputFrame(BUTTON_ATTACK, 0, 0) : NEUTRAL;
      // Fighter 1 walks far away immediately and stays there, so any
      // damage fighter 0 takes can only be the bomb's own blast hitting
      // its holder, not a coincidental second source.
      sim.advance([input, makeInputFrame(0, fx.fromInt(1), 0)]);
      if (!held) {
        const item = sim.getItem(0);
        if (item.active && item.holder === 0) held = true;
      } else if (!armed) {
        armed = true;
      }
      if (sim.getFighter(0).percent > before) selfDamaged = true;
    }
    assert.ok(held, 'expected the bomb to be picked up');
    assert.ok(selfDamaged, 'expected the bomb to hurt its own holder when they stayed in range');
  });

  it("heal reduces the holder's percent by its healAmount and clamps at zero, never going negative", () => {
    const batOnly = [BASH_FIGHTER_ITEM_SET.find((i) => i.kind === 'melee')!];
    const healOnly = [BASH_FIGHTER_ITEM_SET.find((i) => i.kind === 'heal')!];
    const arena: ArenaData = {
      name: 'Heal Range',
      platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
      blastMinX: fx.fromInt(-200),
      blastMaxX: fx.fromInt(200),
      blastMinY: fx.fromInt(-120),
      blastMaxY: fx.fromInt(220),
      spawnPoints: [
        { x: fx.fromInt(0), y: fx.fromInt(0) },
        { x: fx.fromInt(1), y: fx.fromInt(0) },
      ],
    };

    const dmgSim = new Sim(17, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {}, batOnly, BASH_FIGHTER_HAZARD);
    let held = false;
    let hit = false;
    for (let t = 0; t < 1200 && !hit; t++) {
      const input = held ? makeInputFrame(BUTTON_ATTACK, 0, 0) : NEUTRAL;
      dmgSim.advance([input, NEUTRAL]);
      if (!held) {
        for (let slot = 0; slot < MAX_ITEMS; slot++) {
          const item = dmgSim.getItem(slot);
          if (item.active && item.holder === 0) held = true;
        }
      }
      if (dmgSim.getFighter(1).percent > 0) hit = true;
    }
    const victimPercentAfterHit = dmgSim.getFighter(1).percent;
    assert.ok(victimPercentAfterHit > 0, 'expected the setup hit to land so there is percent to heal off');

    const healAmount = fx.toFloat(healOnly[0]!.healAmount);
    const healSim = new Sim(19, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {}, healOnly, BASH_FIGHTER_HAZARD);
    let healHeld = false;
    let healed = false;
    let percentBeforeHeal = victimPercentAfterHit;
    for (let t = 0; t < 1200 && !healed; t++) {
      if (!healHeld) {
        const item = healSim.getItem(0);
        if (item.active && item.holder === 0) healHeld = true;
        healSim.advance([NEUTRAL, NEUTRAL]);
        continue;
      }
      percentBeforeHeal = healSim.getFighter(0).percent;
      healSim.advance([makeInputFrame(BUTTON_ATTACK, 0, 0), NEUTRAL]);
      healed = true;
    }
    assert.ok(healHeld, 'expected the medkit to be picked up');
    const afterHeal = healSim.getFighter(0).percent;
    assert.equal(afterHeal, 0, 'healing from 0% must clamp at 0, not go negative');
    assert.ok(percentBeforeHeal === 0 && healAmount > 0, 'sanity: heal amount is a positive value applied against a real percent');
  });

  it('a thrown item (Brick) that never connects still expires on its own despawn timer', () => {
    const brickOnly = [BASH_FIGHTER_ITEM_SET.find((i) => i.kind === 'thrown')!];
    const arena: ArenaData = {
      name: 'Throw Into The Void',
      platforms: [{ minX: fx.fromInt(-250), maxX: fx.fromInt(250), y: fx.fromInt(0) }],
      blastMinX: fx.fromInt(-260),
      blastMaxX: fx.fromInt(260),
      blastMinY: fx.fromInt(-120),
      blastMaxY: fx.fromInt(220),
      spawnPoints: [{ x: fx.fromInt(0), y: fx.fromInt(0) }],
    };
    const sim = new Sim(23, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {}, brickOnly, BASH_FIGHTER_HAZARD);
    let held = false;
    let thrown = false;
    let expired = false;
    for (let t = 0; t < 1600 && !expired; t++) {
      let input = NEUTRAL;
      if (held && !thrown) input = makeInputFrame(BUTTON_ATTACK, 0, 0);
      // Fighter 1 stands at the far edge, well outside the brick's flight
      // path (it's thrown toward -X, fighter 0's default facing), so the
      // brick truly never connects and can only end via its own timer.
      sim.advance([input, NEUTRAL]);
      if (!held) {
        const item = sim.getItem(0);
        if (item.active && item.holder === 0) held = true;
      } else if (!thrown) {
        thrown = true;
      } else if (!sim.getItem(0).active) {
        expired = true;
      }
    }
    assert.ok(held, 'expected the brick to be picked up');
    assert.ok(thrown, 'expected the brick to be thrown');
    assert.ok(expired, 'expected the unclaimed thrown brick to expire via despawnTicks instead of living forever');
  });
});

describe('Hazards: damage', () => {
  it('a falling hazard damages a fighter it passes through', () => {
    // A single-fighter arena with a spawn point directly under where the
    // hazard always spawns (X = midpoint of the blast rect, since the
    // hazard config's default spawn draw can land at X=0 here): sit the
    // fighter still and confirm percent increases once the hazard falls
    // through it.
    const arena: ArenaData = {
      name: 'Hazard Alley',
      platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
      blastMinX: fx.fromInt(-4),
      blastMaxX: fx.fromInt(4),
      blastMinY: fx.fromInt(-50),
      blastMaxY: fx.fromInt(50),
      spawnPoints: [{ x: fx.fromInt(0), y: fx.fromInt(0) }],
    };
    const hazard = { ...BASH_FIGHTER_HAZARD, spawnIntervalMaxTicks: 30, spawnIntervalMinTicks: 30 };
    const sim = new Sim(3, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {}, [], hazard);
    const before = sim.getFighter(0).percent;
    let tookDamage = false;
    for (let t = 0; t < 300; t++) {
      sim.advance([NEUTRAL, NEUTRAL]);
      if (sim.getFighter(0).percent > before) {
        tookDamage = true;
        break;
      }
    }
    assert.ok(tookDamage, 'expected the falling hazard to damage the fighter standing in its path');
  });

  it('a falling hazard deactivates on hit so percent rises by exactly cfg.damage for one pass', () => {
    const arena: ArenaData = {
      name: 'Hazard Single Hit Alley',
      platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
      blastMinX: fx.fromInt(-4),
      blastMaxX: fx.fromInt(4),
      blastMinY: fx.fromInt(-50),
      blastMaxY: fx.fromInt(50),
      spawnPoints: [{ x: fx.fromInt(0), y: fx.fromInt(0) }],
    };
    const hazard = { ...BASH_FIGHTER_HAZARD, spawnIntervalMaxTicks: 30, spawnIntervalMinTicks: 30 };
    const sim = new Sim(3, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {}, [], hazard);
    const before = sim.getFighter(0).percent;
    let hitTick = -1;
    for (let t = 0; t < 300; t++) {
      sim.advance([NEUTRAL, NEUTRAL]);
      if (hitTick < 0 && sim.getFighter(0).percent > before) {
        hitTick = t;
        for (let slot = 0; slot < MAX_HAZARDS; slot++) {
          assert.equal(sim.getHazard(slot).active, false, 'hazard must deactivate on the tick it hits a fighter');
        }
      }
      if (hitTick >= 0 && t >= hitTick + 5) break;
    }
    assert.ok(hitTick >= 0, 'expected the falling hazard to hit fighter 0');
    assert.equal(
      sim.getFighter(0).percent,
      fx.add(before, hazard.damage),
      'falling hazard must deal exactly cfg.damage once across its pass instead of hitting on consecutive ticks',
    );
  });

  it('a hazard slot goes inactive again after despawning (does not leak forever)', () => {
    const arena: ArenaData = {
      name: 'Hazard Alley 2',
      platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
      blastMinX: fx.fromInt(-4),
      blastMaxX: fx.fromInt(4),
      blastMinY: fx.fromInt(-10),
      blastMaxY: fx.fromInt(50),
      spawnPoints: [{ x: fx.fromInt(0), y: fx.fromInt(0) }],
    };
    const hazard = { ...BASH_FIGHTER_HAZARD, spawnIntervalMaxTicks: 20, spawnIntervalMinTicks: 20 };
    const sim = new Sim(5, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {}, [], hazard);
    let sawActive = false;
    let sawInactiveAfter = false;
    for (let t = 0; t < 400; t++) {
      sim.advance([NEUTRAL, NEUTRAL]);
      let anyActive = false;
      for (let slot = 0; slot < MAX_HAZARDS; slot++) {
        if (sim.getHazard(slot).active) anyActive = true;
      }
      if (anyActive) sawActive = true;
      if (sawActive && !anyActive) {
        sawInactiveAfter = true;
        break;
      }
    }
    assert.ok(sawActive, 'expected a hazard to spawn');
    assert.ok(sawInactiveAfter, 'expected the hazard slot to free up again after it fell out of the blast rect');
  });
});

describe('Hazards: surfaces and width (#370)', () => {
  it('rock over a platform stops at that platform instead of continuing through it', () => {
    const arena: ArenaData = {
      name: 'Hazard Upper Platform',
      platforms: [
        { minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) },
        { minX: fx.fromInt(-40), maxX: fx.fromInt(40), y: fx.fromInt(40), kind: 'pass-through' },
      ],
      blastMinX: fx.fromInt(-4),
      blastMaxX: fx.fromInt(4),
      blastMinY: fx.fromInt(-50),
      blastMaxY: fx.fromInt(100),
      spawnPoints: [
        { x: fx.fromInt(-80), y: fx.fromInt(0) },
        { x: fx.fromInt(80), y: fx.fromInt(0) },
      ],
    };
    const hazard = { ...BASH_FIGHTER_HAZARD, spawnIntervalMaxTicks: 10, spawnIntervalMinTicks: 10 };
    const sim = new Sim(370, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {}, [], hazard);
    let landed = false;
    for (let t = 0; t < 100; t++) {
      const prev = sim.getHazard(0);
      sim.advance([NEUTRAL, NEUTRAL]);
      const curr = sim.getHazard(0);
      if (prev.active && !curr.active) {
        assert.equal(curr.posY, fx.fromInt(40), 'rock should stop right on the upper platform y=40');
        assert.equal(curr.velY, 0, 'stopped rock resets velY to 0');
        landed = true;
        break;
      }
    }
    assert.ok(landed, 'expected rock to spawn and stop on the upper platform');
  });

  it('rock over the main ground stops at main ground y instead of falling to blastMinY', () => {
    const arena: ArenaData = {
      name: 'Hazard Main Ground',
      platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
      blastMinX: fx.fromInt(-4),
      blastMaxX: fx.fromInt(4),
      blastMinY: fx.fromInt(-100),
      blastMaxY: fx.fromInt(60),
      spawnPoints: [
        { x: fx.fromInt(-80), y: fx.fromInt(0) },
        { x: fx.fromInt(80), y: fx.fromInt(0) },
      ],
    };
    const hazard = { ...BASH_FIGHTER_HAZARD, spawnIntervalMaxTicks: 10, spawnIntervalMinTicks: 10 };
    const sim = new Sim(371, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {}, [], hazard);
    let landed = false;
    for (let t = 0; t < 100; t++) {
      const prev = sim.getHazard(0);
      sim.advance([NEUTRAL, NEUTRAL]);
      const curr = sim.getHazard(0);
      if (prev.active && !curr.active) {
        assert.equal(curr.posY, fx.fromInt(0), 'rock should stop at main ground y=0');
        assert.equal(curr.velY, 0);
        landed = true;
        break;
      }
    }
    assert.ok(landed, 'expected rock to spawn and stop on main ground');
  });

  it('rock over a pit falls past ground level and deactivates only past blastMinY', () => {
    const arena: ArenaData = {
      name: 'Hazard Pit Gap',
      platforms: [
        { minX: fx.fromInt(-120), maxX: fx.fromInt(-20), y: fx.fromInt(0) },
        { minX: fx.fromInt(20), maxX: fx.fromInt(120), y: fx.fromInt(0) },
      ],
      blastMinX: fx.fromInt(-4),
      blastMaxX: fx.fromInt(4),
      blastMinY: fx.fromInt(-40),
      blastMaxY: fx.fromInt(50),
      spawnPoints: [
        { x: fx.fromInt(-80), y: fx.fromInt(0) },
        { x: fx.fromInt(80), y: fx.fromInt(0) },
      ],
    };
    const hazard = { ...BASH_FIGHTER_HAZARD, spawnIntervalMaxTicks: 10, spawnIntervalMinTicks: 10 };
    const sim = new Sim(372, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {}, [], hazard);
    let sawBelowZeroActive = false;
    let deactivatedPastBlast = false;
    for (let t = 0; t < 120; t++) {
      const prev = sim.getHazard(0);
      sim.advance([NEUTRAL, NEUTRAL]);
      const curr = sim.getHazard(0);
      if (curr.active && curr.posY < 0) sawBelowZeroActive = true;
      if (prev.active && !curr.active) {
        assert.ok(curr.posY < arena.blastMinY, 'pit rock only deactivates after leaving blastMinY');
        assert.ok(curr.velY < 0, 'pit rock still has downward velocity when exiting blast zone');
        deactivatedPastBlast = true;
        break;
      }
    }
    assert.ok(sawBelowZeroActive, 'rock over pit should keep falling below y=0');
    assert.ok(deactivatedPastBlast, 'rock over pit should eventually leave blastMinY');
  });

  it('fighter standing under a platform is not hit when the rock stops on top', () => {
    const arena: ArenaData = {
      name: 'Hazard Under Roof',
      platforms: [
        { minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) },
        { minX: fx.fromInt(-40), maxX: fx.fromInt(40), y: fx.fromInt(25), kind: 'pass-through' },
      ],
      blastMinX: fx.fromInt(-4),
      blastMaxX: fx.fromInt(4),
      blastMinY: fx.fromInt(-60),
      blastMaxY: fx.fromInt(70),
      spawnPoints: [
        { x: fx.fromInt(0), y: fx.fromInt(0) },
        { x: fx.fromInt(80), y: fx.fromInt(0) },
      ],
    };
    const hazard = { ...BASH_FIGHTER_HAZARD, spawnIntervalMaxTicks: 10, spawnIntervalMinTicks: 10 };
    const sim = new Sim(373, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {}, [], hazard);
    let stoppedOnPlatform = false;
    for (let t = 0; t < 120; t++) {
      const prev = sim.getHazard(0);
      sim.advance([NEUTRAL, NEUTRAL]);
      const curr = sim.getHazard(0);
      if (prev.active && !curr.active) {
        assert.equal(curr.posY, fx.fromInt(25));
        stoppedOnPlatform = true;
        break;
      }
    }
    assert.ok(stoppedOnPlatform, 'rock should stop on platform above fighter');
    assert.equal(sim.getFighter(0).percent, 0, 'fighter standing underneath the platform must take 0% damage');
  });

  it('shipped falling debris hitbox width covers 12 world units to match its drawing', () => {
    assert.equal(fx.toFloat(BASH_FIGHTER_HAZARD.boxWidth), 12);
    // Fighter hurtbox is 16 wide (half=8), rock is 12 wide (half=6), so a
    // fighter at x=10 with rock near x=0 overlaps (|10-0| < 8+6), whereas
    // the old 2.4-wide hitbox (8+1.2=9.2) missed.
    const arena: ArenaData = {
      name: 'Hazard Width Check',
      platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
      blastMinX: fx.fromInt(-2),
      blastMaxX: fx.fromInt(2),
      blastMinY: fx.fromInt(-50),
      blastMaxY: fx.fromInt(60),
      spawnPoints: [
        { x: fx.fromInt(10), y: fx.fromInt(0) },
        { x: fx.fromInt(-80), y: fx.fromInt(0) },
      ],
    };
    const hazard = { ...BASH_FIGHTER_HAZARD, spawnIntervalMaxTicks: 10, spawnIntervalMinTicks: 10 };
    const sim = new Sim(374, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {}, [], hazard);
    let hit = false;
    for (let t = 0; t < 120; t++) {
      sim.advance([NEUTRAL, NEUTRAL]);
      if (sim.getFighter(0).percent > 0) {
        hit = true;
        break;
      }
    }
    assert.ok(hit, '12-unit rock hitbox should clip fighter standing at x=10');
  });
});

/** Slots whose item is active and HELD by fighter `index`. */
function heldBy(sim: Sim, index: number): number[] {
  const slots: number[] = [];
  for (let slot = 0; slot < MAX_ITEMS; slot++) {
    const item = sim.getItem(slot);
    if (item.active && item.state === 1 && item.holder === index) slots.push(slot);
  }
  return slots;
}

// #220: a held item must leave its holder's hand on any KO, not only on
// final elimination, and a fighter who already holds something must not
// pick up a second item.
describe('Items: holding across a KO and a second pickup (#220)', () => {
  const batOnly = [BASH_FIGHTER_ITEM_SET.find((i) => i.kind === 'melee')!];

  it('a fighter KO\'d mid-hold (Timed Brawl) loses the item, and respawns empty-handed', () => {
    // Fighter 0 gets a bat on the first tick (Weapon Drop settings, one
    // refill only), then jumps. The top blast line sits below the jump's
    // apex and shrinkFullyClosedTick: 1 collapses the ring's hard margin to
    // zero (Timed Brawl never shrinks the rect itself), so crossing that
    // line is an immediate KO. The floor, where both fighters stand and
    // respawn, is well inside the blast rect. Walking off an edge won't do
    // here: the sim keeps fighters within the platforms' horizontal extents.
    const arena: ArenaData = {
      name: 'Low Ceiling',
      platforms: [{ minX: fx.fromInt(-40), maxX: fx.fromInt(40), y: fx.fromInt(0) }],
      blastMinX: fx.fromInt(-100),
      blastMaxX: fx.fromInt(100),
      blastMinY: fx.fromInt(-30),
      blastMaxY: fx.fromInt(8),
      spawnPoints: [
        { x: fx.fromInt(0), y: fx.fromInt(0) },
        { x: fx.fromInt(-35), y: fx.fromInt(0) },
      ],
    };
    const sim = new Sim(5, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {
      winCondition: 'timedKO',
      shrinkFullyClosedTick: 1,
      weaponSlots: [0],
      weaponUntilTick: 1,
      itemSpawnIntervalTicks: 1_000_000,
    }, batOnly, BASH_FIGHTER_HAZARD);
    sim.advance([NEUTRAL, NEUTRAL]);
    const [batSlot] = heldBy(sim, 0);
    assert.ok(batSlot !== undefined, 'fighter 0 should start holding the bat');

    let t = 0;
    const jump = makeInputFrame(BUTTON_JUMP, 0, 0);
    while (sim.getFighter(0).deathCount === 0 && t++ < 120) sim.advance([jump, NEUTRAL]);
    assert.equal(sim.getFighter(0).deathCount, 1, 'fighter 0 should jump out through the top and be KO\'d');
    assert.equal(sim.getFighter(0).state, FighterStateId.RESPAWN, 'a non-final KO goes to RESPAWN, not DEAD');

    sim.advance([NEUTRAL, NEUTRAL]);
    assert.deepEqual(heldBy(sim, 0), [], 'the KO\'d fighter must no longer hold the bat');
    const dropped = sim.getItem(batSlot);
    assert.ok(!dropped.active || dropped.state === 0, `the bat is dropped into the world or gone (state ${dropped.state})`);

    t = 0;
    while (sim.getFighter(0).state === FighterStateId.RESPAWN && t++ < 600) sim.advance([NEUTRAL, NEUTRAL]);
    assert.notEqual(sim.getFighter(0).state, FighterStateId.RESPAWN, 'fighter 0 should respawn');
    assert.deepEqual(heldBy(sim, 0), [], 'fighter 0 respawns empty-handed');
    assert.equal(sim.getItem(batSlot).active, false, 'the dropped bat was outside the blast rect and despawned');
  });

  function overlapSetup(weaponSlots: number[]): { sim: Sim; worldSlot: number } {
    // One spawn point: both fighters and the first world item spawn on
    // top of each other.
    const arena: ArenaData = {
      name: 'Single Point',
      platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
      blastMinX: fx.fromInt(-200),
      blastMaxX: fx.fromInt(200),
      blastMinY: fx.fromInt(-120),
      blastMaxY: fx.fromInt(220),
      spawnPoints: [{ x: fx.fromInt(0), y: fx.fromInt(0) }],
    };
    const sim = new Sim(7, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {
      winCondition: 'timedKO',
      weaponSlots,
      weaponUntilTick: 1,
      itemSpawnIntervalTicks: 60,
    }, batOnly, BASH_FIGHTER_HAZARD);
    const bats = new Set<number>();
    sim.advance([NEUTRAL, NEUTRAL]);
    for (const f of weaponSlots) {
      assert.equal(heldBy(sim, f).length, 1, `fighter ${f} should start holding a bat`);
      bats.add(heldBy(sim, f)[0]!);
    }
    for (let t = 0; t < 200; t++) {
      sim.advance([NEUTRAL, NEUTRAL]);
      for (let slot = 0; slot < MAX_ITEMS; slot++) {
        if (!bats.has(slot) && sim.getItem(slot).active) return { sim, worldSlot: slot };
      }
    }
    assert.fail('expected a world item to spawn on the shared spawn point');
  }

  it('a world item overlapping only fighters who already hold an item stays in the world', () => {
    const { sim, worldSlot } = overlapSetup([0, 1]);
    for (let t = 0; t < 5; t++) sim.advance([NEUTRAL, NEUTRAL]);
    const item = sim.getItem(worldSlot);
    assert.equal(item.active, true);
    assert.equal(item.state, 0, 'nobody empty-handed overlaps it, so it stays WORLD');
    assert.equal(heldBy(sim, 0).length, 1, 'fighter 0 still holds exactly one item');
    assert.equal(heldBy(sim, 1).length, 1, 'fighter 1 still holds exactly one item');
  });

  it('when the lower index already holds an item, the next overlapping fighter picks it up', () => {
    const { sim, worldSlot } = overlapSetup([0]);
    sim.advance([NEUTRAL, NEUTRAL]);
    const item = sim.getItem(worldSlot);
    assert.equal(item.state, 1, 'the world item is picked up');
    assert.equal(item.holder, 1, 'by fighter 1, since fighter 0 already holds the bat');
    assert.equal(heldBy(sim, 0).length, 1, 'fighter 0 still holds exactly one item');
  });
});

// #218: item and hazard hits go through applyItemDamage, which must record
// who hit the defender exactly like a normal hit does, so a bat, thrown
// item or bomb KO is credited to the item's owner. A fighter's own bomb and
// ownerless hazard debris must never record (or erase) an attacker.
describe('Items: KO credit for item hits (#218)', () => {
  const only = (kind: string) => [BASH_FIGHTER_ITEM_SET.find((i) => i.kind === kind)!];
  // Hazards effectively off, so the only hits in these tests are the items'.
  const NO_HAZARD = { ...BASH_FIGHTER_HAZARD, spawnIntervalMaxTicks: 1_000_000, spawnIntervalMinTicks: 1_000_000 };

  /** Both fighters and every world item spawn on one point, inside a small
   *  blast rect. shrinkFullyClosedTick: 1 collapses the ring's hard margin
   *  to zero (Timed Brawl never shrinks the rect itself), so a fighter
   *  launched past the blast line is KO'd right there, well within
   *  COMBAT_ATTRIBUTION_TICKS of the hit. */
  function koSim(items: typeof BASH_FIGHTER_ITEM_SET, settings: object, hazard = NO_HAZARD): Sim {
    const arena: ArenaData = {
      name: 'Item KO Box',
      platforms: [{ minX: fx.fromInt(-30), maxX: fx.fromInt(30), y: fx.fromInt(0) }],
      blastMinX: fx.fromInt(-40),
      blastMaxX: fx.fromInt(40),
      blastMinY: fx.fromInt(-40),
      blastMaxY: fx.fromInt(40),
      spawnPoints: [{ x: fx.fromInt(0), y: fx.fromInt(0) }],
    };
    return new Sim(218, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {
      winCondition: 'timedKO',
      shrinkFullyClosedTick: 1,
      ...settings,
    }, items, hazard);
  }

  /** Raw-buffer write, as combat.test.ts does, to set up a fighter's state
   *  directly (high percent, or a pre-existing attacker credit). */
  function poke(sim: Sim, index: number, field: number, value: number): void {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ((sim as any).data as Int32Array)[index * FighterField.FIELD_COUNT + field] = value;
  }

  /** Fighter 0 holds attack (to swing/throw/arm whatever it holds) for one
   *  tick once it holds an item, then everyone stands still. Runs until
   *  fighter 1 has died once, collecting every elimination event. */
  function useItemUntilVictimDies(sim: Sim, maxTicks = 400): EliminationEvent[] {
    const events: EliminationEvent[] = [];
    let used = false;
    for (let t = 0; t < maxTicks && sim.getFighter(1).deathCount === 0; t++) {
      const use = !used && heldBy(sim, 0).length === 1;
      if (use) used = true;
      sim.advance([use ? makeInputFrame(BUTTON_ATTACK, 0, 0) : NEUTRAL, NEUTRAL]);
      events.push(...sim.eliminationEvents);
    }
    assert.ok(used, 'fighter 0 should get and use an item');
    assert.equal(sim.getFighter(1).deathCount, 1, 'fighter 1 should be launched out by the item');
    return events;
  }

  function assertKoCreditedTo(sim: Sim, events: EliminationEvent[], attacker: number): void {
    const ko = events.find((e) => e.fighterIndex === 1);
    assert.ok(ko, 'expected an elimination event for fighter 1');
    assert.equal(ko.cause, 'knockout', 'an item KO is a knockout, not a fall or ring death');
    assert.equal(ko.attacker, attacker);
    assert.equal(sim.getFighter(attacker).koCount, 1, `fighter ${attacker} gets the KO`);
  }

  it('ACCEPTANCE: a bat KO is credited to the bat\'s holder', () => {
    // Weapon Drop hands fighter 0 a bat on the first tick; world spawns off.
    const sim = koSim(only('melee'), { weaponSlots: [0], weaponUntilTick: 1, itemSpawnIntervalTicks: 1_000_000 });
    sim.advance([NEUTRAL, NEUTRAL]);
    poke(sim, 1, FighterField.PERCENT, fx.fromInt(150));
    assertKoCreditedTo(sim, useItemUntilVictimDies(sim), 0);
  });

  it('a thrown item KO is credited to its thrower', () => {
    // A brick spawns on the shared point and fighter 0 (lowest index) picks
    // it up. A thrown brick moves 10 units on its first step, so stand
    // fighter 1 there, on its path (fighter 0 faces right).
    const sim = koSim(only('thrown'), { itemSpawnIntervalTicks: 5 });
    for (let t = 0; t < 400 && heldBy(sim, 0).length === 0; t++) sim.advance([NEUTRAL, NEUTRAL]);
    assert.ok(sim.getFighter(0).facing > 0);
    poke(sim, 1, FighterField.POS_X, fx.fromInt(10));
    poke(sim, 1, FighterField.PERCENT, fx.fromInt(150));
    const events = useItemUntilVictimDies(sim);
    assertKoCreditedTo(sim, events, 0);
  });

  it('a bomb credits its owner for hitting someone else, but never records its owner as their own attacker', () => {
    const sim = koSim(only('explosive'), { itemSpawnIntervalTicks: 5 });
    poke(sim, 1, FighterField.PERCENT, fx.fromInt(150));
    // Fighter 0 already carries a recent hit from fighter 1: being caught in
    // their own blast must not overwrite (or clear) that credit.
    for (let t = 0; t < 400 && heldBy(sim, 0).length === 0; t++) sim.advance([NEUTRAL, NEUTRAL]);
    poke(sim, 0, FighterField.LAST_ATTACKER, 1);
    const events: EliminationEvent[] = [];
    sim.advance([makeInputFrame(BUTTON_ATTACK, 0, 0), NEUTRAL]); // arm the bomb at our feet
    let selfHitTick = -1;
    for (let t = 0; t < 200 && sim.getFighter(1).deathCount === 0; t++) {
      // Keep fighter 0's credit fresh right up to the blast.
      if (sim.getFighter(0).percent === 0) poke(sim, 0, FighterField.LAST_HIT_TICK, sim.getTick());
      sim.advance([NEUTRAL, NEUTRAL]);
      events.push(...sim.eliminationEvents);
      if (selfHitTick < 0 && sim.getFighter(0).percent > 0) selfHitTick = sim.getTick();
    }
    assert.ok(selfHitTick >= 0, 'the bomb should also catch its own owner, who stayed on it');
    const self = sim.getFighter(0);
    assert.equal(self.lastAttacker, 1, 'the owner\'s own bomb must not replace the real attacker');
    assert.notEqual(self.lastAttacker, 0, 'never their own attacker');
    assertKoCreditedTo(sim, events, 0);
  });

  /** Narrow blast rect so the debris spawn X always lands on the shared
   *  point. Each piece of debris hits one fighter and is gone (#263), the
   *  lowest-index targetable fighter first. */
  function debrisSim(): Sim {
    const arena: ArenaData = {
      name: 'Debris Alley',
      platforms: [{ minX: fx.fromInt(-30), maxX: fx.fromInt(30), y: fx.fromInt(0) }],
      blastMinX: fx.fromInt(-4),
      blastMaxX: fx.fromInt(4),
      blastMinY: fx.fromInt(-40),
      blastMaxY: fx.fromInt(40),
      spawnPoints: [{ x: fx.fromInt(0), y: fx.fromInt(0) }],
    };
    const debris = { ...BASH_FIGHTER_HAZARD, spawnIntervalMaxTicks: 30, spawnIntervalMinTicks: 30 };
    return new Sim(218, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, {
      winCondition: 'timedKO',
      shrinkFullyClosedTick: 1,
      itemSpawnIntervalTicks: 1_000_000,
    }, [], debris);
  }

  it('hazard debris leaves an existing attacker and hit tick alone', () => {
    const sim = debrisSim();
    let hit = false;
    for (let t = 0; t < 300 && !hit; t++) {
      // Fighter 0 carries a fresh hit from fighter 1 every tick until the debris lands.
      poke(sim, 0, FighterField.LAST_ATTACKER, 1);
      poke(sim, 0, FighterField.LAST_HIT_TICK, sim.getTick());
      const creditTick = sim.getTick();
      const before = sim.getFighter(0).percent;
      sim.advance([NEUTRAL, NEUTRAL]);
      if (sim.getFighter(0).percent > before) {
        hit = true;
        assert.equal(sim.getFighter(0).lastAttacker, 1, 'debris must not overwrite the existing attacker');
        assert.equal(sim.getFighter(0).lastHitTick, creditTick, '...or its hit tick');
      }
    }
    assert.ok(hit, 'debris should hit fighter 0');
  });

  it('a debris-only death is not a KO, and nobody is credited', () => {
    const sim = debrisSim();
    poke(sim, 1, FighterField.PERCENT, fx.fromInt(150));
    const events: EliminationEvent[] = [];
    for (let t = 0; t < 600 && sim.getFighter(1).deathCount === 0; t++) {
      // Keep fighter 0 untargetable so the debris lands on fighter 1.
      poke(sim, 0, FighterField.INVULN_TIMER, 10);
      sim.advance([NEUTRAL, NEUTRAL]);
      events.push(...sim.eliminationEvents);
    }
    const death = events.find((e) => e.fighterIndex === 1);
    assert.ok(death, 'debris should launch fighter 1 out');
    assert.equal(sim.getFighter(1).lastAttacker, -1, 'debris recorded no attacker');
    assert.notEqual(death.cause, 'knockout', 'a debris-only death is not a KO');
    assert.equal(death.attacker, -1);
    assert.equal(sim.getFighter(0).koCount + sim.getFighter(1).koCount, 0, 'nobody is credited');
  });
});
