// Regression test for #299: when fit-everyone framing is kept and the local
// fighter sits right near the horizontal edge of the view (center inside, body
// extending past the edge), the camera must shift sideways just enough to keep
// the fighter's full body (~16 world units either side) on screen, without
// changing zoom or affecting spectating.
import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCamera,
  computeFitEveryoneCamera,
  computeRawCamera,
  resetCameraSmoothing,
  setCameraReducedMotion,
  worldToScreen,
} from '../src/camera.ts';
import { matchCameraConfig, type FramingStageBounds } from '../src/framing.ts';

const LOCAL_HALF_BODY = 16;

const stage: FramingStageBounds = {
  platforms: [{ minX: -480, maxX: 480, y: 0 }],
  blastMinX: -620,
  blastMaxX: 620,
  blastMinY: -260,
  blastMaxY: 520,
};

beforeEach(() => {
  resetCameraSmoothing();
  setCameraReducedMotion(false);
});

function packWithLocalAtEdge(localX: number): { x: number; y: number }[] {
  const pack: { x: number; y: number }[] = [];
  for (let i = 0; i < 19; i++) {
    const t = i / 18;
    pack.push({ x: -400 + t * 900, y: 0 });
  }
  pack.push({ x: localX, y: 0 });
  return pack;
}

test('local fighter near the right edge of a 20-fighter pack keeps its full body inside the 1080x720 view (#299)', () => {
  const positions = packWithLocalAtEdge(550);
  const local = positions[positions.length - 1]!;
  const span = Math.max(...positions.map((p) => p.x)) - Math.min(...positions.map((p) => p.x)) + 40;
  const cfg = matchCameraConfig(stage, 1080, 720, positions.length, span);
  const fit = computeFitEveryoneCamera(positions, cfg);

  const cam = computeRawCamera(positions, cfg, local);
  assert.equal(cam.scale, fit.scale, 'zoom must stay at the fit-everyone scale');
  assert.ok(!cam.minSizeFollow, 'must stay in fit-everyone mode, not switch to full follow');

  const leftEdge = worldToScreen(local.x - LOCAL_HALF_BODY, local.y, cam, 1080, 720).x;
  const rightEdge = worldToScreen(local.x + LOCAL_HALF_BODY, local.y, cam, 1080, 720).x;
  assert.ok(leftEdge >= -1e-6, `left body edge cropped: ${leftEdge}`);
  assert.ok(rightEdge <= 1080 + 1e-6, `right body edge cropped: ${rightEdge}`);

  resetCameraSmoothing();
  const damped = computeCamera(positions, cfg, 1000 / 60, local);
  assert.ok(
    worldToScreen(local.x + LOCAL_HALF_BODY, local.y, damped, 1080, 720).x <= 1080 + 1e-6,
    'initial computeCamera frame must also keep full local body inside',
  );
});

test('local fighter near the left edge of a 20-fighter pack keeps its full body inside the 1080x720 view (#299)', () => {
  const positions: { x: number; y: number }[] = [{ x: -550, y: 0 }];
  for (let i = 0; i < 19; i++) {
    const t = i / 18;
    positions.push({ x: -500 + t * 900, y: 0 });
  }
  const local = positions[0]!;
  const span = Math.max(...positions.map((p) => p.x)) - Math.min(...positions.map((p) => p.x)) + 40;
  const cfg = matchCameraConfig(stage, 1080, 720, positions.length, span);
  const fit = computeFitEveryoneCamera(positions, cfg);

  const cam = computeRawCamera(positions, cfg, local);
  assert.equal(cam.scale, fit.scale);
  assert.ok(!cam.minSizeFollow);

  const leftEdge = worldToScreen(local.x - LOCAL_HALF_BODY, local.y, cam, 1080, 720).x;
  const rightEdge = worldToScreen(local.x + LOCAL_HALF_BODY, local.y, cam, 1080, 720).x;
  assert.ok(leftEdge >= -1e-6, `left body edge cropped: ${leftEdge}`);
  assert.ok(rightEdge <= 1080 + 1e-6, `right body edge cropped: ${rightEdge}`);
});

test('spectating (no local fighter) is unchanged on the same pack (#299)', () => {
  const positions = packWithLocalAtEdge(550);
  const span = Math.max(...positions.map((p) => p.x)) - Math.min(...positions.map((p) => p.x)) + 40;
  const cfg = matchCameraConfig(stage, 1080, 720, positions.length, span);
  const fit = computeFitEveryoneCamera(positions, cfg);
  const spectating = computeRawCamera(positions, cfg, null);
  assert.deepEqual(spectating, fit);
});

test('a local fighter whose center leaves the fit-everyone view still uses minSizeFollow (#299)', () => {
  const cfg = matchCameraConfig(stage, 390, 844, 2);
  const local = { x: 500, y: 0 };
  const cam = computeRawCamera([local, { x: -500, y: 0 }], cfg, local);
  assert.equal(cam.minSizeFollow, true);
});
