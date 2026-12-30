import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from '../src/rooms.ts';

const seedsAfterStart = (salt?: string): number[] => {
  const rooms = new RoomManager(() => ({ onSnapshot: () => {}, onEliminated: () => {} }), 2, 2, salt);
  return Array.from({ length: 5 }, (_, i) => {
    const { match } = rooms.joinLobby('p', undefined, false, undefined, true, `PAL${'ABCDE'[i]}`, 9);
    rooms.startNow(match);
    match.stop();
    return match.seed;
  });
};

test('a restarted server does not replay the matches of the run before', () => {
  const before = seedsAfterStart('run-1');
  const after = seedsAfterStart('run-2');
  assert.equal(new Set([...before, ...after]).size, 10, 'every match has its own seed');
});

test('a fixed salt gives the same matches on every start', () => {
  assert.deepEqual(seedsAfterStart('fixed'), seedsAfterStart('fixed'));
});
