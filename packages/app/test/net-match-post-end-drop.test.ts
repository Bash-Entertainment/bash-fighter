import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ConnectionState } from '../src/net-match.ts';

type Listener = (ev: { data?: unknown }) => void;

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  readonly url: string;
  binaryType = '';
  sent: string[] = [];
  private listeners = new Map<string, Listener[]>();

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  addEventListener(type: string, cb: Listener): void {
    const list = this.listeners.get(type) ?? [];
    list.push(cb);
    this.listeners.set(type, list);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(): void {
    // Closing from client side does not emit 'close' unless the test
    // simulates a transport drop explicitly.
  }

  emit(type: string, ev: { data?: unknown } = {}): void {
    for (const cb of this.listeners.get(type) ?? []) {
      cb(ev);
    }
  }
}

function makeStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => [...store.keys()][i] ?? null,
    removeItem: (k: string) => {
      store.delete(k);
    },
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
}

async function withFakeEnv(run: (NetMatchCtor: typeof import('../src/net-match.ts').NetMatch) => void): Promise<void> {
  const keys = ['WebSocket', 'window', 'document', 'location', 'sessionStorage', 'localStorage'] as const;
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const k of keys) {
    saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
  }

  FakeWebSocket.instances = [];
  const sessionStorage = makeStorage();
  const localStorage = makeStorage();
  const noop = (): void => {};

  const overrides: Record<string, unknown> = {
    WebSocket: FakeWebSocket,
    window: {
      addEventListener: noop,
      removeEventListener: noop,
      innerWidth: 1280,
      innerHeight: 720,
      devicePixelRatio: 1,
      screen: { width: 1280, height: 720 },
    },
    document: {
      hidden: false,
      referrer: '',
      addEventListener: noop,
      removeEventListener: noop,
    },
    location: { search: '', hostname: 'localhost' },
    sessionStorage,
    localStorage,
  };

  for (const [k, value] of Object.entries(overrides)) {
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value });
  }

  try {
    const { NetMatch } = await import('../src/net-match.ts');
    run(NetMatch);
  } finally {
    for (const k of keys) {
      const desc = saved.get(k);
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete (globalThis as Record<string, unknown>)[k];
    }
  }
}

test('a connection dropped before the lobby arrives reports disconnected and error', async () => {
  await withFakeEnv((NetMatch) => {
    const states: ConnectionState[] = [];
    const match = new NetMatch('ws://localhost:9999', {
      onStateChange: (s) => states.push(s),
    });

    try {
      match.connect('Tester');
      const ws = FakeWebSocket.instances.at(-1)!;
      ws.emit('message', {
        data: JSON.stringify({ t: 'welcome', slot: 0, resumed: false, resumeToken: 'tok-wait' }),
      });
      assert.deepEqual(states, ['connecting', 'waiting']);

      ws.emit('error');
      ws.emit('close');
      assert.deepEqual(states, ['connecting', 'waiting', 'error', 'disconnected']);
    } finally {
      match.stop();
    }
  });
});

test('a dropped connection after the match has ended stays quiet and leaves results alone', async () => {
  await withFakeEnv((NetMatch) => {
    const states: ConnectionState[] = [];
    let matchOverCalls = 0;
    const match = new NetMatch('ws://localhost:9999', {
      onStateChange: (s) => states.push(s),
      onMatchOver: () => {
        matchOverCalls++;
      },
    });

    try {
      match.connect('Tester');
      const ws = FakeWebSocket.instances.at(-1)!;
      ws.emit('message', {
        data: JSON.stringify({ t: 'welcome', slot: 0, resumed: false, resumeToken: 'tok-live' }),
      });
      ws.emit('message', {
        data: JSON.stringify({ t: 'matchEnd', winner: 0, resolved: true, leaderboard: [0, 1] }),
      });
      assert.equal(matchOverCalls, 1);
      const countBeforeDrop = states.length;

      ws.emit('error');
      ws.emit('close');
      assert.equal(states.length, countBeforeDrop, `expected no state changes after matchEnd, got ${states.slice(countBeforeDrop).join(', ')}`);
      assert.equal(match.isOver(), true);
    } finally {
      match.stop();
    }
  });
});

test('a mid-match drop before the match ends still schedules reconnect instead of disconnecting', async () => {
  await withFakeEnv((NetMatch) => {
    const states: ConnectionState[] = [];
    const match = new NetMatch('ws://localhost:9999', {
      onStateChange: (s) => states.push(s),
    });

    try {
      match.connect('Tester');
      const ws = FakeWebSocket.instances.at(-1)!;
      ws.emit('message', {
        data: JSON.stringify({ t: 'welcome', slot: 0, resumed: false, resumeToken: 'tok-mid' }),
      });
      // Mark matchStarted via a minimal matchStart message using an internal stub
      // only for renderer/loop? Test with real matchStart first if possible, or verify
      // error + close while matchStarted is simulated:
      (match as unknown as { matchStarted: boolean }).matchStarted = true;

      ws.emit('error');
      assert.deepEqual(states, ['connecting', 'waiting']);

      ws.emit('close');
      assert.deepEqual(states, ['connecting', 'waiting', 'reconnecting']);
    } finally {
      match.stop();
    }
  });
});

test('a drop in a private lobby goes back to that lobby, by seat first and by code once the seat is gone', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await withFakeEnv((NetMatch) => {
    const states: ConnectionState[] = [];
    const match = new NetMatch(
      'ws://localhost:9999',
      { onStateChange: (s) => states.push(s) },
      undefined, undefined, undefined, undefined,
      'ABCD',
    );
    const latest = (): FakeWebSocket => FakeWebSocket.instances.at(-1)!;
    const receive = (msg: object): void => latest().emit('message', { data: JSON.stringify(msg) });
    const helloSent = (): Record<string, unknown> => {
      latest().emit('open');
      return JSON.parse(latest().sent[0]!);
    };

    try {
      match.connect('Host');
      receive({ t: 'welcome', slot: 0, resumed: false, resumeToken: 'tok-host', joinCode: 'ABCD' });
      receive({ t: 'lobby', players: 1, capacity: 20, minimum: 2, countdownTicks: 9000 });

      latest().emit('close');
      assert.equal(states.at(-1), 'reconnecting');
      t.mock.timers.tick(1000);
      assert.equal(helloSent().resume, 'tok-host');

      receive({ t: 'error', code: 'resume_invalid', message: '' });
      const fresh = helloSent();
      assert.equal(fresh.resume, undefined);
      assert.equal(fresh.joinCode, 'ABCD');
    } finally {
      match.stop();
    }
  });
});

test('a failed first connection before welcome keeps error and does not emit disconnected', async () => {
  await withFakeEnv((NetMatch) => {
    const states: ConnectionState[] = [];
    const match = new NetMatch('ws://localhost:9999', {
      onStateChange: (s) => states.push(s),
    });

    try {
      match.connect('Tester');
      const ws = FakeWebSocket.instances.at(-1)!;
      ws.emit('error');
      ws.emit('close');
      assert.deepEqual(states, ['connecting', 'error']);
    } finally {
      match.stop();
    }
  });
});

test('a pre-welcome close without an error event still finishes in error', async () => {
  await withFakeEnv((NetMatch) => {
    const states: ConnectionState[] = [];
    const match = new NetMatch('ws://localhost:9999', {
      onStateChange: (s) => states.push(s),
    });

    try {
      match.connect('Tester');
      const ws = FakeWebSocket.instances.at(-1)!;
      ws.emit('close');
      assert.deepEqual(states, ['connecting', 'error']);
    } finally {
      match.stop();
    }
  });
});

test('unreachable server overlay uses distinct copy without claiming a match ended', async () => {
  const { connectionFailureOverlay } = await import('../src/flow/online-match.ts');
  const errCopy = connectionFailureOverlay('error');
  assert.equal(errCopy.title, 'Could not reach the match server');
  assert.doesNotMatch(errCopy.message, /last match is over/i);

  const dropCopy = connectionFailureOverlay('disconnected');
  assert.equal(dropCopy.title, 'Disconnected from the match');
  assert.match(dropCopy.message, /last match is over/i);
});
