// A returning player's next match starts at once when nobody else is on the
// server, and keeps the normal wait when someone could still join.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager, BOT_FILL_SECONDS } from '../src/rooms.ts';
import type { Match, MatchEvents } from '../src/match.ts';

function noopEvents(): MatchEvents {
  return { onStart: () => {}, onSnapshot: () => {}, onEliminated: () => {}, onMatchEnd: () => {}, onSeatGraceExpired: () => {} };
}

function withRooms(run: (join: (requeued: boolean) => Match) => void): void {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
  const rooms = new RoomManager(noopEvents, 4, 2);
  const opened: Match[] = [];
  try {
    run((requeued) => {
      const { match } = rooms.joinLobby('', undefined, false, undefined, requeued, undefined, requeued ? 1 : 0);
      opened.push(match);
      return match;
    });
  } finally {
    for (const match of opened) match.stop();
    mock.timers.reset();
  }
}

test('a lone returning player skips the waiting room; a new player keeps it', () => {
  withRooms((join) => {
    const next = join(true);
    mock.timers.tick(1);
    assert.equal(next.phase, 'playing');
  });
  withRooms((join) => {
    const first = join(false);
    mock.timers.tick(1);
    assert.equal(first.phase, 'lobby');
    mock.timers.tick(BOT_FILL_SECONDS * 1000);
    assert.equal(first.phase, 'playing');
  });
});

test('a returning player waits for the other person who is still playing', () => {
  withRooms((join) => {
    const other = join(false);
    mock.timers.tick(BOT_FILL_SECONDS * 1000);
    assert.equal(other.phase, 'playing');
    const next = join(true);
    mock.timers.tick(1);
    assert.equal(next.phase, 'lobby');
  });
});

test('two people who finish a match together land in the same next match', () => {
  withRooms((join) => {
    const shared = join(false);
    assert.equal(join(false), shared);
    for (let s = 0; s < 600 && shared.phase !== 'ended'; s++) mock.timers.tick(1000);
    assert.equal(shared.phase, 'ended');
    const first = join(true);
    mock.timers.tick(150);
    assert.equal(join(true), first);
  });
});
