// #494: server rejection codes surface their own clear message and action
// instead of getting overwritten by the generic close/connection-error fallback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OnlineMatchFlow, connectionFailureOverlay, type OnlineMatchContext } from '../src/flow/online-match.ts';
import { MatchSession } from '../src/flow/match-session.ts';
import { createRendererFailureHandling } from '../src/flow/renderer-failure.ts';
import type { ConnectionState, NetMatch, NetMatchEvents } from '../src/net-match.ts';
import type { MatchOverlay, MatchOverlayContent } from '../src/ui/match-overlay.ts';

type Listener = (ev: { data?: unknown }) => void;

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  readonly url: string;
  binaryType = '';
  sent: string[] = [];
  closed = false;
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
    this.closed = true;
    // Simulate a real browser WebSocket firing close right after server/client close.
    this.emit('close');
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
  const noop = (): void => {};
  Object.defineProperty(globalThis, 'WebSocket', { configurable: true, writable: true, value: FakeWebSocket });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      addEventListener: noop,
      removeEventListener: noop,
      innerWidth: 1280,
      innerHeight: 720,
      devicePixelRatio: 1,
      screen: { width: 1280, height: 720 },
    },
  });
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    writable: true,
    value: { hidden: false, referrer: '', addEventListener: noop, removeEventListener: noop },
  });
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    writable: true,
    value: { protocol: 'http:', host: 'localhost:3000', search: '', hostname: 'localhost', origin: 'http://localhost:3000' },
  });
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, writable: true, value: makeStorage() });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: makeStorage() });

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

function noopWidget(): never {
  return new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : () => undefined) }) as never;
}

function createFlowHarness() {
  const overlays: MatchOverlayContent[] = [];
  const calls: Array<{ joinCode: string | undefined; spectate: boolean | undefined; events: NetMatchEvents }> = [];
  const matchOverlay = {
    show: (content: MatchOverlayContent) => {
      overlays.push(content);
    },
    hide: () => undefined,
  } as unknown as MatchOverlay;

  const session = new MatchSession();
  const ctx: OnlineMatchContext = {
    session,
    canvasRoot: { innerHTML: '' } as HTMLDivElement,
    audio: noopWidget(),
    hud: noopWidget(),
    isTouchActive: () => false,
    titleScreen: {
      leave: () => undefined,
      startScreen: { playerName: 'Tester', selectedCharacterId: 'placeholder' },
    } as unknown as OnlineMatchContext['titleScreen'],
    preferences: { applyBindings: () => undefined, controllerVibration: true, phoneVibration: true } as unknown as OnlineMatchContext['preferences'],
    touchControls: noopWidget(),
    inMatchButtons: noopWidget(),
    endScreens: {
      winScreen: { hide: () => undefined },
      timedBrawlEndScreen: { hide: () => undefined },
      visit: noopWidget(),
    } as unknown as OnlineMatchContext['endScreens'],
    spectatorBanner: noopWidget(),
    itemPickupCaption: noopWidget(),
    controlsHint: noopWidget(),
    matchOverlay,
    rendererFailure: createRendererFailureHandling(matchOverlay),
    spectateChip: noopWidget(),
    eliminationRatingOffer: noopWidget(),
    eliminationRatingPanel: noopWidget(),
    matchIntro: noopWidget(),
    startCountdown: noopWidget(),
    attackHint: noopWidget(),
    netStatus: noopWidget(),
    waitingScreen: noopWidget(),
    feedbackPanel: noopWidget(),
  };

  const flow = new OnlineMatchFlow(ctx, (_url, events, _audio, _qa, _arena, _requeued, joinCode, spectate) => {
    calls.push({ joinCode, spectate, events: events! });
    return {
      input: {},
      renderer: { destroy: () => undefined },
      init: () => Promise.resolve(),
      connect: () => undefined,
      stop: () => undefined,
    } as unknown as NetMatch;
  });

  return { flow, overlays, calls };
}

test('connectionFailureOverlay maps known server codes and preserves unreachable fallback', () => {
  const noSpectate = connectionFailureOverlay('error', 'no_match_to_spectate: no match is currently available to spectate');
  assert.equal(noSpectate.title, 'No match to watch right now');

  const full = connectionFailureOverlay('error', 'match_full: match is full');
  assert.equal(full.title, 'This match is full');

  const unreachable = connectionFailureOverlay('error', 'connection error');
  assert.equal(unreachable.title, 'Could not reach the match server');

  const defaultErr = connectionFailureOverlay('error');
  assert.equal(defaultErr.title, 'Could not reach the match server');
});

test('no_match_to_spectate shows specific copy and a Play button that joins instead of spectating', async () => {
  const g = globalThis as Record<string, unknown>;
  const prevRaf = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
  const prevCaf = Object.getOwnPropertyDescriptor(globalThis, 'cancelAnimationFrame');
  const prevLoc = Object.getOwnPropertyDescriptor(globalThis, 'location');
  g.requestAnimationFrame = () => 1;
  g.cancelAnimationFrame = () => undefined;
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { protocol: 'http:', host: 'localhost:3000', search: '?watch=ABCD', origin: 'http://localhost:3000' },
  });

  try {
    const { flow, overlays, calls } = createFlowHarness();
    await flow.begin(false, 'ABCD', true);
    assert.equal(calls.length, 1);

    calls[0]!.events.onStateChange?.('error', 'no_match_to_spectate: no match is currently available to spectate');
    const shown = overlays.at(-1)!;
    assert.equal(shown.title, 'No match to watch right now');
    const play = shown.actions.find((a) => a.label === 'Play');
    assert.ok(play, 'expected a Play button on no_match_to_spectate overlay');

    play.onClick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(calls.length, 2);
    assert.equal(calls[1]!.spectate, false);
    assert.equal(calls[1]!.joinCode, undefined);

    calls[1]!.events.onStateChange?.('error', 'connection error');
    assert.equal(overlays.at(-1)!.title, 'Could not reach the match server');
  } finally {
    if (prevRaf) Object.defineProperty(globalThis, 'requestAnimationFrame', prevRaf);
    else delete g.requestAnimationFrame;
    if (prevCaf) Object.defineProperty(globalThis, 'cancelAnimationFrame', prevCaf);
    else delete g.cancelAnimationFrame;
    if (prevLoc) Object.defineProperty(globalThis, 'location', prevLoc);
    else delete g.location;
  }
});

test('NetMatch close after a server error does not overwrite it with connection error or disconnected', async () => {
  await withFakeEnv((NetMatch) => {
    const events: Array<{ state: ConnectionState; detail?: string }> = [];
    const match = new NetMatch('ws://localhost:9999', {
      onStateChange: (state, detail) => events.push({ state, detail }),
    });
    try {
      match.connect('Watcher');
      const ws = FakeWebSocket.instances.at(-1)!;
      ws.emit('message', {
        data: JSON.stringify({
          t: 'error',
          code: 'no_match_to_spectate',
          message: 'no match is currently available to spectate',
        }),
      });
      assert.deepEqual(events.at(-1), {
        state: 'error',
        detail: 'no_match_to_spectate: no match is currently available to spectate',
      });
      assert.equal(events.filter((e) => e.detail === 'connection error' || e.state === 'disconnected').length, 0);
    } finally {
      match.stop();
    }
  });
});
