import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixed as fx, type FighterSnapshot } from '@bash-fighter/sim';
import { snapshotToRenderFighter } from '../src/net/snapshot-to-render.ts';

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
