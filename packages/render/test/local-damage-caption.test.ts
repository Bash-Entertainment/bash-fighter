import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showLocalDamageCaption } from '../src/badge-layout.ts';

test('the % caption shows on a browser\'s first two matches only', () => {
  assert.deepEqual([0, 1, 2, 3, 10].map(showLocalDamageCaption), [false, true, true, false, false]);
});
