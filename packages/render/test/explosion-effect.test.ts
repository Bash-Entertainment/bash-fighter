// #315: a bomb going off draws a short burst at the blast's real size.
// Reduced motion keeps a fading outline and drops sparks and shake.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Container } from 'pixi.js';
import { EffectsLayer, EXPLOSION_HALF_WORLD, setReducedMotion } from '../src/effects.ts';

function layerCounts(effects: EffectsLayer): { particles: number; pops: number } {
  const particleLayer = effects.root.children[1] as Container;
  const popLayer = effects.root.children[2] as Container;
  return { particles: particleLayer.children.length, pops: popLayer.children.length };
}

test('explosion half-extent matches the 40x40 blast', () => {
  assert.equal(EXPLOSION_HALF_WORLD * 2, 40);
});

test('spawnExplosion draws a burst and shakes, then clears under 300ms', () => {
  setReducedMotion(false);
  const effects = new EffectsLayer();
  effects.spawnExplosion(100, 80, EXPLOSION_HALF_WORLD * 1.6, 1);

  const live = layerCounts(effects);
  assert.equal(live.pops, 1);
  assert.ok(live.particles > 0, 'burst has sparks');

  // Shake decays fast, so sample the first few ms.
  let shook = false;
  for (let i = 0; i < 5; i++) {
    const shake = effects.update(1);
    if (shake.x !== 0 || shake.y !== 0) shook = true;
  }
  assert.ok(shook, 'explosion shakes');

  effects.update(300);
  assert.deepEqual(layerCounts(effects), { particles: 0, pops: 0 });
});

test('reduced motion: fading outline only, no sparks, no shake', (t) => {
  setReducedMotion(true);
  t.after(() => setReducedMotion(false));
  const effects = new EffectsLayer();
  effects.spawnExplosion(100, 80, EXPLOSION_HALF_WORLD * 1.6, 1);

  assert.deepEqual(layerCounts(effects), { particles: 0, pops: 1 });
  assert.deepEqual(effects.update(16), { x: 0, y: 0 });

  effects.update(300);
  assert.deepEqual(layerCounts(effects), { particles: 0, pops: 0 });
});
