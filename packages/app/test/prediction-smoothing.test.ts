import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FighterStateId } from '@bash-fighter/sim';
import {
  PredictionSmoother,
  CORRECTION_DECAY_TAU_MS,
  CORRECTION_SNAP_DISTANCE,
  lifeChanged,
} from '../src/prediction-smoothing.ts';

test('a reconcile correction does not move the drawn fighter at the moment it lands', () => {
  const smoother = new PredictionSmoother();
  smoother.onReconcile({ x: 10, y: 0 }, { x: 4, y: 2 });
  assert.deepEqual(smoother.apply({ x: 4, y: 2 }, 0), { x: 10, y: 0 });
});

test('the correction eases out exponentially and is almost gone after three time constants', () => {
  const smoother = new PredictionSmoother();
  smoother.onReconcile({ x: 10, y: 0 }, { x: 0, y: 0 });
  const afterOneTau = smoother.apply({ x: 0, y: 0 }, CORRECTION_DECAY_TAU_MS);
  assert.ok(Math.abs(afterOneTau.x - 10 * Math.exp(-1)) < 1e-9);
  const later = smoother.apply({ x: 0, y: 0 }, 2 * CORRECTION_DECAY_TAU_MS);
  assert.ok(later.x > 0 && later.x < 0.6, `expected <6% left after 3 tau, got ${later.x}`);
});

test('decay is frame-rate independent', () => {
  const at60 = new PredictionSmoother();
  const at144 = new PredictionSmoother();
  at60.onReconcile({ x: 8, y: -8 }, { x: 0, y: 0 });
  at144.onReconcile({ x: 8, y: -8 }, { x: 0, y: 0 });
  let a = { x: 0, y: 0 };
  let b = { x: 0, y: 0 };
  for (let i = 0; i < 6; i++) a = at60.apply({ x: 0, y: 0 }, 100 / 6);
  for (let i = 0; i < 15; i++) b = at144.apply({ x: 0, y: 0 }, 100 / 15);
  assert.ok(Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9);
});

test('back-to-back corrections accumulate instead of jumping', () => {
  const smoother = new PredictionSmoother();
  smoother.onReconcile({ x: 0, y: 0 }, { x: 3, y: 0 });
  const drawn = smoother.apply({ x: 3, y: 0 }, 10);
  // Second reconcile: prediction moves again; drawn position must stay put.
  smoother.onReconcile({ x: 3, y: 0 }, { x: 6, y: 0 });
  assert.ok(Math.abs(smoother.apply({ x: 6, y: 0 }, 0).x - drawn.x) < 1e-9);
});

test('a teleport-sized correction snaps immediately', () => {
  const smoother = new PredictionSmoother();
  smoother.onReconcile({ x: 0, y: 0 }, { x: CORRECTION_SNAP_DISTANCE + 1, y: 0 });
  assert.deepEqual(smoother.apply({ x: CORRECTION_SNAP_DISTANCE + 1, y: 0 }, 0), { x: CORRECTION_SNAP_DISTANCE + 1, y: 0 });
});

test('reset clears any pending offset', () => {
  const smoother = new PredictionSmoother();
  smoother.onReconcile({ x: 5, y: 5 }, { x: 0, y: 0 });
  smoother.reset();
  assert.deepEqual(smoother.apply({ x: 1, y: 2 }, 0), { x: 1, y: 2 });
});

test('a longer time constant keeps more of the correction', () => {
  const fast = new PredictionSmoother(33);
  const slow = new PredictionSmoother(100);
  fast.onReconcile({ x: 10, y: 0 }, { x: 0, y: 0 });
  slow.onReconcile({ x: 10, y: 0 }, { x: 0, y: 0 });
  assert.ok(slow.apply({ x: 0, y: 0 }, 50).x > fast.apply({ x: 0, y: 0 }, 50).x);
});

test('accumulated small corrections are clamped to the snap distance, not dropped', () => {
  const smoother = new PredictionSmoother();
  const step = CORRECTION_SNAP_DISTANCE * 0.6;
  smoother.onReconcile({ x: 0, y: 0 }, { x: -step, y: 0 });
  smoother.onReconcile({ x: -step, y: 0 }, { x: -2 * step, y: 0 });
  // Offset would be 1.2x the snap distance; it is kept at exactly 1x.
  const drawn = smoother.apply({ x: -2 * step, y: 0 }, 0);
  assert.ok(Math.abs(drawn.x - (-2 * step + CORRECTION_SNAP_DISTANCE)) < 1e-9);
});

test('non-finite input never poisons the offset', () => {
  const smoother = new PredictionSmoother();
  smoother.onReconcile({ x: 10, y: 0 }, { x: 0, y: 0 });
  smoother.onReconcile({ x: Number.NaN, y: 0 }, { x: 0, y: 0 });
  smoother.onReconcile({ x: 0, y: 0 }, { x: Number.POSITIVE_INFINITY, y: 0 });
  assert.deepEqual(smoother.apply({ x: 0, y: 0 }, Number.NaN), { x: 10, y: 0 });
  assert.deepEqual(smoother.apply({ x: 0, y: 0 }, Number.POSITIVE_INFINITY), { x: 10, y: 0 });
});

test('a knockout, respawn or elimination counts as a new life', () => {
  const alive = { eliminated: false, stocks: 3, deathCount: 0, state: FighterStateId.RUN };
  assert.equal(lifeChanged(alive, { ...alive, state: FighterStateId.JUMP }), false);
  assert.equal(lifeChanged(alive, { ...alive, stocks: 2, deathCount: 1 }), true);
  assert.equal(lifeChanged({ ...alive, state: FighterStateId.RESPAWN }, alive), true);
  assert.equal(lifeChanged(alive, { ...alive, eliminated: true, state: FighterStateId.DEAD }), true);
});
