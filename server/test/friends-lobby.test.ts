// Private lobbies opened from "Play with friends", driven in-process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from '../src/rooms.ts';

const CODE = 'PALS';
const manager = () => new RoomManager(() => ({ onSnapshot: () => {}, onEliminated: () => {} }));

const join = (rooms: RoomManager, name: string, matchesPlayed: number, requeued = false) =>
  rooms.joinLobby(name, undefined, false, undefined, requeued, CODE, matchesPlayed);

test('a private lobby opened by a new player has room for 20 friends', () => {
  const rooms = manager();
  const { match } = join(rooms, 'host', 0);
  for (let i = 1; i < 12; i++) assert.equal(join(rooms, `friend ${i}`, 0).match, match);
  assert.equal(match.phase, 'lobby', 'still open after the eighth person');
  rooms.startNow(match);
  assert.equal(match.filledSlots, 12, 'no bots on top of a group this size');
  match.stop();
});

test('bots still fill a new player\'s private lobby to 8 fighters only', () => {
  const rooms = manager();
  const { match } = join(rooms, 'host', 0);
  join(rooms, 'friend', 0);
  rooms.startNow(match);
  assert.equal(match.filledSlots, 8);
  match.stop();
});

test('friends who play again land in the same private lobby', () => {
  const rooms = manager();
  const first = join(rooms, 'host', 0);
  join(rooms, 'friend', 0);
  rooms.startNow(first.match);
  first.match.stop();

  first.match.seats[0]!.connected = false;
  const again = join(rooms, 'host', 1, true);
  assert.equal(again.match.joinCode, CODE);
  first.match.seats[1]!.connected = false;
  assert.equal(join(rooms, 'friend', 1, true).match, again.match);
  rooms.startNow(again.match);
  again.match.stop();
});

test('a host nobody joined, or whose friends have left, plays again in the public lobby', () => {
  for (const friends of [0, 1]) {
    const rooms = manager();
    const first = join(rooms, 'host', 0);
    if (friends) join(rooms, 'friend', 0);
    rooms.startNow(first.match);
    first.match.stop();
    for (const seat of first.match.seats) seat.connected = false;
    const again = join(rooms, 'host', 1, true);
    assert.equal(again.match.joinCode, undefined);
    rooms.startNow(again.match);
    again.match.stop();
  }
});
