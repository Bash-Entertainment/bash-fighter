// Regression tests for issue #86: local-only warning when the Move reference
// or Controls panel is opened during a local match. These source-contract
// assertions complement the panel logic without needing a browser DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const movePanel = readFileSync(new URL('../src/ui/move-reference-panel.ts', import.meta.url), 'utf8');
const settingsPanel = readFileSync(new URL('../src/ui/settings-panel.ts', import.meta.url), 'utf8');
const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

test('both panels expose the match-running warning and default to hidden outside a local match', () => {
  assert.match(movePanel, /Match continues while this is open/);
  assert.match(movePanel, /show\(characterId\?: string, localMatchActive = false\)/);
  assert.match(movePanel, /warningEl\.classList\.toggle\("hidden", !localMatchActive\)/);
  assert.match(settingsPanel, /Match continues while this is open/);
  assert.match(settingsPanel, /show\(localMatchActive = false\)/);
  assert.match(settingsPanel, /warningEl\.classList\.toggle\("hidden", !localMatchActive\)/);
});

test('in-match buttons show the warning, while shortcuts only flag local matches', () => {
  assert.match(main, /inMatchMovesButton\.addEventListener\('click', \(\) => movesPanel\.show\(undefined, true\)\)/);
  assert.match(main, /inMatchSettingsButton\.addEventListener\('click', \(\) => settingsPanel\.show\(true\)\)/);
  assert.match(main, /movesPanel\.show\(undefined, Boolean\(match && !netMatch\)\)/);
  assert.match(main, /settingsPanel\.show\(Boolean\(match && !netMatch\)\)/);
});

test('warning styling is consistent and hidden when inactive', () => {
  assert.match(css, /\.local-match-running-warning\s*\{/);
  assert.match(css, /\.local-match-running-warning\.hidden\s*\{\s*display:\s*none;/);
});
