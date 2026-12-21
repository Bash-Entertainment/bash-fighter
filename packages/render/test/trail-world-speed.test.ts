import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Container } from 'pixi.js';
import { BATTLE_ROYALE_20_ARENA, PLACEHOLDER_CHARACTER } from '@bash-fighter/content';
import { FighterStateId } from '@bash-fighter/sim';
import { arenaDataToStageBounds } from '../src/arena-adapter.ts';
import { EffectsLayer } from '../src/effects.ts';
import { Renderer, type RenderFrame, type RenderFighterState } from '../src/index.ts';

const VIEW = { cam: { centerX: 0, centerY: 0, scale: 1.6 }, viewWidth: 1080, viewHeight: 720 };

function trailCount(effects: EffectsLayer): number {
  const trailLayer = effects.root.children[0] as Container;
  return trailLayer.children.length;
}

/** Moves one hitstunned fighter along +x at a constant world speed for
 * 100ms of render frames at `fps`, and reports whether any trail was drawn. */
function drawsTrail(worldUnitsPerMs: number, fps: number): boolean {
  const effects = new EffectsLayer();
  const dtMs = 1000 / fps;
  const frames = Math.round(fps / 10);
  for (let frame = 0; frame <= frames; frame++) {
    effects.trailFighter(0, worldUnitsPerMs * dtMs * frame, 0, true, dtMs, VIEW);
  }
  return trailCount(effects) > 0;
}

test('same world-space launch speed gives the same trail decision at 30, 60 and 144fps', () => {
  for (const [speed, expected] of [
    [0.2, false],
    [0.4, true],
    [0.8, true],
  ] as const) {
    const decisions = [30, 60, 144].map((fps) => drawsTrail(speed, fps));
    assert.deepEqual(decisions, [expected, expected, expected], `speed ${speed} world units/ms`);
  }
});

function hitstunnedFighterAt(x: number): RenderFighterState {
  return {
    x,
    y: 0,
    facing: 1,
    state: FighterStateId.HITSTUN,
    moveId: -1,
    moveFrame: 0,
    percent: 0,
    stocks: 3,
    shieldHealth: 0,
    hitstun: 30,
  };
}

/** Renders four frames through the real Renderer with a fixed-scale camera
 * override and returns how many trail segments were drawn. */
function renderedTrails(fighterX: (frame: number) => number, cameraX: (frame: number) => number): number {
  const renderer = new Renderer(arenaDataToStageBounds(BATTLE_ROYALE_20_ARENA));
  // Stands in for a successful init(), which needs a real WebGL context.
  (renderer as unknown as { ready: boolean }).ready = true;
  for (let frame = 0; frame < 4; frame++) {
    renderer.render({
      fighters: [hitstunnedFighterAt(fighterX(frame))],
      characters: [PLACEHOLDER_CHARACTER],
      tick: frame,
      hash: '',
      cameraOverride: { centerX: cameraX(frame), centerY: 0, scale: 1.6 },
    } as RenderFrame);
  }
  return trailCount((renderer as unknown as { effects: EffectsLayer }).effects);
}

test('a camera shift alone, with a stationary hitstunned fighter, draws no trail', () => {
  // A camera cut: the view jumps 40 world units (64px at this scale) per
  // frame while the fighter itself never moves.
  assert.equal(
    renderedTrails(
      () => 0,
      (frame) => frame * 40,
    ),
    0,
  );
  // Control: the same 40 units per frame as real fighter motion under a
  // still camera does draw a trail, so the assertion above is not vacuous.
  assert.ok(
    renderedTrails(
      (frame) => frame * 40,
      () => 0,
    ) > 0,
  );
});
