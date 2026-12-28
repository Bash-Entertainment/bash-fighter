// The connection line is only worth a player's attention while they are
// getting in or something is wrong.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isQuietState, NetStatus } from '../src/flow/net-status.ts';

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

test('"Reconnected" stays up when the restarted match reports in right after it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const g = globalThis as unknown as Record<string, unknown>;
  const saved = { document: g.document, window: g.window };
  t.after(() => Object.assign(g, saved));
  const elements: { textContent: string; hidden: boolean }[] = [];
  g.window = globalThis;
  g.document = {
    createElement: () => {
      const el = {
        textContent: '',
        hidden: true,
        dataset: {},
        setAttribute() {},
        classList: {
          add: () => { el.hidden = true; },
          remove: () => { el.hidden = false; },
          toggle: (_: string, on: boolean) => { el.hidden = on; },
        },
      };
      elements.push(el);
      return el;
    },
  };
  const status = new NetStatus({ appendChild() {} } as unknown as HTMLElement);
  const line = elements[0]!;
  status.set('reconnecting', 'attempt 1');
  status.set('in-match', 'reconnected');
  status.set('in-match');
  assert.equal(line.hidden, false);
  assert.equal(line.textContent, 'Reconnected');
  t.mock.timers.tick(3000);
  assert.equal(line.hidden, true);
  status.set('reconnecting', 'attempt 1');
  assert.equal(line.hidden, false);
});
