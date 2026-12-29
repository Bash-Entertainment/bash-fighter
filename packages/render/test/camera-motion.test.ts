// CI guard for #135: fail if the in-match camera starts jerking again.
// Runs packages/render/src/camera-motion.ts -- the same measurement
// scripts/camera-motion-metrics.mjs prints -- over every stage (20 EASY
// bots, real computeCamera + matchCameraConfig) and checks the ALL-stage
// averages against ceilings with headroom over today's numbers.
//
// Averaged over several sets of matches, because one set says little: across
// 20 sets of unchanged code, ALL jerks/min ranged from 1.3 to 5.6. The averages
// over 20 sets are 3 to 4 jerks/min and a zoomMean of 0.085.
//
// On failure the message carries the full per-stage table, so a regression
// shows which stage moved without re-running the script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureCameraMotion, formatCameraMotionTable } from '../src/camera-motion.ts';
import { resetCameraSmoothing, setCameraReducedMotion } from '../src/camera.ts';
import { assignServerCharacters } from '../../../scripts/lib/bot-character-assignment.mjs';

const SECONDS = 60;
const SEED_BASES = [9100, 9200, 9300, 9400];
const MAX_JERKS_PER_MIN = 6;
const MAX_ZOOM_MEAN = 0.11;

test('camera motion across every stage stays under the jerk and zoom ceilings (4 x 60 s, 20 EASY bots)', () => {
  // Other render tests share this process (--test-isolation=none) and
  // flip the camera's module-level reduced-motion flag; measure the
  // default, full-motion camera regardless of test order.
  setCameraReducedMotion(false);
  let results;
  try {
    results = SEED_BASES.map((seedBase) =>
      measureCameraMotion({ seconds: SECONDS, seedBase, assignCharacters: assignServerCharacters }));
  } finally {
    resetCameraSmoothing();
  }
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const jerksPerMin = mean(results.map((r) => r.all.jerksPerMin));
  const zoomMean = mean(results.map((r) => r.all.zoomMean));
  const tables = results.map((r) => `\n${formatCameraMotionTable(r)}\n`).join('');
  assert.ok(jerksPerMin < MAX_JERKS_PER_MIN, `ALL jerks/min ${jerksPerMin.toFixed(2)} is not < ${MAX_JERKS_PER_MIN}${tables}`);
  assert.ok(zoomMean < MAX_ZOOM_MEAN, `ALL zoomMean ${zoomMean.toFixed(4)} is not < ${MAX_ZOOM_MEAN}${tables}`);
});
