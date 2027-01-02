import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_CHARACTERS } from '@bash-fighter/content';
import { PLAYED_FIGHTERS_KEY, readPlayedFighters, recordPlayedFighter, suggestFighter } from '../src/fighter-suggestion.ts';

test('unplayed fighters are offered in order, never the one just played', () => {
  assert.equal(suggestFighter('placeholder', []), 'zephyr');
  assert.equal(suggestFighter('zephyr', ['placeholder', 'zephyr']), 'scrapper');
  assert.equal(suggestFighter('zephyr', ['placeholder', 'zephyr', 'scrapper', 'not-a-fighter']), 'ballast');
});

test('once all are played the offer rotates through the whole roster, default included', () => {
  const all = ALL_CHARACTERS.map((c) => c.id);
  const offered = new Set<string>();
  let current = 'placeholder';
  for (let i = 0; i < all.length; i++) {
    const next = suggestFighter(current, all);
    assert.notEqual(next, current);
    offered.add(next);
    current = next;
  }
  assert.deepEqual([...offered].sort(), [...all].sort());
});

test('missing, corrupt or blocked storage reads as nothing played', () => {
  const holding = (raw: string) => ({ getItem: () => raw, setItem: () => undefined });
  const blocked = {
    getItem: (): string => { throw new Error('denied'); },
    setItem: (): void => { throw new Error('denied'); },
  };
  for (const storage of [null, holding('{oops'), holding('{"a":1}'), blocked]) {
    assert.deepEqual(readPlayedFighters(storage), []);
    assert.doesNotThrow(() => recordPlayedFighter(storage, 'zephyr'));
  }
});

test('a played fighter is stored once', () => {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
  recordPlayedFighter(storage, 'zephyr');
  recordPlayedFighter(storage, 'zephyr');
  assert.equal(data.get(PLAYED_FIGHTERS_KEY), '["zephyr"]');
});
