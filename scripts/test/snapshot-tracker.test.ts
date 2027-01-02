// The load tests compare each client's state at the latest tick every
// client saw, because spectator connections get half the snapshot rate and
// so end the match on an earlier tick than live players.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SnapshotTracker, latestCommonTick } from '../lib/snapshot-tracker.mjs';

test('latestCommonTick finds the newest tick every tracker holds', () => {
  const a = new SnapshotTracker();
  const b = new SnapshotTracker();
  a.record(10, 'a10');
  a.record(12, 'a12');
  a.record(14, 'a14');
  b.record(12, 'b12');
  b.record(14, 'b14');
  b.record(16, 'b16');
  assert.equal(latestCommonTick([a, b]), 14);
});

test('latestCommonTick is null when trackers share no tick', () => {
  const a = new SnapshotTracker();
  const b = new SnapshotTracker();
  a.record(10, 'a');
  b.record(11, 'b');
  assert.equal(latestCommonTick([a, b]), null);
});

test('SnapshotTracker drops the oldest ticks past its bound', () => {
  const t = new SnapshotTracker(2);
  t.record(1, 'one');
  t.record(2, 'two');
  t.record(3, 'three');
  assert.equal(t.size, 2);
  assert.equal(t.has(1), false);
  assert.equal(t.get(2), 'two');
  assert.equal(t.get(3), 'three');
});
