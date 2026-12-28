// A local fighter knocked past the side of the stage must be brought back
// into view, even beyond the blast rect, without the camera jerking.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { computeCamera, resetCameraSmoothing, worldToScreen } from '../src/camera.ts';
import { matchCameraConfig, type FramingStageBounds } from '../src/framing.ts';

const stage: FramingStageBounds = {
  platforms: [{ minX: -480, maxX: 480, y: 0 }],
  blastMinX: -620,
  blastMaxX: 620,
  blastMinY: -260,
  blastMaxY: 520,
};
const crowd = [-300, -150, 0, 150, 300].map((x) => ({ x, y: 0 }));
const DT = 1000 / 60;

beforeEach(() => resetCameraSmoothing());

for (const [viewWidth, viewHeight] of [[1280, 720], [390, 844]] as const) {
  for (const side of [-1, 1]) {
    test(`${viewWidth}x${viewHeight}, side ${side}: an off-stage local fighter is held in view`, () => {
      const local = { x: 0, y: 40 };
      const frame = () => {
        const positions = [local, ...crowd];
        return computeCamera(positions, matchCameraConfig(stage, viewWidth, viewHeight, positions.length), DT, local);
      };
      let previous = frame();
      for (let i = 0; i < 180; i++) previous = frame();
      for (let i = 1; i <= 90; i++) {
        local.x = side * Math.min(690, i * 25);
        const cam = frame();
        if (Math.abs(local.x) > 480) {
          const pan = Math.hypot(cam.centerX - previous.centerX, cam.centerY - previous.centerY) * cam.scale * 60;
          assert.ok(pan <= 1000, `panned at ${pan.toFixed(0)} px/s on frame ${i}`);
        }
        if (i > 60) {
          const s = worldToScreen(local.x, local.y, cam, viewWidth, viewHeight);
          assert.ok(s.x >= 0 && s.x <= viewWidth, `off screen at x=${s.x.toFixed(0)} on frame ${i}`);
        }
        previous = cam;
      }
    });
  }
}
