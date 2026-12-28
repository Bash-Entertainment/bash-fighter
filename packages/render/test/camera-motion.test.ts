// CI guard for #135: fail if the in-match camera starts jerking again.
// Runs packages/render/src/camera-motion.ts -- the same measurement
// scripts/camera-motion-metrics.mjs prints -- over every stage (20 EASY
// bots, five seed bases, real computeCamera + matchCameraConfig) and checks the
// ALL-stage averages against ceilings with headroom over today's numbers.
//
// 60 s per stage: a 20 s run is too short to average out single knockouts.
// One seed base is too few as well: jerks/min swings between about 1 and 9
// from seed to seed with the camera untouched, so the average of five is
// what the ceiling applies to.
//
// On failure the message carries the per-stage table for every seed base, so a regression
// shows which stage moved without re-running the script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureCameraMotion, formatCameraMotionTable, type CameraMotionResult } from '../src/camera-motion.ts';
import { resetCameraSmoothing, setCameraReducedMotion } from '../src/camera.ts';
import { assignServerCharacters } from '../../../scripts/lib/bot-character-assignment.mjs';

const SECONDS = 60;
const SEED_BASES = [9100, 9200, 9300, 9400, 9500];
const MAX_JERKS_PER_MIN = 6;
const MAX_ZOOM_MEAN = 0.11;

test('camera motion across every stage stays under the jerk and zoom ceilings (60 s, 20 EASY bots)', () => {
  // Other render tests share this process (--test-isolation=none) and
  // flip the camera's module-level reduced-motion flag; measure the
  // default, full-motion camera regardless of test order.
  setCameraReducedMotion(false);
  const results: CameraMotionResult[] = [];
  try {
    for (const seedBase of SEED_BASES) {
      results.push(measureCameraMotion({ seconds: SECONDS, seedBase, assignCharacters: assignServerCharacters }));
    }
  } finally {
    resetCameraSmoothing();
  }
  const mean = (pick: (r: CameraMotionResult) => number) => results.reduce((sum, r) => sum + pick(r), 0) / results.length;
  const jerksPerMin = mean((r) => r.all.jerksPerMin);
  const zoomMean = mean((r) => r.all.zoomMean);
  const tables = `\n${results.map(formatCameraMotionTable).join('\n')}\n`;
  assert.ok(jerksPerMin < MAX_JERKS_PER_MIN, `ALL jerks/min ${jerksPerMin.toFixed(2)} is not < ${MAX_JERKS_PER_MIN}${tables}`);
  assert.ok(zoomMean < MAX_ZOOM_MEAN, `ALL zoomMean ${zoomMean.toFixed(4)} is not < ${MAX_ZOOM_MEAN}${tables}`);
});
