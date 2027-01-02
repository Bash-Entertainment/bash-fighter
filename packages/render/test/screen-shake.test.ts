// #228: time-based screen shake with <0.4 threshold, halved peaks (capped at 10px),
// <=250ms duration, and equal duration/amplitude across 60Hz and 120Hz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EffectsLayer, setReducedMotion } from '../src/effects.ts';

function hitInput(strength: number, overrides: Partial<{ landed: boolean; shakeAttenuation: number }> = {}) {
  return {
    x: 100,
    y: 100,
    dirX: 1,
    dirY: 0,
    strength,
    ...overrides,
  };
}

function measureShake(trigger: (effects: EffectsLayer) => void, dtMs: number): {
  peakPx: number;
  durationMs: number;
  frames: Array<{ tMs: number; x: number; y: number; mag: number }>;
} {
  const effects = new EffectsLayer();
  trigger(effects);
  let peakPx = 0;
  let lastNonZeroMs = 0;
  let tMs = 0;
  const frames: Array<{ tMs: number; x: number; y: number; mag: number }> = [];
  for (let i = 0; i < 120; i++) {
    tMs += dtMs;
    const offset = effects.update(dtMs);
    const mag = Math.hypot(offset.x, offset.y);
    frames.push({ tMs, x: offset.x, y: offset.y, mag });
    if (mag > peakPx) peakPx = mag;
    if (mag > 0) lastNonZeroMs = tMs;
  }
  return { peakPx, durationMs: lastNonZeroMs, frames };
}

test('light hits (strength < 0.4) do not shake', () => {
  setReducedMotion(false);
  for (const strength of [0, 0.12, 0.2, 0.39]) {
    const res = measureShake((e) => e.spawnHit(hitInput(strength)), 1000 / 60);
    assert.equal(res.peakPx, 0, `expected no shake for strength ${strength}`);
    assert.equal(res.durationMs, 0);
  }
});

test('peaks are roughly halved, capped at 10px (including stacking), and finish within 250ms', () => {
  setReducedMotion(false);

  const medium = measureShake((e) => e.spawnHit(hitInput(0.5)), 1);
  assert.ok(medium.peakPx > 3.5 && medium.peakPx <= 4.0, `medium peak was ${medium.peakPx}`);
  assert.ok(medium.durationMs > 0 && medium.durationMs <= 250);

  const heavyLanded = measureShake((e) => e.spawnHit(hitInput(1.0, { landed: true })), 1);
  assert.ok(heavyLanded.peakPx > 9.5 && heavyLanded.peakPx <= 10, `heavy peak was ${heavyLanded.peakPx}`);
  assert.ok(heavyLanded.durationMs > 0 && heavyLanded.durationMs <= 250);

  const elimination = measureShake((e) => e.spawnElimination(100, 100, 1), 1);
  assert.ok(elimination.peakPx > 9.0 && elimination.peakPx <= 10, `elim peak was ${elimination.peakPx}`);
  assert.ok(elimination.durationMs > 0 && elimination.durationMs <= 250);

  // Multiple simultaneous heavy hits stack cleanly without exceeding the 10px cap or 250ms budget.
  const stacked = measureShake((e) => {
    for (let i = 0; i < 6; i++) {
      e.spawnHit(hitInput(1.0, { landed: true }));
    }
  }, 1);
  assert.ok(stacked.peakPx <= 10, `stacked peak ${stacked.peakPx} exceeded 10px cap`);
  assert.ok(stacked.durationMs > 0 && stacked.durationMs <= 250, `stacked duration ${stacked.durationMs} exceeded 250ms`);
});

test('60 Hz and 120 Hz follow wall-clock decay with equal shake duration', () => {
  setReducedMotion(false);

  const at60 = measureShake((e) => e.spawnHit(hitInput(1.0, { landed: true })), 1000 / 60);
  const at120 = measureShake((e) => e.spawnHit(hitInput(1.0, { landed: true })), 1000 / 120);

  assert.ok(at60.durationMs > 0 && at60.durationMs <= 250);
  assert.ok(at120.durationMs > 0 && at120.durationMs <= 250);
  assert.ok(
    Math.abs(at60.durationMs - at120.durationMs) <= 1000 / 60,
    `60Hz (${at60.durationMs}ms) vs 120Hz (${at120.durationMs}ms) diverged beyond 1 frame`,
  );

  // At matching wall-clock timestamps (every 2nd 120Hz step = every 60Hz step), offset matches.
  for (let i = 0; i < 12; i++) {
    const f60 = at60.frames[i]!;
    const f120 = at120.frames[i * 2 + 1]!;
    assert.ok(Math.abs(f60.x - f120.x) < 1e-6, `x mismatch at frame ${i}: ${f60.x} vs ${f120.x}`);
    assert.ok(Math.abs(f60.y - f120.y) < 1e-6, `y mismatch at frame ${i}: ${f60.y} vs ${f120.y}`);
  }
});

test('reduce screen shake disables shake and shakeAttenuation scales it', (t) => {
  setReducedMotion(false);
  t.after(() => setReducedMotion(false));

  const halfAtten = measureShake((e) => e.spawnHit(hitInput(1.0, { shakeAttenuation: 0.5 })), 1);
  const fullAtten = measureShake((e) => e.spawnHit(hitInput(1.0, { shakeAttenuation: 1 })), 1);
  const zeroAtten = measureShake((e) => e.spawnHit(hitInput(1.0, { shakeAttenuation: 0 })), 1);

  assert.equal(zeroAtten.peakPx, 0);
  assert.ok(halfAtten.peakPx > 0 && halfAtten.peakPx < fullAtten.peakPx);
  assert.ok(Math.abs(halfAtten.peakPx / fullAtten.peakPx - 0.5) < 0.05);

  setReducedMotion(true);
  const reduced = measureShake((e) => {
    e.spawnHit(hitInput(1.0, { landed: true }));
    e.spawnElimination(100, 100, 1);
  }, 1);
  assert.equal(reduced.peakPx, 0);
  assert.equal(reduced.durationMs, 0);
});
