// Regression for issue #231: a resume into an in-progress match re-enters
// startMatch(), which rebuilt both Sims but left the snapshot diff baseline
// from before the disconnect in place. handleBinary() then diffed the first
// post-resume snapshot against that seconds-old state (spurious hit/KO
// effects) and measured the multi-second gap as a network hitch.
//
// NetMatch cannot be imported under Node's strip-only loader (browser deps
// use TS parameter properties), so the baseline lifecycle lives in the
// DOM-free reconnect-resync.ts module. The behavioural tests below assert
// the outcomes a player sees; the wiring tests pin that NetMatch actually
// calls the helpers (same source-text convention as the other
// net-match-*.test.ts files).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as resync from '../src/reconnect-resync.ts';
import { NETWORK_HITCH_THRESHOLD_MS } from '../src/session-report.ts';

const netMatchSrc = readFileSync(new URL('../src/net-match.ts', import.meta.url), 'utf8');

function methodBody(signature: string, endSignature: string): string {
  const start = netMatchSrc.indexOf(signature);
  assert.ok(start >= 0, `missing ${signature}`);
  const end = netMatchSrc.indexOf(endSignature, start);
  assert.ok(end >= 0, `missing ${endSignature}`);
  return netMatchSrc.slice(start, end);
}

interface SnapshotBaseline {
  prevState: Int32Array | null;
  currState: Int32Array | null;
  atMs: number;
  tick: number;
}
interface SnapshotArrival {
  previousState: Int32Array | null;
  gapMs: number;
}
interface BaselineApi {
  freshSnapshotBaseline(): SnapshotBaseline;
  resetSnapshotBaseline(baseline: SnapshotBaseline): void;
  advanceSnapshotBaseline(
    baseline: SnapshotBaseline,
    state: Int32Array,
    atMs: number,
    tick: number,
  ): SnapshotArrival;
}

function api(): BaselineApi {
  // Import the namespace, not named exports, so an absent helper fails as
  // an assertion on the unfixed base rather than at module link time.
  assert.equal(
    typeof (resync as Partial<BaselineApi>).freshSnapshotBaseline,
    'function',
    'a resumed match must be able to start with a fresh snapshot baseline',
  );
  assert.equal(typeof (resync as Partial<BaselineApi>).resetSnapshotBaseline, 'function');
  assert.equal(typeof (resync as Partial<BaselineApi>).advanceSnapshotBaseline, 'function');
  return resync as unknown as BaselineApi;
}

const state = (seed: number): Int32Array => new Int32Array([seed, 0, 0, 0]);

test('a resume clears the baseline so the first snapshot emits no hit/KO effects and no hitch', () => {
  const { freshSnapshotBaseline, resetSnapshotBaseline, advanceSnapshotBaseline } = api();
  const baseline = freshSnapshotBaseline();

  // Ordinary play: each snapshot has a real predecessor and a normal gap.
  advanceSnapshotBaseline(baseline, state(1), 1000, 100);
  const steady = advanceSnapshotBaseline(baseline, state(2), 1050, 101);
  assert.notEqual(steady.previousState, null);
  assert.ok(steady.gapMs <= NETWORK_HITCH_THRESHOLD_MS, 'a 50ms gap is not a hitch');

  // Disconnect, then resume seconds later: startMatch() runs again on the
  // same client before the next server snapshot arrives.
  resetSnapshotBaseline(baseline);
  const firstAfterResume = advanceSnapshotBaseline(baseline, state(3), 6050, 900);
  assert.equal(
    firstAfterResume.previousState,
    null,
    'no seconds-old state to diff, so no phantom hit/KO effects',
  );
  assert.equal(firstAfterResume.gapMs, 0, 'no stale timestamp, so no false network hitch');
  assert.ok(firstAfterResume.gapMs < NETWORK_HITCH_THRESHOLD_MS);
  assert.equal(baseline.tick, 900, 'the first post-resume snapshot still becomes the new baseline');
});

test('without the reset the stale baseline would diff across the gap -- the bug being fixed', () => {
  const { freshSnapshotBaseline, advanceSnapshotBaseline } = api();
  const stale = freshSnapshotBaseline();
  advanceSnapshotBaseline(stale, state(1), 1000, 100);
  const firstAfterResume = advanceSnapshotBaseline(stale, state(3), 6050, 900);
  assert.notEqual(firstAfterResume.previousState, null, 'the old baseline really was diffable');
  assert.ok(firstAfterResume.gapMs > NETWORK_HITCH_THRESHOLD_MS, 'the 5s gap really did count as a hitch');
});

test('effect and hitch detection resumes normally on the second snapshot after a resume', () => {
  const { freshSnapshotBaseline, resetSnapshotBaseline, advanceSnapshotBaseline } = api();
  const baseline = freshSnapshotBaseline();
  advanceSnapshotBaseline(baseline, state(1), 1000, 100);
  resetSnapshotBaseline(baseline);
  advanceSnapshotBaseline(baseline, state(3), 6050, 900);
  const next = advanceSnapshotBaseline(baseline, state(4), 6100, 901);
  assert.notEqual(next.previousState, null, 'real hits/KOs must still be detected after the first snapshot');
  assert.deepEqual(next.previousState, state(3));
  assert.equal(next.gapMs, 50);
});

test('startMatch clears the shared snapshot baseline on every match start, including a resume', () => {
  const body = methodBody('private startMatch(', 'private armRenderWatchdog(');
  assert.match(
    body,
    /resetSnapshotBaseline\(this\.snapshotBaseline\)/,
    'startMatch() must reset the shared baseline before the first post-resume snapshot',
  );
});

test('handleBinary advances the shared baseline and reads it for effects and hitches', () => {
  const body = methodBody('private handleBinary(', 'localSlot(): number');
  assert.match(
    body,
    /advanceSnapshotBaseline\(\s*this\.snapshotBaseline,/,
    'handleBinary() must advance the shared baseline, not a detached copy',
  );
  assert.match(
    body,
    /networkHitchTracker\.record\(measured, this\.snapshotBaseline\.atMs\)/,
    'hitch timing must come from the shared baseline',
  );
});
