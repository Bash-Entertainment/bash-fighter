import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixed as fx, FighterStateId, type FighterSnapshot } from '@bash-fighter/sim';
import { interpolateFighterSnapshot, snapshotToRenderFighter } from '../src/net/snapshot-to-render.ts';

function makeSnapshot(overrides: Partial<FighterSnapshot> = {}): FighterSnapshot {
  return {
    posX: fx.fromFloat(0),
    posY: fx.fromFloat(0),
    facing: 1,
    state: FighterStateId.IDLE,
    moveId: 0,
    moveFrame: 0,
    percent: fx.fromFloat(0),
    stocks: 3,
    shieldHealth: fx.fromFloat(100),
    hitstun: 0,
    eliminated: false,
    inRingDanger: false,
    ...overrides,
  } as FighterSnapshot;
}

test('snapshotToRenderFighter converts fixed-point positions and preserves render fields', () => {
  const snapshot = {
    posX: fx.fromFloat(12.5),
    posY: fx.fromFloat(-8.25),
    facing: -1,
    state: 3,
    moveId: 2,
    moveFrame: 7,
    percent: fx.fromFloat(45),
    stocks: 2,
    shieldHealth: fx.fromFloat(70),
    hitstun: 4,
    eliminated: true,
    inRingDanger: true,
  } as FighterSnapshot;

  assert.deepEqual(snapshotToRenderFighter(snapshot), {
    x: 12.5,
    y: -8.25,
    facing: -1,
    state: 3,
    moveId: 2,
    moveFrame: 7,
    percent: fx.fromFloat(45),
    stocks: 2,
    shieldHealth: fx.fromFloat(70),
    hitstun: 4,
    eliminated: true,
    inRingDanger: true,
  });
});

test('interpolateFighterSnapshot snaps to curr when coming out of RESPAWN or DEAD', () => {
  const respawnPrev = makeSnapshot({ state: FighterStateId.RESPAWN, posX: fx.fromFloat(-5000), posY: fx.fromFloat(-5000) });
  const deadPrev = makeSnapshot({ state: FighterStateId.DEAD, posX: fx.fromFloat(-5000), posY: fx.fromFloat(-5000) });
  const curr = makeSnapshot({ state: FighterStateId.AIRBORNE, posX: fx.fromFloat(120), posY: fx.fromFloat(-60) });

  for (const prev of [respawnPrev, deadPrev]) {
    const out = interpolateFighterSnapshot(prev, curr, 0.5);
    assert.equal(out.x, 120);
    assert.equal(out.y, -60);
  }
});

test('interpolateFighterSnapshot blends normal active movement', () => {
  const prev = makeSnapshot({ state: FighterStateId.IDLE, posX: fx.fromFloat(10), posY: fx.fromFloat(-20) });
  const curr = makeSnapshot({ state: FighterStateId.RUN, posX: fx.fromFloat(30), posY: fx.fromFloat(-40) });

  const out = interpolateFighterSnapshot(prev, curr, 0.5);
  assert.equal(out.x, 20);
  assert.equal(out.y, -30);
});
