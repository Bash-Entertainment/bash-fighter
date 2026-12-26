// Regression coverage for issue #332: two human players in a local match
// get P1 and P2 labels on their HUD cards and world badges, while online
// (single local seat) keeps 'YOU'.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { localHumanLabels, hudCardTag } from '../src/ui/hud-text.ts';

const here = dirname(fileURLToPath(import.meta.url));
const hudSrc = readFileSync(join(here, '../src/ui/hud.ts'), 'utf8');
const cssSrc = readFileSync(join(here, '../src/style.css'), 'utf8');
const localSrc = readFileSync(join(here, '../src/flow/local-match.ts'), 'utf8');
const onlineSrc = readFileSync(join(here, '../src/flow/online-match.ts'), 'utf8');

test('localHumanLabels assigns P1 and P2 for two-player local matches', () => {
  assert.deepEqual(localHumanLabels(2), { 0: 'P1', 1: 'P2' });
  assert.equal(localHumanLabels(1), undefined);
  assert.equal(localHumanLabels(0), undefined);
});

test('hudCardTag returns P1/P2 when localLabels are provided and YOU otherwise', () => {
  const local2p = localHumanLabels(2);
  assert.equal(hudCardTag(0, 0, local2p), 'P1');
  assert.equal(hudCardTag(1, 0, local2p), 'P2');
  assert.equal(hudCardTag(2, 0, local2p), '');

  // Online / single-player omits localLabels, keeping YOU on localIndex only.
  assert.equal(hudCardTag(0, 0), 'YOU');
  assert.equal(hudCardTag(1, 0), '');
  assert.equal(hudCardTag(0, -1), '');
});

test('local match wires P1/P2 labels into both HUD and frame while online keeps YOU', () => {
  assert.match(localSrc, /localHumanLabels\(LOCAL_HUMAN_SLOT_COUNT\)/);
  assert.match(localSrc, /localPlayerLabels:\s*localLabels/);
  assert.match(hudSrc, /dataset\.playerTag/);
  assert.match(cssSrc, /\.hud-card\.is-you\[data-player-tag\]::before\s*\{\s*content:\s*attr\(data-player-tag\);/);
  assert.match(cssSrc, /\.hud-list\.dense\s+\.hud-card\.is-you\s+\.stocks\[data-player-tag\]::after\s*\{\s*content:\s*attr\(data-player-tag\);/);
  assert.doesNotMatch(onlineSrc, /localHumanLabels|localPlayerLabels/);
});
