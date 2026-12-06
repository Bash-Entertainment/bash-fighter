import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const win = read('../src/ui/win-screen.ts');
const timed = read('../src/ui/timed-brawl-end-screen.ts');
const main = read('../src/main.ts');
const waiting = read('../src/ui/waiting-screen.ts');

test('match end screens have no Share result button or share-link API', () => {
  for (const [name, source] of [['Battle Royale', win], ['Timed Brawl', timed]] as const) {
    assert.doesNotMatch(source, /Share result|setShareText|setInviteLink|shareResult/, name);
  }
  assert.doesNotMatch(main, /inviteLinkAction|endScreenShareLink|setShareText|setInviteLink/);
});

test('waiting-screen lobby link remains available', () => {
  assert.match(waiting, /waiting-share-link/);
  assert.match(waiting, />Copy link</);
});
