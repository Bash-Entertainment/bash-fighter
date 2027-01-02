// Direct edge-case coverage for ordinal() and the standings focus in
// hud-text.ts (issue #47). hud-match-status.test.ts only reaches
// ordinal() through eliminationFeedLine and ownPlaceText samples, so the
// teen special case (11th/12th/13th, also 111th/112th) had no test of its own.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ordinal, hudFocusSlots, hudFocusTop, battleRoyaleRank } from '../src/ui/hud-text.ts';

test('ordinal uses st/nd/rd for 1, 2, 3 and th for 4', () => {
  assert.equal(ordinal(1), '1st');
  assert.equal(ordinal(2), '2nd');
  assert.equal(ordinal(3), '3rd');
  assert.equal(ordinal(4), '4th');
});

test('ordinal uses th for the teens 11, 12, 13', () => {
  assert.equal(ordinal(11), '11th');
  assert.equal(ordinal(12), '12th');
  assert.equal(ordinal(13), '13th');
});

test('ordinal goes back to st/nd/rd after the teens', () => {
  assert.equal(ordinal(21), '21st');
  assert.equal(ordinal(22), '22nd');
  assert.equal(ordinal(23), '23rd');
});

test('ordinal applies the teen rule to the last two digits past 100', () => {
  assert.equal(ordinal(101), '101st');
  assert.equal(ordinal(111), '111th');
  assert.equal(ordinal(112), '112th');
});

test('the standings keep the leaders plus you; BR leaders are survivors with least damage', () => {
  assert.equal(hudFocusTop(6, 720), null, 'everyone fits');
  assert.equal(hudFocusTop(8, 720), 5);
  assert.equal(hudFocusTop(20, 720), 5);
  assert.equal(hudFocusTop(8, 390), 3);
  assert.equal(hudFocusTop(4, 390), null);
  assert.deepEqual([...hudFocusSlots([3, 1, 4, 0, 5, 9, 2], 2)].sort(), [0, 1, 2, 3, 4, 5]);
  const rank = battleRoyaleRank([
    { eliminated: true, stocks: 0, percent: 0 },
    { eliminated: false, stocks: 1, percent: 80 },
    { eliminated: false, stocks: 1, percent: 20 },
    { eliminated: false, stocks: 2, percent: 90 },
  ]);
  assert.deepEqual(rank, [3, 2, 1, 0]);
});
