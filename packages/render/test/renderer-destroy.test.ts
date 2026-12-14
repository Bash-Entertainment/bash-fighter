import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATTLE_ROYALE_20_ARENA } from '@bash-fighter/content';
import { arenaDataToStageBounds } from '../src/arena-adapter.ts';
import { EffectsLayer } from '../src/effects.ts';
import { Renderer, type RenderFrame } from '../src/index.ts';

test('a destroyed effects layer throws the production error when updated', () => {
  // Pins the mechanism behind "Cannot read properties of null (reading
  // 'x')": Pixi nulls a destroyed object's position, and the effects layer
  // still holds the destroyed spark particles.
  const effects = new EffectsLayer();
  effects.spawnHit({ x: 0, y: 0, dirX: 1, dirY: 0, strength: 1, landed: false });
  effects.root.destroy({ children: true });
  assert.throws(() => effects.update(16), /reading 'x'/);
});

test('render() after destroy() draws nothing and does not throw', () => {
  const renderer = new Renderer(arenaDataToStageBounds(BATTLE_ROYALE_20_ARENA));
  // Stands in for a successful init(), which needs a real WebGL context.
  (renderer as unknown as { ready: boolean }).ready = true;
  renderer.destroy();
  assert.doesNotThrow(() => renderer.render({} as RenderFrame));
});
