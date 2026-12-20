import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rememberSessionEnd } from '../src/session-end-dedup.ts';

test('rememberSessionEnd evicts oldest keys at the cap and keeps recent keys', () => {
  const keys = new Set<string>();
  const cap = 4000;

  for (let i = 0; i < cap; i += 1) rememberSessionEnd(keys, `session-${i}`, cap);
  assert.equal(keys.size, cap);
  assert.equal(keys.has('session-0'), true);

  rememberSessionEnd(keys, 'session-new', cap);

  assert.equal(keys.size, cap);
  assert.equal(keys.has('session-0'), false);
  assert.equal(keys.has('session-1'), true);
  assert.equal(keys.has('session-new'), true);
});

test('rememberSessionEnd does not evict on a duplicate key', () => {
  const keys = new Set(['oldest', 'recent']);

  rememberSessionEnd(keys, 'oldest', 2);

  assert.deepEqual([...keys], ['oldest', 'recent']);
});
