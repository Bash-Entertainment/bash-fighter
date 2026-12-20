// The local fighter must stay on screen on a phone-sized view with two
// fighters, including while it is thrown across the arena.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { computeCamera, resetCameraSmoothing, worldToScreen } from '../src/camera.ts';
import { matchCameraConfig, type FramingStageBounds } from '../src/framing.ts';

const stage: FramingStageBounds = {
  platforms: [{ minX: -480, maxX: 480, y: 0 }],
  blastMinX: -900,
  blastMaxX: 900,
  blastMinY: -500,
  blastMaxY: 700,
};

beforeEach(() => resetCameraSmoothing());

for (const speed of [150, 300]) {
  test(`local fighter stays on a 390x844 screen moving at ${speed} u/s with a far opponent`, () => {
    const cfg = matchCameraConfig(stage, 390, 844, 2, undefined, undefined);
    const dt = 1000 / 60;
    let x = -300;
    let dir = 1;
    let worst = 0;
    for (let i = 0; i < 600; i++) {
      x += (dir * speed * dt) / 1000;
      if (x > 800) dir = -1;
      if (x < -800) dir = 1;
      const local = { x, y: 0 };
      const cam = computeCamera([local, { x: -x, y: 0 }], cfg, dt, local);
      const s = worldToScreen(local.x, local.y, cam, 390, 844);
      worst = Math.max(worst, Math.abs(s.x - 195) - 195);
    }
    assert.ok(worst <= 8, `local fighter left the screen by ${worst.toFixed(1)}px`);
  });
}
