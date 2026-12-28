import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sessionEndReason, type SessionEndConnLike } from '../src/session-telemetry.ts';
import type { Match } from '../src/match.ts';

function reason(leftAtTick: number | undefined, match: object, seat: object): string {
  return sessionEndReason(
    { slot: 0, leftAtTick } as unknown as SessionEndConnLike,
    { tick: 3600, phase: 'ended', endCause: 'resolved', seats: [seat], ...match } as unknown as Match,
  );
}
const standing = { eliminated: false, eliminatedAtTick: null };
const outAt = (tick: number) => ({ eliminated: true, eliminatedAtTick: tick });

test('a player who left before the match ended on its own did not stay to the end', () => {
  assert.equal(reason(3000, {}, standing), 'disconnected');
});

test('a player who was there at the end stayed, whether or not a leave tick was recorded', () => {
  assert.equal(reason(undefined, {}, standing), 'matchEnded');
  assert.equal(reason(3600, {}, standing), 'matchEnded');
});

test('an elimination counts only if it happened while the player was there', () => {
  assert.equal(reason(3000, {}, outAt(2500)), 'eliminated');
  assert.equal(reason(3000, {}, outAt(3200)), 'disconnected');
  assert.equal(reason(undefined, {}, outAt(2500)), 'eliminated');
});

test('a match abandoned by everybody never counts as finished', () => {
  assert.equal(reason(undefined, { endCause: 'abandoned_by_humans' }, standing), 'disconnected');
});
