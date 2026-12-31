// Bot-naming regression tests for #443: RoomManager.fillWithBots must vary
// CPU names by match seed while staying deterministic per seed, keeping the
// "CPU " prefix, and never repeating a name within a match up to the pool size.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from '../src/rooms.ts';

function botNamesForMatch(seedSalt: string, matchIndex = 0): string[] {
  const mgr = new RoomManager(() => ({}), 20, 2, seedSalt);
  let lastNames: string[] = [];
  for (let i = 0; i <= matchIndex; i++) {
    const { match } = mgr.joinLobby('Human', undefined, false, undefined, true, undefined, 10);
    try {
      mgr.startNow(match);
      lastNames = match.seats.slice(1).map((s) => s.name);
    } finally {
      match.stop();
    }
  }
  return lastNames;
}

test('server bot names repeat identically for the same seed and avoid duplicates within a 20-fighter match (#443)', () => {
  const first = botNamesForMatch('salt-alpha');
  const repeat = botNamesForMatch('salt-alpha');

  assert.equal(first.length, 19);
  assert.deepEqual(first, repeat, 'same match seed must produce the same bot names');
  for (const name of first) {
    assert.ok(name.startsWith('CPU '), `bot name "${name}" must start with "CPU "`);
  }
  assert.equal(new Set(first).size, first.length, 'no CPU name may appear twice in one match');
});

test('server bot names vary across matches with different seeds (#443)', () => {
  const sequences = ['salt-1', 'salt-2', 'salt-3', 'salt-4', 'salt-5'].map((salt) => botNamesForMatch(salt));
  const distinctLists = new Set(sequences.map((list) => list.join(',')));
  assert.ok(distinctLists.size > 1, 'matches with different seed salts should vary their CPU names');

  const sequentialMatches = [0, 1, 2, 3, 4].map((idx) => botNamesForMatch('same-server-salt', idx));
  const distinctSequential = new Set(sequentialMatches.map((list) => list.join(',')));
  assert.ok(distinctSequential.size > 1, 'consecutive matches on one server should vary their CPU names');
});

test('no CPU name collides with a fighter name (#463)', async () => {
  const { botName } = await import('@bash-fighter/sim/src/ai/bot.ts');
  const { ALL_CHARACTERS } = await import('@bash-fighter/content/src/index.ts');

  const cpuNames = Array.from({ length: 20 }, (_, index) => botName(index, 0));
  assert.equal(new Set(cpuNames).size, 20, 'the bot name pool must stay 20 distinct names');

  const fighterNames = new Set(
    ALL_CHARACTERS.flatMap(({ id, character }) => [id.toLowerCase(), character.name.toLowerCase()]),
  );
  for (const name of cpuNames) {
    const bare = name.replace(/^CPU /, '').toLowerCase();
    assert.ok(!fighterNames.has(bare), `CPU name "${name}" collides with a fighter name`);
  }
});
