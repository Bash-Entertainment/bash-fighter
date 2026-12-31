import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EndScreenVisit, type EndScreenBeaconBody } from '../src/end-screen-beacon.ts';

test('an end screen is reported once, with its outcome and how long it was open', () => {
  const sent: EndScreenBeaconBody[] = [];
  let now = 1000;
  const visit = new EndScreenVisit((body) => sent.push(body), () => now);

  visit.finish('left');
  assert.equal(sent.length, 0, 'closing the page mid-match is not an end-screen exit');

  visit.shown(true, false, false);
  now = 7000;
  visit.finish('auto');
  visit.finish('left');
  assert.deepEqual(sent, [{ outcome: 'auto', seconds: 6, countdown: true, touch: false, qa: false }]);
});
