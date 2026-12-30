// Unit tests for ReplayLoadGuard (#399): verifies double-click and early-Back
// races never leave a superseded or cancelled replay viewer playing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ReplayLoadGuard, type ReplayViewerLike } from '../src/ui/replay-load-guard.ts';

interface FakeViewer extends ReplayViewerLike<unknown> {
  id: string;
  playCount: number;
  destroyCount: number;
  resolveInit: () => void;
  rejectInit: (err: Error) => void;
}

function makeFakeViewer(id: string): FakeViewer {
  let resolveInit!: () => void;
  let rejectInit!: (err: Error) => void;
  const initPromise = new Promise<void>((res, rej) => {
    resolveInit = res;
    rejectInit = rej;
  });
  return {
    id,
    playCount: 0,
    destroyCount: 0,
    init: () => initPromise,
    play() {
      this.playCount += 1;
    },
    destroy() {
      this.destroyCount += 1;
    },
    resolveInit,
    rejectInit,
  };
}

test('double click: only the last replay plays and earlier in-flight viewers destroy themselves', async () => {
  const guard = new ReplayLoadGuard<unknown, FakeViewer>();
  const ready: string[] = [];
  const v1 = makeFakeViewer('first');
  const v2 = makeFakeViewer('second');

  const p1 = guard.load(() => v1, {}, (v) => ready.push(v.id));
  guard.invalidate();
  const p2 = guard.load(() => v2, {}, (v) => ready.push(v.id));

  // Second finishes first, then the superseded first finishes init later.
  v2.resolveInit();
  const res2 = await p2;
  v1.resolveInit();
  const res1 = await p1;

  assert.equal(res1, null);
  assert.equal(res2, v2);
  assert.deepEqual(ready, ['second']);
  assert.equal(v1.playCount, 0, 'superseded first viewer must never play');
  assert.equal(v1.destroyCount, 1, 'superseded first viewer must destroy itself after init');
  assert.equal(v2.playCount, 1, 'latest viewer plays once');
  assert.equal(v2.destroyCount, 0);
});

test('early Back: cancelling while loading destroys the viewer and prevents playback', async () => {
  const guard = new ReplayLoadGuard<unknown, FakeViewer>();
  const ready: string[] = [];
  const viewer = makeFakeViewer('cancelled');

  const p = guard.load(() => viewer, {}, (v) => ready.push(v.id));
  guard.invalidate(); // simulates Back clicked before viewer.init settles
  viewer.resolveInit();
  const res = await p;

  assert.equal(res, null);
  assert.deepEqual(ready, []);
  assert.equal(viewer.playCount, 0, 'cancelled viewer must never start playing');
  assert.equal(viewer.destroyCount, 1, 'cancelled viewer must destroy itself');
});

test('cancelled load whose init rejects still destroys cleanly and suppresses error', async () => {
  const guard = new ReplayLoadGuard<unknown, FakeViewer>();
  const viewer = makeFakeViewer('failed');

  const p = guard.load(() => viewer, {}, () => {});
  guard.invalidate();
  viewer.rejectInit(new Error('webgl failed'));
  const res = await p;

  assert.equal(res, null);
  assert.equal(viewer.destroyCount, 1);
  assert.equal(viewer.playCount, 0);
});

test('ReplayScreen wires stopViewer() invalidation and loadGuard.load()', () => {
  const src = readFileSync(new URL('../src/ui/replay-screen.ts', import.meta.url), 'utf8');
  assert.match(src, /this\.loadGuard\.invalidate\(\);/);
  assert.match(src, /await this\.loadGuard\.load\(/);
});
