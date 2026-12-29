// Unit tests for detectFighterEvents/detectItemEvents against hand-built
// snapshot pairs (no real Sim needed -- these functions only read plain
// snapshot fields). Covers the new coverage added for the audio-depth
// pass: hit damage/weight-independent data, elimination own/other,
// finalTwo, and victory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUTTON_ATTACK, BUTTON_JUMP, BUTTON_SPECIAL, FighterStateId, Sim, fixed as fx, makeInputFrame, type FighterSnapshot, type HazardSnapshot, type ItemSnapshot } from '@bash-fighter/sim';
import type { AudioManager } from '@bash-fighter/audio';
import { BASH_FIGHTER_HAZARD, BASH_FIGHTER_HAZARD_HALF_WIDTH, BASH_FIGHTER_ITEM_SET, PLACEHOLDER_CHARACTER } from '@bash-fighter/content';
import { EffectsAudioBridge } from '../src/effects-audio.ts';
import { detectFighterEvents, detectHazardEvents, detectItemEvents } from '../src/effects-events.ts';

function baseFighter(overrides: Partial<FighterSnapshot> = {}): FighterSnapshot {
  return {
    posX: fx.fromFloat(0),
    posY: fx.fromFloat(0),
    velX: fx.fromFloat(0),
    velY: fx.fromFloat(0),
    state: FighterStateId.IDLE,
    facing: 1,
    grounded: true,
    moveId: -1,
    moveFrame: 0,
    hitstopTicks: 0,
    percent: fx.fromFloat(0),
    stocks: 3,
    shieldHealth: fx.fromFloat(100),
    shieldStun: 0,
    hitstun: 0,
    koCount: 0,
    deathCount: 0,
    invulnTicks: 0,
    eliminated: false,
    eliminatedTick: -1,
    placement: 0,
    jumpsUsed: 0,
    inRingDanger: false,
    lastAttacker: -1,
    ...overrides,
  };
}

test('detectFighterEvents: a landed hit reports its damage delta', () => {
  const prev = [baseFighter({ percent: fx.fromFloat(0), velX: fx.fromFloat(0) })];
  const curr = [baseFighter({ percent: fx.fromFloat(9), velX: fx.fromFloat(3) })];
  const events = detectFighterEvents(prev, curr, 1);
  const hit = events.find((e) => e.type === 'hit');
  assert.ok(hit && hit.type === 'hit');
  assert.ok(Math.abs((hit as { damage: number }).damage - 9) < 0.01);
});

test('detectFighterEvents: hit strength scales with knockback magnitude, not just damage', () => {
  // Two hits with the same damage delta but different resulting
  // knockback (velocity) -- a poke on a fresh fighter vs. a launcher at
  // high percent -- must produce different, monotonically increasing
  // strength, with a floor so the light one still reads.
  const prevLight = [baseFighter({ percent: fx.fromFloat(0), velX: fx.fromFloat(0), velY: fx.fromFloat(0) })];
  const currLight = [baseFighter({ percent: fx.fromFloat(6), velX: fx.fromFloat(2), velY: fx.fromFloat(0) })];
  const prevHeavy = [baseFighter({ percent: fx.fromFloat(0), velX: fx.fromFloat(0), velY: fx.fromFloat(0) })];
  const currHeavy = [baseFighter({ percent: fx.fromFloat(6), velX: fx.fromFloat(18), velY: fx.fromFloat(0) })];

  const lightHit = detectFighterEvents(prevLight, currLight, 1).find((e) => e.type === 'hit');
  const heavyHit = detectFighterEvents(prevHeavy, currHeavy, 1).find((e) => e.type === 'hit');
  assert.ok(lightHit && lightHit.type === 'hit');
  assert.ok(heavyHit && heavyHit.type === 'hit');
  const lightStrength = (lightHit as { strength: number }).strength;
  const heavyStrength = (heavyHit as { strength: number }).strength;

  assert.ok(lightStrength > 0, 'light hit still has nonzero strength (floor)');
  assert.ok(heavyStrength > lightStrength, 'bigger knockback reads as a bigger hit');
  assert.ok(heavyStrength >= lightStrength * 2, 'the difference is not marginal');
  assert.ok(heavyStrength <= 1, 'strength stays capped at 1');
});

test('detectFighterEvents: a shield-absorbed hit is a block, not a hit', () => {
  const prev = [baseFighter({ state: FighterStateId.SHIELD, shieldHealth: fx.fromFloat(100) })];
  const curr = [baseFighter({ state: FighterStateId.SHIELD, shieldHealth: fx.fromFloat(90) })];
  const events = detectFighterEvents(prev, curr, 1);
  assert.equal(events.length, 1);
  assert.equal(events[0]?.type, 'block');
});

test('detectFighterEvents: elimination fires once, on the falling edge, with previous position', () => {
  const prev = [baseFighter({ eliminated: false, posX: fx.fromFloat(45), posY: fx.fromFloat(-30) })];
  const curr = [baseFighter({ eliminated: true, posX: fx.fromFloat(0), posY: fx.fromFloat(-1000) })];
  const events = detectFighterEvents(prev, curr, 1);
  assert.deepEqual(events, [{ type: 'eliminated', fighterIndex: 0, worldX: 45, worldY: -30 }]);

  const curr2 = [baseFighter({ eliminated: true, posX: fx.fromFloat(0), posY: fx.fromFloat(-1000) })];
  const noRepeat = detectFighterEvents(curr, curr2, 1);
  assert.equal(noRepeat.length, 0);
});

test('detectFighterEvents: victory fires when a fighter resolves to placement 1', () => {
  const prev = [baseFighter({ placement: 0 }), baseFighter({ placement: 0 })];
  const curr = [baseFighter({ placement: 1 }), baseFighter({ placement: 0 })];
  const events = detectFighterEvents(prev, curr, 2);
  assert.ok(events.some((e) => e.type === 'victory' && e.fighterIndex === 0));
});

test('detectFighterEvents: finalTwo fires once when alive count drops from >2 to 2', () => {
  const prev = [
    baseFighter({ eliminated: false }),
    baseFighter({ eliminated: false }),
    baseFighter({ eliminated: false }),
  ];
  const curr = [
    baseFighter({ eliminated: false }),
    baseFighter({ eliminated: false }),
    baseFighter({ eliminated: true }),
  ];
  const events = detectFighterEvents(prev, curr, 3);
  assert.ok(events.some((e) => e.type === 'finalTwo'));

  // Does not fire again once already at 2.
  const prev2 = curr;
  const curr2 = curr.map((f) => ({ ...f }));
  const repeat = detectFighterEvents(prev2, curr2, 3);
  assert.ok(!repeat.some((e) => e.type === 'finalTwo'));
});

test('detectFighterEvents: a 1v1 match never fires finalTwo', () => {
  const prev = [baseFighter(), baseFighter()];
  const curr = [baseFighter(), baseFighter({ eliminated: true })];
  const events = detectFighterEvents(prev, curr, 2);
  assert.ok(!events.some((e) => e.type === 'finalTwo'));
});

function baseItem(overrides: Partial<ItemSnapshot> = {}): ItemSnapshot {
  return {
    active: true,
    typeId: 0,
    posX: fx.fromFloat(0),
    posY: fx.fromFloat(0),
    velX: fx.fromFloat(0),
    velY: fx.fromFloat(0),
    state: 0,
    holder: -1,
    owner: -1,
    fuse: 0,
    ...overrides,
  } as ItemSnapshot;
}

test('detectItemEvents: pickup fires when an item transitions into held state', () => {
  const prev = [baseItem({ state: 0, holder: -1 })];
  const curr = [baseItem({ state: 1, holder: 2 })];
  const events = detectItemEvents(prev, curr, 1);
  assert.deepEqual(events, [{ type: 'itemPickup', fighterIndex: 2, slot: 0, itemTypeId: 0 }]);
});

test('detectItemEvents: releasing a held item reports its former holder and slot', () => {
  const prev = [baseItem({ state: 1, holder: 2, typeId: 1 })];
  const curr = [baseItem({ state: 2, holder: -1, typeId: 1 })];
  const events = detectItemEvents(prev, curr, 1);
  assert.deepEqual(events, [{ type: 'itemRelease', fighterIndex: 2, slot: 0, itemTypeId: 1 }]);
});

test('detectItemEvents: consuming a held item reports release even if state remains held', () => {
  const prev = [baseItem({ active: true, state: 1, holder: 0, typeId: 3 })];
  const curr = [baseItem({ active: false, state: 1, holder: 0, typeId: 3 })];
  const events = detectItemEvents(prev, curr, 1);
  assert.deepEqual(events, [{ type: 'itemRelease', fighterIndex: 0, slot: 0, itemTypeId: 3 }]);
});

test('detectItemEvents: itemSpawn fires when an inactive slot spawns an item on the ground', () => {
  const prev = [baseItem({ active: false, state: 0, holder: -1, typeId: 2 })];
  const curr = [baseItem({ active: true, state: 0, holder: -1, typeId: 2 })];
  const events = detectItemEvents(prev, curr, 1);
  assert.deepEqual(events, [{ type: 'itemSpawn', slot: 0, itemTypeId: 2 }]);
});

test('detectItemEvents: itemSpawn does not fire for an item already on the ground', () => {
  const prev = [baseItem({ active: true, state: 0, holder: -1, typeId: 1 })];
  const curr = [baseItem({ active: true, state: 0, holder: -1, typeId: 1 })];
  const events = detectItemEvents(prev, curr, 1);
  assert.deepEqual(events, []);
});

test('detectItemEvents: itemSpawn does not fire when a held item is dropped onto the ground', () => {
  const prev = [baseItem({ active: true, state: 1, holder: 2, typeId: 1 })];
  const curr = [baseItem({ active: true, state: 0, holder: -1, typeId: 1 })];
  const events = detectItemEvents(prev, curr, 1);
  assert.deepEqual(events, [{ type: 'itemRelease', fighterIndex: 2, slot: 0, itemTypeId: 1 }]);
});

test('detectItemEvents: use fires when an armed item stops being armed', () => {
  const prev = [baseItem({ state: 3, active: true })];
  const curr = [baseItem({ state: 0, active: false })];
  const events = detectItemEvents(prev, curr, 1);
  assert.deepEqual(events, [{ type: 'itemUse', slot: 0, fighterIndex: -1, worldX: 0, worldY: 0 }]);
});

test('detectItemEvents: use carries the armed item owner as fighterIndex', () => {
  const prev = [baseItem({ state: 3, active: true, owner: 2 })];
  const curr = [baseItem({ state: 0, active: false, owner: 2 })];
  const events = detectItemEvents(prev, curr, 1);
  assert.deepEqual(events, [{ type: 'itemUse', slot: 0, fighterIndex: 2, worldX: 0, worldY: 0 }]);
});

// #315: the explosion is drawn where the bomb went off. Once it has gone
// off the item is inactive, so the position has to come from the previous
// (still armed) snapshot, not the current one.
test('detectItemEvents: use carries the bomb last position, not its inactive one', () => {
  const prev = [baseItem({ state: 3, active: true, owner: 1, posX: fx.fromFloat(120), posY: fx.fromFloat(-45) })];
  const curr = [baseItem({ state: 0, active: false, owner: 1, posX: fx.fromFloat(0), posY: fx.fromFloat(0) })];
  const events = detectItemEvents(prev, curr, 1);
  assert.deepEqual(events, [{ type: 'itemUse', slot: 0, fighterIndex: 1, worldX: 120, worldY: -45 }]);
});

// A slot keeps state ARMED after its bomb is gone, so checking the state alone
// repeated the bomb sound on every update until the slot was reused.
test('detectItemEvents: one real bomb gives exactly one use event', () => {
  const bombOnly = BASH_FIGHTER_ITEM_SET.filter((i) => i.kind === 'explosive');
  const sim = new Sim(13, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], {
    name: 'Bomb Range',
    platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
    blastMinX: fx.fromInt(-200),
    blastMaxX: fx.fromInt(200),
    blastMinY: fx.fromInt(-120),
    blastMaxY: fx.fromInt(220),
    spawnPoints: [{ x: fx.fromInt(0), y: fx.fromInt(0) }],
  }, { itemSpawnIntervalTicks: 300 }, bombOnly);
  let uses = 0;
  let sinceArmed = -1;
  for (let t = 0; t < 1400 && sinceArmed < 150; t++) {
    const prev = [sim.getItem(0)];
    const holding = prev[0]!.active && prev[0]!.holder === 0;
    sim.advance([makeInputFrame(holding ? BUTTON_ATTACK : 0, 0, 0), makeInputFrame(0, fx.fromInt(1), 0)]);
    const curr = [sim.getItem(0)];
    if (sinceArmed >= 0 || (curr[0]!.active && curr[0]!.fuse > 0)) sinceArmed++;
    uses += detectItemEvents(prev, curr, 1).filter((e) => e.type === 'itemUse').length;
  }
  assert.equal(sinceArmed, 150, 'expected a bomb to be armed and watched past its 90-tick fuse');
  assert.equal(uses, 1);
});

test('detectItemEvents: a bomb that falls out of the arena does not explode', () => {
  const prev = [baseItem({ state: 3, active: true, fuse: 41 })];
  const curr = [baseItem({ state: 3, active: false, fuse: 40 })];
  assert.deepEqual(detectItemEvents(prev, curr, 1), []);
});

// A slot keeps state ARMED after its bomb is gone, so checking the state alone
// repeated the bomb sound on every update until the slot was reused.
test('detectItemEvents: one real bomb gives exactly one use event', () => {
  const bombOnly = BASH_FIGHTER_ITEM_SET.filter((i) => i.kind === 'explosive');
  const sim = new Sim(13, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], {
    name: 'Bomb Range',
    platforms: [{ minX: fx.fromInt(-100), maxX: fx.fromInt(100), y: fx.fromInt(0) }],
    blastMinX: fx.fromInt(-200),
    blastMaxX: fx.fromInt(200),
    blastMinY: fx.fromInt(-120),
    blastMaxY: fx.fromInt(220),
    spawnPoints: [{ x: fx.fromInt(0), y: fx.fromInt(0) }],
  }, { itemSpawnIntervalTicks: 300 }, bombOnly);
  let uses = 0;
  let sinceArmed = -1;
  for (let t = 0; t < 1400 && sinceArmed < 150; t++) {
    const prev = [sim.getItem(0)];
    const holding = prev[0]!.active && prev[0]!.holder === 0;
    sim.advance([makeInputFrame(holding ? BUTTON_ATTACK : 0, 0, 0), makeInputFrame(0, fx.fromInt(1), 0)]);
    const curr = [sim.getItem(0)];
    if (sinceArmed >= 0 || (curr[0]!.active && curr[0]!.fuse > 0)) sinceArmed++;
    uses += detectItemEvents(prev, curr, 1).filter((e) => e.type === 'itemUse').length;
  }
  assert.equal(sinceArmed, 150, 'expected a bomb to be armed and watched past its 90-tick fuse');
  assert.equal(uses, 1);
});

test('detectItemEvents: a bomb that falls out of the arena does not explode', () => {
  const prev = [baseItem({ state: 3, active: true, fuse: 41 })];
  const curr = [baseItem({ state: 3, active: false, fuse: 40 })];
  assert.deepEqual(detectItemEvents(prev, curr, 1), []);
});

test('detectFighterEvents: a rising koCount fires a knockout for that fighter', () => {
  const prev = [baseFighter({ koCount: 1 }), baseFighter({})];
  const curr = [baseFighter({ koCount: 2 }), baseFighter({})];
  assert.deepEqual(detectFighterEvents(prev, curr, 2), [{ type: 'knockout', fighterIndex: 0 }]);
});

// Playtester report 2026-12-14: a loud, repetitive sound played continuously after a fighter was
// knocked off the map. Ring chip damage (0.12% per tick outside the boundary) raises percent on
// every tick a fighter spends out there, and a percent rise used to be read as a landed hit, so
// one fighter flying out through the ring fired a hit sound on every tick (local) or every
// snapshot (online) until it died.
test('detectFighterEvents: ring chip damage alone is not a hit', () => {
  const prev = [baseFighter({ percent: fx.fromFloat(40), hitstun: 20, inRingDanger: true, lastAttacker: 1 })];
  const curr = [baseFighter({ percent: fx.fromFloat(40.36), hitstun: 17, inRingDanger: true, lastAttacker: 1 })];
  assert.equal(detectFighterEvents(prev, curr, 1).filter((e) => e.type === 'hit').length, 0);
});

test('detectFighterEvents: the snapshot leaving the ring carries chip damage but is not a hit', () => {
  const prev = [baseFighter({ percent: fx.fromFloat(40), inRingDanger: true })];
  const curr = [baseFighter({ percent: fx.fromFloat(40.24), inRingDanger: false })];
  assert.equal(detectFighterEvents(prev, curr, 1).filter((e) => e.type === 'hit').length, 0);
});

test('detectFighterEvents: a real hit landing inside the ring still counts', () => {
  const prev = [baseFighter({ percent: fx.fromFloat(40), hitstun: 0, inRingDanger: true })];
  const curr = [baseFighter({ percent: fx.fromFloat(48.12), hitstun: 25, velX: fx.fromFloat(10), inRingDanger: true })];
  assert.equal(detectFighterEvents(prev, curr, 1).filter((e) => e.type === 'hit').length, 1);
});

test('detectFighterEvents: a follow-up hit inside the ring with equal hitstun still counts', () => {
  const prev = [baseFighter({ percent: fx.fromFloat(40), hitstun: 20, inRingDanger: true })];
  const curr = [baseFighter({ percent: fx.fromFloat(45.12), hitstun: 20, velX: fx.fromFloat(8), inRingDanger: true })];
  assert.equal(detectFighterEvents(prev, curr, 1).filter((e) => e.type === 'hit').length, 1);
});

test('detectFighterEvents: a follow-up hit inside the ring with shorter hitstun still counts when lastHitTick advances', () => {
  const prev = [baseFighter({ percent: fx.fromFloat(40), hitstun: 30, inRingDanger: true, lastHitTick: 100 })];
  const curr = [baseFighter({ percent: fx.fromFloat(44.12), hitstun: 10, velX: fx.fromFloat(6), inRingDanger: true, lastHitTick: 101 })];
  assert.equal(detectFighterEvents(prev, curr, 1).filter((e) => e.type === 'hit').length, 1);
});

// #341: run real simulated knockouts in all three modes (Last Fighter Standing,
// Stocks, and Timed Brawl) and verify the burst position is the fighter's
// last live position before LIMBO_Y and audio cues only fire once per KO.
test('detectFighterEvents: real simulated knockouts emit pre-limbo burst position in all three modes', () => {
  const koArena = {
    name: 'KO Edge Test',
    platforms: [{ minX: fx.fromInt(-50), maxX: fx.fromInt(50), y: fx.fromInt(0) }],
    blastMinX: fx.fromInt(-70),
    blastMaxX: fx.fromInt(70),
    blastMinY: fx.fromInt(-50),
    blastMaxY: fx.fromInt(120),
    spawnPoints: [{ x: fx.fromInt(22), y: fx.fromInt(0) }, { x: fx.fromInt(36), y: fx.fromInt(0) }],
  };

  for (const [label, settings, expectEliminated] of [
    ['Last Fighter Standing', { winCondition: 'battleRoyale', startingStocks: 1 }, true],
    ['Stocks (non-final life)', { winCondition: 'stocks', startingStocks: 3 }, false],
    ['Timed Brawl', { winCondition: 'timedKO', timeLimitTicks: 3600 }, false],
  ] as const) {
    const sim = new Sim(7, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], koArena, settings);
    let elimPlayCount = 0;
    let koPlayCount = 0;
    const bridge = new EffectsAudioBridge({
      playHit() {},
      playBlock() {},
      playElimination() { elimPlayCount++; },
      playKnockout() { koPlayCount++; },
      playItemSpawn() {},
      playItemPickup() {},
      playItemUse() {},
      playJump() {},
      playFinalTwo() {},
      playVictory() {},
    } as unknown as AudioManager);
    bridge.setContext([PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], 0);

    const bursts: Array<{ worldX: number; worldY: number; limboY: number; eliminated: boolean }> = [];
    for (let t = 0; t < 400 && bursts.length === 0; t++) {
      const prev = [sim.getFighter(0), sim.getFighter(1)];
      sim.advance([
        makeInputFrame(t % 60 === 2 ? BUTTON_SPECIAL : 0, fx.fromInt(1), 0),
        makeInputFrame(t === 2 ? BUTTON_JUMP : 0, fx.fromInt(1), 0),
      ]);
      const curr = [sim.getFighter(0), sim.getFighter(1)];
      const events = detectFighterEvents(prev, curr, 2);
      const { eliminationEffects } = bridge.consume(events, curr);
      if (eliminationEffects.length > 0) {
        assert.equal(eliminationEffects.length, 1, `${label}: expected one burst on KO tick`);
        const elimEv = events.find((e) => e.type === 'eliminated');
        assert.ok(elimEv && elimEv.type === 'eliminated');
        assert.deepEqual(eliminationEffects[0], { worldX: elimEv.worldX, worldY: elimEv.worldY });
        bursts.push({
          worldX: elimEv.worldX,
          worldY: elimEv.worldY,
          limboY: fx.toFloat(curr[1]!.posY),
          eliminated: curr[1]!.eliminated,
        });
      }
    }
    assert.equal(bursts.length, 1, `${label}: expected one elimination burst`);
    assert.equal(bursts[0]!.eliminated, expectEliminated, `${label}: expected eliminated=${expectEliminated}`);
    assert.ok(Math.abs(bursts[0]!.worldY) < 500, `${label}: burst worldY=${bursts[0]!.worldY} is pre-limbo`);
    assert.ok(bursts[0]!.limboY > 1000, `${label}: current snapshot moved to LIMBO_Y (${bursts[0]!.limboY})`);
    assert.equal(elimPlayCount, 1, `${label}: elimination sound played once`);
    assert.equal(koPlayCount, 1, `${label}: knockout sound played once`);
  }
});

test('detectHazardEvents emits hazardImpact only when a rock lands on a surface (velY === 0)', () => {
  const mk = (overrides: Partial<HazardSnapshot>): HazardSnapshot => ({
    active: false,
    posX: fx.fromInt(20),
    posY: fx.fromInt(0),
    velY: 0,
    timer: 500,
    ...overrides,
  });

  const landed = detectHazardEvents(
    [mk({ active: true, posY: fx.fromInt(5), velY: fx.fromFloat(-6) })],
    [mk({ active: false, posY: fx.fromInt(0), velY: 0 })],
    1,
  );
  assert.deepEqual(landed, [{ type: 'hazardImpact', slot: 0, worldX: 20, worldY: 0 }]);

  const pitExit = detectHazardEvents(
    [mk({ active: true, posY: fx.fromInt(-250), velY: fx.fromFloat(-12) })],
    [mk({ active: false, posY: fx.fromInt(-262), velY: fx.fromFloat(-12) })],
    1,
  );
  assert.deepEqual(pitExit, []);
});

test('EffectsAudioBridge turns hazardImpact events into PendingHazardImpactEffect sized from content data', () => {
  assert.equal(BASH_FIGHTER_HAZARD_HALF_WIDTH, fx.toFloat(BASH_FIGHTER_HAZARD.boxWidth) / 2);
  const bridge = new EffectsAudioBridge({} as AudioManager);
  const { hazardImpactEffects } = bridge.consume(
    [{ type: 'hazardImpact', slot: 0, worldX: 15, worldY: 90 }],
    [],
  );
  assert.deepEqual(hazardImpactEffects, [
    { worldX: 15, worldY: 90, halfWidth: BASH_FIGHTER_HAZARD_HALF_WIDTH },
  ]);
});
