import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FINISHED_KEY, activeTrail, finishMatch, readFinished, trailHintDue } from '../src/trail-unlocks.ts';
import type { StorageLike } from '../src/personal-best.ts';

function memoryStorage(finished?: number): StorageLike {
  const data = new Map<string, string>(finished === undefined ? [] : [[FINISHED_KEY, String(finished)]]);
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => void data.set(key, value) };
}

const PLAYED = { resolved: true, heldSeat: true, gaveInput: true };

test('trails unlock at 1, 3 and 10 finished matches, with one end-screen line per match', () => {
  const storage = memoryStorage();
  const lines = Array.from({ length: 11 }, () => finishMatch(storage, PLAYED));
  assert.equal(lines[0], "Unlocked: Ember trail. You'll wear it next match.");
  assert.equal(lines[1], 'Frost trail in 1 match');
  assert.equal(lines[2], "Unlocked: Frost trail. You'll wear it next match.");
  assert.equal(lines[3], 'Gold trail in 6 matches');
  assert.equal(lines[9], "Unlocked: Gold trail. You'll wear it next match.");
  assert.equal(lines[10], '');
  assert.deepEqual(
    [0, 1, 2, 3, 9, 10].map((n) => activeTrail(n)?.name ?? null),
    [null, 'Ember', 'Ember', 'Frost', 'Frost', 'Gold'],
  );
});

test('a match only counts when it resolved and the player took part in it', () => {
  const storage = memoryStorage();
  assert.equal(finishMatch(storage, { ...PLAYED, resolved: false }), '');
  assert.equal(finishMatch(storage, { ...PLAYED, heldSeat: false }), '');
  assert.equal(finishMatch(storage, { ...PLAYED, gaveInput: false }), 'Ember trail in 1 match');
  assert.equal(readFinished(storage), 0);
});

test('without working storage nothing is promised and nothing throws', () => {
  const denied = (): never => {
    throw new Error('storage denied');
  };
  assert.equal(finishMatch(null, PLAYED), '');
  assert.equal(finishMatch({ getItem: denied, setItem: denied }, PLAYED), '');
  assert.equal(finishMatch({ getItem: () => null, setItem: denied }, PLAYED), '');
  assert.equal(readFinished({ getItem: denied, setItem: denied }), null);
  assert.equal(activeTrail(null), null);
});

test('the in-match hint shows early and again in the last 20 seconds of a timed match', () => {
  assert.deepEqual([5.9, 6, 11.9, 12].map((s) => trailHintDue(s, 150)), [false, true, true, false]);
  assert.deepEqual([21, 20, 14.1, 14].map((left) => trailHintDue(100, left)), [false, true, true, false]);
  assert.equal(trailHintDue(100, null), false);
});
