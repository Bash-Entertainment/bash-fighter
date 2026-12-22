import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  PredictionCorrectionTracker,
  InputAckRttTracker,
  PREDICTION_CORRECTION_MEDIUM_UNITS,
  MAX_PENDING_INPUT_SENDS,
} from '../src/prediction-telemetry.ts';

test('only corrections above the medium threshold are counted; max tracks every correction', () => {
  const tracker = new PredictionCorrectionTracker();
  for (const d of [0, 0.4, PREDICTION_CORRECTION_MEDIUM_UNITS, 7.26, 42.04, Number.NaN]) tracker.record(d);
  assert.equal(tracker.getCount(), 2);
  assert.equal(tracker.getMaxUnits(), 42);
});

test('a session with no corrections reports zero, not a missing value', () => {
  const tracker = new PredictionCorrectionTracker();
  assert.equal(tracker.getCount(), 0);
  assert.equal(tracker.getMaxUnits(), 0);
});

test('input ack round trip is measured from send to the acking snapshot', () => {
  const rtt = new InputAckRttTracker();
  assert.equal(rtt.getMedianMs(), null);
  rtt.onInputSent(1, 1000);
  rtt.onInputSent(2, 1016);
  rtt.onInputSent(3, 1033);
  rtt.onSnapshotAck(2, 1116); // 100ms for tick 2; tick 1 is acked implicitly, no sample
  rtt.onSnapshotAck(2, 1166); // duplicate ack of an already-acked tick: no second sample
  rtt.onSnapshotAck(3, 1153); // 120ms
  rtt.onInputSent(4, 1050);
  rtt.onSnapshotAck(4, 1190); // 140ms
  assert.equal(rtt.getMedianMs(), 120);
});

test('unacknowledged sends are capped, dropping the oldest first', () => {
  const tracker = new InputAckRttTracker();
  const sends = MAX_PENDING_INPUT_SENDS + 44;
  for (let tick = 0; tick < sends; tick++) tracker.onInputSent(tick, tick * 10);
  const oldestKept = sends - MAX_PENDING_INPUT_SENDS;
  tracker.onSnapshotAck(oldestKept - 1, 100_000);
  assert.equal(tracker.getMedianMs(), null, 'a dropped send yields no sample');
  tracker.onSnapshotAck(oldestKept, 100_000);
  assert.equal(tracker.getMedianMs(), 100_000 - oldestKept * 10);
});
