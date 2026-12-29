// #370: falling debris ground markers track the first surface below the rock
// (or hide over a pit), drawn rock matches boxWidth, and surface landings
// spawn a small impact drawing that clears cleanly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Container } from 'pixi.js';
import { BASH_FIGHTER_HAZARD, BASH_FIGHTER_HAZARD_HALF_WIDTH } from '@bash-fighter/content';
import { fixed as fx } from '@bash-fighter/sim';
import { EffectsLayer, HazardSprite, findHazardSurfaceY, setReducedMotion, type StageBounds } from '../src/index.ts';

const UNDERCROFT_LIKE: StageBounds = {
  platforms: [
    { minX: -560, maxX: -80, y: 0 },
    { minX: 80, maxX: 560, y: 0 },
    { minX: -60, maxX: 60, y: 90, kind: 'pass-through' },
  ],
  blastMinX: -640,
  blastMaxX: 640,
  blastMinY: -260,
  blastMaxY: 480,
};

test('findHazardSurfaceY picks the first surface at or below (x, y) and null over a pit', () => {
  assert.equal(findHazardSurfaceY(UNDERCROFT_LIKE, 0, 200), 90, 'above high bridge -> bridge top');
  assert.equal(findHazardSurfaceY(UNDERCROFT_LIKE, 200, 200), 0, 'above right main ground -> y=0');
  assert.equal(findHazardSurfaceY(UNDERCROFT_LIKE, 70, 200), null, 'over gap between bridge and slab -> null');
  assert.equal(findHazardSurfaceY(UNDERCROFT_LIKE, 0, 50), null, 'below bridge in chasm -> null');
});

test('HazardSprite hides its ground marker when groundY is null and draws it at groundY over a surface', () => {
  const sprite = new HazardSprite();

  // Warning phase (posY=140, reference=90 -> height=50 > 40):
  // Over a surface at y=90, the marker sits at local +50 below the dot.
  sprite.draw({ posX: 0, posY: 140, groundY: 90, warningReferenceY: 0, halfWidth: BASH_FIGHTER_HAZARD_HALF_WIDTH });
  const overBridgeBounds = sprite.root.getLocalBounds();
  assert.ok(overBridgeBounds.maxY >= 50, `expected ground marker near dy=50, got maxY=${overBridgeBounds.maxY}`);

  // Over a pit at posY=140, only the 3px approaching dot is drawn.
  sprite.draw({ posX: 70, posY: 140, groundY: null, warningReferenceY: 0, halfWidth: BASH_FIGHTER_HAZARD_HALF_WIDTH });
  const overPitBounds = sprite.root.getLocalBounds();
  assert.ok(overPitBounds.maxY <= 5, `expected no ground marker over pit, got maxY=${overPitBounds.maxY}`);
});

test('drawn rock and ground marker width match BASH_FIGHTER_HAZARD.boxWidth', () => {
  const sprite = new HazardSprite();
  sprite.draw({ posX: 0, posY: 10, groundY: 0, warningReferenceY: 0, halfWidth: BASH_FIGHTER_HAZARD_HALF_WIDTH });
  const bounds = sprite.root.getLocalBounds();
  const simWidth = fx.toFloat(BASH_FIGHTER_HAZARD.boxWidth);
  assert.ok(Math.abs(bounds.width - simWidth) <= 3, `drawn rock width ${bounds.width} should match sim boxWidth ${simWidth}`);
});

test('spawnHazardImpact draws a small debris puff and clears within 250ms', () => {
  setReducedMotion(false);
  const effects = new EffectsLayer();
  const particleLayer = effects.root.children[1] as Container;
  const popLayer = effects.root.children[2] as Container;

  effects.spawnHazardImpact(100, 80, BASH_FIGHTER_HAZARD_HALF_WIDTH * 2);
  assert.equal(popLayer.children.length, 1);
  assert.ok(particleLayer.children.length > 0);

  effects.update(250);
  assert.deepEqual({ particles: particleLayer.children.length, pops: popLayer.children.length }, { particles: 0, pops: 0 });
});

test('spawnHazardImpact under reduced motion keeps outline only and no particles', (t) => {
  setReducedMotion(true);
  t.after(() => setReducedMotion(false));
  const effects = new EffectsLayer();
  const particleLayer = effects.root.children[1] as Container;
  const popLayer = effects.root.children[2] as Container;

  effects.spawnHazardImpact(100, 80, BASH_FIGHTER_HAZARD_HALF_WIDTH * 2);
  assert.deepEqual({ particles: particleLayer.children.length, pops: popLayer.children.length }, { particles: 0, pops: 1 });

  effects.update(250);
  assert.deepEqual({ particles: particleLayer.children.length, pops: popLayer.children.length }, { particles: 0, pops: 0 });
});

test('warning marker pulse matches after one second at 60Hz and 120Hz', () => {
  function markerAlphaAfterOneSecond(fps: number): number {
    const sprite = new HazardSprite();
    for (let frame = 0; frame < fps; frame++) {
      sprite.draw({ posX: 0, posY: 140, groundY: 0, halfWidth: BASH_FIGHTER_HAZARD_HALF_WIDTH }, 1000 / fps);
    }
    const marker = sprite.root.context.instructions[0] as unknown as { data: { style: { alpha: number } } };
    return marker.data.style.alpha;
  }

  assert.ok(Math.abs(markerAlphaAfterOneSecond(60) - markerAlphaAfterOneSecond(120)) < 1e-9);
});
