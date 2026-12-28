// Local versus: both people must stay in view wherever they stand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_ARENAS } from '@bash-fighter/content';
import { arenaDataToStageBounds } from '../src/arena-adapter.ts';
import { computeCamera, resetCameraSmoothing } from '../src/camera.ts';
import { isSharedScreen, matchCameraConfig, sharedScreenCameraConfig } from '../src/framing.ts';

test('a screen is shared only when it carries more than one local player', () => {
  assert.equal(isSharedScreen(undefined), false);
  assert.equal(isSharedScreen({ 0: 'YOU' }), false);
  assert.equal(isSharedScreen({ 0: 'P1', 1: 'P2' }), true);
});

for (const { id, arena } of ALL_ARENAS) {
  for (const [vw, vh] of [[1280, 720], [844, 400], [390, 844]] as const) {
    test(`${id} at ${vw}x${vh}: two players on opposite edges are both in view`, () => {
      const stage = arenaDataToStageBounds(arena);
      const left = stage.platforms.reduce((a, b) => (b.minX < a.minX ? b : a));
      const right = stage.platforms.reduce((a, b) => (b.maxX > a.maxX ? b : a));
      // P2 waits on the right edge while P1 walks from beside them to the left edge.
      resetCameraSmoothing();
      for (let x = right.maxX - 40; x >= left.minX; x -= 4) {
        const players = [{ x, y: left.y }, { x: right.maxX, y: right.y }];
        const config = matchCameraConfig(stage, vw, vh, 2, right.maxX - x + 40);
        const cam = computeCamera(players, sharedScreenCameraConfig(config), 1000 / 60, null);
        for (const p of players) {
          assert.ok(Math.abs(p.x - cam.centerX) * cam.scale <= vw / 2, `P1 at ${x}: x ${p.x} is out of view`);
          assert.ok(Math.abs(p.y - cam.centerY) * cam.scale <= vh / 2, `P1 at ${x}: y ${p.y} is out of view`);
        }
      }
    });
  }
}
