// First-match stage pool (2026-12-12 experiment): a player's first match
// is drawn only from FIRST_MATCH_ARENA_IDS; later matches use every stage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from '../src/rooms.ts';
import type { MatchEvents } from '../src/match.ts';
import { ALL_ARENAS, FIRST_MATCH_ARENA_IDS } from '@bash-fighter/content/src/index.ts';
import { FIRST_MATCH_BOT_RESPAWN_DAMAGE_PERCENT } from '@bash-fighter/sim/src/index.ts';

function noopEvents(): MatchEvents {
  return { onStart: () => {}, onSnapshot: () => {}, onEliminated: () => {}, onMatchEnd: () => {}, onSeatGraceExpired: () => {} };
}

function stagesFor(firstMatch: boolean): Set<string> {
  // 2-capacity lobbies: the second join fills and starts the match, which
  // clears joinLobby's bot-fill timer so nothing keeps the runner alive.
  const manager = new RoomManager(noopEvents, 2, 2);
  const seen = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const a = manager.joinLobby('a', undefined, false, undefined, !firstMatch, undefined, firstMatch ? 0 : 3);
    manager.joinLobby('b', undefined, false, undefined, !firstMatch, undefined, firstMatch ? 0 : 3);
    assert.equal(a.match.firstMatch, firstMatch);
    seen.add(a.match.arenaId);
    a.match.stop();
  }
  return seen;
}

test('a first match only ever lands on a first-match stage', () => {
  assert.ok(FIRST_MATCH_ARENA_IDS.length > 0);
  for (const id of FIRST_MATCH_ARENA_IDS) assert.ok(ALL_ARENAS.some((a) => a.id === id), `${id} is a shipped arena`);
  const seen = stagesFor(true);
  for (const id of seen) assert.ok(FIRST_MATCH_ARENA_IDS.includes(id), `first match picked ${id}`);
  assert.equal(seen.size, FIRST_MATCH_ARENA_IDS.length);
});

test('later matches still use every stage', () => {
  assert.equal(stagesFor(false).size, ALL_ARENAS.length);
});

test('only a first match gives bots starting damage', () => {
  const manager = new RoomManager(noopEvents, 2, 2);
  for (const firstMatch of [true, false]) {
    const a = manager.joinLobby('a', undefined, false, undefined, !firstMatch, undefined, firstMatch ? 0 : 3);
    manager.joinLobby('b', undefined, false, undefined, !firstMatch, undefined, firstMatch ? 0 : 3);
    const expected = firstMatch ? FIRST_MATCH_BOT_RESPAWN_DAMAGE_PERCENT * 65536 : 0;
    assert.equal(a.match.getClientSettings()?.botRespawnPercent, expected);
    a.match.stop();
  }
});
