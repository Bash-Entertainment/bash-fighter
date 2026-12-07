import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// No jsdom in this repo, so the URL-param override is pinned at source level.
const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');

// The defect this pins: URLSearchParams.get() returns null for a missing
// param and '' for an empty one, and Number(null) / Number('') are both 0,
// which is finite -- so a bare ?mode=timedKO used to set timeLimitTicks: 0
// and start an instantly-over match, and a bare ?mode=stocks used to build a
// 0-stock fighter (issue #141).
test('a missing or empty timeLimit cannot fold into the timedKO override', () => {
  assert.match(main, /__DEBUG_TIME_LIMIT_PARAM\s*!==\s*null/);
  assert.match(main, /__DEBUG_TIME_LIMIT_PARAM\s*!==\s*''/);
  // timeLimitTicks must be set from the validated seconds value, never from
  // the raw param (whose Number(null) is 0).
  assert.ok(
    !/timeLimitTicks:\s*Math\.round\(Number\(__DEBUG_TIME_LIMIT_PARAM\)/m.test(main),
    'timeLimitTicks must be computed from the validated value',
  );
});

test('a missing or empty stocks param cannot fold into the stocks override', () => {
  assert.match(main, /__DEBUG_STOCKS_PARAM\s*!==\s*null/);
  assert.match(main, /__DEBUG_STOCKS_PARAM\s*!==\s*''/);
  assert.ok(
    !/startingStocks:\s*Math\.round\(Number\(__DEBUG_STOCKS_PARAM\)/m.test(main),
    'startingStocks must be computed from the validated value',
  );
});

test('a real number still reaches the override', () => {
  // ?timeLimit=90 must produce 5400 ticks: the validated seconds value is
  // multiplied by 60 in the override.
  assert.match(main, /timeLimitTicks:\s*Math\.round\(__DEBUG_TIME_LIMIT_SECONDS\s*\*\s*60\)/);
});
