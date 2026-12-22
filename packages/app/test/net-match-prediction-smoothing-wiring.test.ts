// net-match.ts needs window/document and can't be instantiated in `npm test`
// (see the other net-match-*.test.ts files), so this pins the smoothing
// wiring at the source-text level: a new life resets the smoother instead
// of easing the respawn jump across the stage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '../src/net-match.ts'), 'utf8');

test('reconcile resets the smoother on a new life and eases only real corrections', () => {
  const idx = src.indexOf('const newLife = lifeChanged(');
  assert.ok(idx >= 0, 'handleBinary checks lifeChanged around the reconcile');
  const body = src.slice(idx, src.indexOf('\n  }\n', idx));
  assert.match(body, /lifeChanged\(before, after\)/);
  assert.match(body, /lifeChanged\(this\.lastReconciledLife, after\)/);
  assert.match(body, /if \(newLife\) \{\s*this\.predictionSmoother\.reset\(\);\s*\} else \{\s*this\.predictionSmoother\.onReconcile\(beforePos, afterPos\);\s*this\.predictionCorrections\.record\(/);
});

test('the last reconciled life is cleared when a new match starts', () => {
  assert.match(src, /this\.predictionSmoother\.reset\(\);\s*this\.lastReconciledLife = null;/);
});
