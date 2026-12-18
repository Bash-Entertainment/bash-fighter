// Pins the in-match music wiring (source-level, same technique as
// lobby-music.test.ts): the loop starts once a match is actually running
// and every path that ends or replaces a match stops it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const read = (rel: string): string => readFileSync(join(here, rel), 'utf8');
const localSrc = read('../src/flow/local-match.ts');
const onlineSrc = read('../src/flow/online-match.ts');
const count = (src: string, re: RegExp): number => (src.match(re) ?? []).length;

test('local match: music starts after the match starts and stops on match over and on the next begin()', () => {
  assert.match(localSrc, /localMatch\.start\(\);\s*\n\s*startMatchMusic\(audio\);/);
  assert.match(localSrc, /stopMatchMusic\(audio\);\s*\n\s*resumeLobbyMusic\(audio\)/, 'onMatchOver stops it');
  assert.match(localSrc, /stopMatchMusic\(audio\);\s*\n\s*pauseLobbyMusic\(audio\)/, 'begin() stops a previous match\'s music');
});

test('online match: music starts with the announced start and stops on every teardown path', () => {
  assert.match(onlineSrc, /audio\.play\('match_start'\);\s*\n\s*startMatchMusic\(audio\);/);
  assert.match(onlineSrc, /stopMatchMusic\(audio\);\s*\n\s*resumeLobbyMusic\(audio\)/, 'onMatchOver stops it');
  assert.match(onlineSrc, /session\.stopNetMatch\(\);\s*\n\s*stopMatchMusic\(this\.ctx\.audio\)/, 'begin() teardown stops it');
  assert.match(onlineSrc, /state === 'error'\) \{\s*\n\s*stopMatchMusic\(this\.ctx\.audio\)/, 'a dropped connection stops it');
  assert.equal(count(onlineSrc, /startMatchMusic\(/g), 1, 'one start site: the idempotent announced-start branch');
});
