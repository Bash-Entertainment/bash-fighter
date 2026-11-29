import { test } from 'node:test';
import assert from 'node:assert/strict';
import { weaponDropForMatch } from '../src/weapon-arm.ts';

test('arms alternate in blocks of four so each rotation slot lands in both arms', () => {
  const arms = Array.from({ length: 16 }, (_, i) => weaponDropForMatch(i + 1, undefined));
  assert.deepEqual(arms.slice(0, 8), [true, true, true, true, false, false, false, false]);
  for (let slot = 0; slot < 4; slot++) {
    const seen = new Set([0, 1, 2, 3].map((block) => arms[block * 4 + slot]));
    assert.equal(seen.size, 2);
  }
});

test('WEAPON_DROP_SPLIT=0 gives every match the bat', () => {
  for (let n = 1; n <= 8; n++) assert.equal(weaponDropForMatch(n, '0'), true);
});
