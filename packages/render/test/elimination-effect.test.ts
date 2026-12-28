// #341: elimination burst spawns ring + sparks + shake, clamps off-screen
// blast exits into the visible viewport, and respects reduced motion.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Container } from 'pixi.js';
import {
  EffectsLayer,
  ELIMINATION_EDGE_MARGIN_PX,
  clampToViewport,
  setReducedMotion,
} from '../src/effects.ts';

function layerCounts(effects: EffectsLayer): { particles: number; pops: number } {
  const particleLayer = effects.root.children[1] as Container;
  const popLayer = effects.root.children[2] as Container;
  return { particles: particleLayer.children.length, pops: popLayer.children.length };
}

test('clampToViewport keeps on-screen coordinates and pulls off-screen KOs inside', () => {
  assert.deepEqual(clampToViewport(400, 300, 1280, 720), { x: 400, y: 300 });
  assert.deepEqual(clampToViewport(-60, 1400, 1280, 720), {
    x: ELIMINATION_EDGE_MARGIN_PX,
    y: 720 - ELIMINATION_EDGE_MARGIN_PX,
  });
  assert.deepEqual(clampToViewport(1450, -30, 1280, 720), {
    x: 1280 - ELIMINATION_EDGE_MARGIN_PX,
    y: ELIMINATION_EDGE_MARGIN_PX,
  });
});

test('spawnElimination draws burst + sparks + shake, then clears', () => {
  setReducedMotion(false);
  const effects = new EffectsLayer();
  effects.spawnElimination(120, 90, 1);

  const live = layerCounts(effects);
  assert.equal(live.pops, 1);
  assert.ok(live.particles > 0, 'knockout burst has sparks');

  let shook = false;
  for (let i = 0; i < 5; i++) {
    const shake = effects.update(1);
    if (shake.x !== 0 || shake.y !== 0) shook = true;
  }
  assert.ok(shook, 'knockout burst shakes');

  effects.update(400);
  assert.deepEqual(layerCounts(effects), { particles: 0, pops: 0 });
});

test('spawnElimination reduced motion: static fading ring, no sparks, no shake', (t) => {
  setReducedMotion(true);
  t.after(() => setReducedMotion(false));
  const effects = new EffectsLayer();
  effects.spawnElimination(120, 90, 1);

  assert.deepEqual(layerCounts(effects), { particles: 0, pops: 1 });
  const popLayer = effects.root.children[2] as Container;
  const ring = popLayer.children[0]!;
  assert.deepEqual(effects.update(16), { x: 0, y: 0 });
  assert.equal(ring.scale.x, 1);

  effects.update(400);
  assert.deepEqual(layerCounts(effects), { particles: 0, pops: 0 });
});
