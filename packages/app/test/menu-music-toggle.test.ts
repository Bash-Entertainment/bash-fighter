import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MatchSession } from '../src/flow/match-session.ts';

test('MatchSession.isMatchActive distinguishes menus and waiting rooms from running matches (#441)', () => {
  const session = new MatchSession();
  assert.equal(session.isMatchActive(), false, 'idle menus have no active match');

  // Waiting in an online lobby before match start -> menu music may start.
  session.netMatch = { hasStarted: () => false, isOver: () => false } as unknown as NonNullable<MatchSession['netMatch']>;
  assert.equal(session.isMatchActive(), false, 'pre-match waiting lobby is not an active match');

  // Live online match -> menu music must stay off even if re-enabled in settings.
  session.netMatch = { hasStarted: () => true, isOver: () => false } as unknown as NonNullable<MatchSession['netMatch']>;
  assert.equal(session.isMatchActive(), true, 'live online match is active');

  // Ended online match -> menu music may start again.
  session.netMatch = { hasStarted: () => true, isOver: () => true } as unknown as NonNullable<MatchSession['netMatch']>;
  assert.equal(session.isMatchActive(), false, 'ended online match is no longer active');

  session.netMatch = null;
  session.match = { isOver: () => false } as unknown as NonNullable<MatchSession['match']>;
  assert.equal(session.isMatchActive(), true, 'running local match is active');

  session.match = { isOver: () => true } as unknown as NonNullable<MatchSession['match']>;
  assert.equal(session.isMatchActive(), false, 'ended local match is no longer active');
});

test('main.ts applies persisted menuMusic at startup and guards in-match re-enable (#441)', () => {
  const mainSrc = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  assert.match(mainSrc, /audio\.setLobbyMusicEnabled\(preferences\.menuMusic\)/);
  assert.match(mainSrc, /menuMusic:\s*preferences\.menuMusic/);
  assert.match(
    mainSrc,
    /onMenuMusicChange:\s*\(enabled\)\s*=>\s*\{[\s\S]*?preferences\.setMenuMusic\(enabled\);[\s\S]*?audio\.setLobbyMusicEnabled\(enabled\);[\s\S]*?if\s*\(enabled && !session\.isMatchActive\(\)\)\s*audio\.startLobbyMusic\(\);/,
  );
});
