// The connection line is only worth a player's attention while they are
// getting in or something is wrong.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isQuietState } from '../src/flow/net-status.ts';

test('the connection line is hidden while the match runs normally', () => {
  assert.equal(isQuietState('in-match', false), true);
  assert.equal(isQuietState('match-complete', false), true);
  assert.equal(isQuietState('spectating', false), true);
});

test('it shows while connecting and in every kind of trouble', () => {
  for (const state of ['connecting', 'waiting', 'reconnecting', 'disconnected', 'error', 'outdated'] as const) {
    assert.equal(isQuietState(state, false), false, state);
  }
});

test('a spectator who asked for a seat is still told why they did not get one', () => {
  assert.equal(isQuietState('spectating', true), false);
});
