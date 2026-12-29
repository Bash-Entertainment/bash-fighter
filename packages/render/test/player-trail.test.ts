import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setReducedMotion } from '../src/effects.ts';
import { PlayerTrail } from '../src/player-trail.ts';

const CAM = { centerX: 0, centerY: 0, scale: 1.6 };
const FRAME_MS = 1000 / 60;

/** A trail behind a fighter that has just run right for half a second. */
function running(): { trail: PlayerTrail; step: (x: number) => void } {
  const trail = new PlayerTrail();
  trail.setColour(0xe8703c);
  const step = (x: number): void => trail.update(x, 0, FRAME_MS, CAM, 1280, 720);
  for (let frame = 0; frame <= 30; frame++) step(frame * 0.27 * FRAME_MS);
  return { trail, step };
}

test('a moving fighter leaves a trail and a standing one does not', () => {
  const { trail, step } = running();
  assert.ok(trail.liveCount > 0);
  for (let frame = 0; frame < 30; frame++) step(30 * 0.27 * FRAME_MS);
  assert.equal(trail.liveCount, 0);
});

test('a respawn or teleport clears the trail', () => {
  const { trail, step } = running();
  step(-600);
  assert.equal(trail.liveCount, 0);
});

test('reduced motion turns the trail off', (t) => {
  t.after(() => setReducedMotion(false));
  setReducedMotion(true);
  assert.equal(running().trail.liveCount, 0);
});
