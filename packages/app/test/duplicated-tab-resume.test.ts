// #493: a duplicated tab rejected with resume_seat_taken keeps its resume
// token so Retry can still reclaim the seat, while offering "Start a new
// match" to clear this tab's token and join fresh.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OnlineMatchFlow, connectionFailureOverlay, type OnlineMatchContext } from '../src/flow/online-match.ts';
import { MatchSession } from '../src/flow/match-session.ts';
import { createRendererFailureHandling } from '../src/flow/renderer-failure.ts';
import type { ConnectionState, NetMatch, NetMatchEvents } from '../src/net-match.ts';
import type { MatchOverlay, MatchOverlayContent } from '../src/ui/match-overlay.ts';
import { loadResumeToken, saveResumeToken } from '../src/net/resume-token.ts';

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

function installFakeEnv() {
  const keys = ['WebSocket', 'window', 'document', 'location', 'sessionStorage', 'localStorage', 'requestAnimationFrame', 'cancelAnimationFrame'] as const;
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const k of keys) saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));
  FakeWebSocket.instances = [];
  const noop = (): void => {};
  Object.defineProperty(globalThis, 'WebSocket', { configurable: true, writable: true, value: FakeWebSocket });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: { addEventListener: noop, removeEventListener: noop, innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1, screen: { width: 1280, height: 720 } },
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
  (globalThis as Record<string, unknown>).requestAnimationFrame = () => 1;
  (globalThis as Record<string, unknown>).cancelAnimationFrame = () => undefined;

  return {
    restore: () => {
      for (const k of keys) {
        const desc = saved.get(k);
        if (desc) Object.defineProperty(globalThis, k, desc);
        else delete (globalThis as Record<string, unknown>)[k];
      }
    },
  };
}

function createHarness() {
  const overlays: MatchOverlayContent[] = [];
  const calls: Array<{ joinCode: string | undefined; events: NetMatchEvents; tokenAtConstruct: string | null }> = [];
  const matchOverlay = {
    show: (c: MatchOverlayContent) => { overlays.push(c); },
    hide: () => undefined,
  } as unknown as MatchOverlay;
  const noopWidget = () => new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : () => undefined) }) as never;
  const session = new MatchSession();
  const ctx: OnlineMatchContext = {
    session,
    canvasRoot: { innerHTML: '' } as HTMLDivElement,
    audio: noopWidget(),
    hud: noopWidget(),
    isTouchActive: () => false,
    titleScreen: { leave: () => undefined, startScreen: { playerName: 'Tester', selectedCharacterId: 'placeholder' } } as unknown as OnlineMatchContext['titleScreen'],
    preferences: { applyBindings: () => undefined, controllerVibration: true, phoneVibration: true } as unknown as OnlineMatchContext['preferences'],
    touchControls: noopWidget(),
    inMatchButtons: noopWidget(),
    endScreens: { winScreen: { hide: () => undefined }, timedBrawlEndScreen: { hide: () => undefined }, visit: noopWidget() } as unknown as OnlineMatchContext['endScreens'],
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

  const flow = new OnlineMatchFlow(ctx, (_url, events, _audio, _qa, _arena, _requeued, joinCode) => {
    calls.push({ joinCode, events: events!, tokenAtConstruct: loadResumeToken() });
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

test('NetMatch preserves resume token and error detail on resume_seat_taken (#493)', async () => {
  const env = installFakeEnv();
  try {
    const { NetMatch } = await import('../src/net-match.ts');
    saveResumeToken('tab1-seat-token');

    const states: Array<{ state: ConnectionState; detail?: string }> = [];
    const nm = new NetMatch('ws://localhost:9999', {
      onStateChange: (state, detail) => states.push({ state, detail }),
    });
    try {
      nm.connect('Tab2');
      const ws = FakeWebSocket.instances.at(-1)!;
      ws.emit('message', {
        data: JSON.stringify({ t: 'error', code: 'resume_seat_taken', message: 'this seat already has an active connection' }),
      });

      assert.equal(loadResumeToken(), 'tab1-seat-token');
      assert.deepEqual(states.at(-1), {
        state: 'error',
        detail: 'resume_seat_taken: this seat already has an active connection',
      });
      assert.equal(states.some((s) => s.detail === 'connection error'), false);
    } finally {
      nm.stop();
    }
  } finally {
    env.restore();
  }
});

test('resume_seat_taken overlay keeps token for Retry and clears it for Start a new match (#493)', async () => {
  const env = installFakeEnv();
  try {
    const { flow, overlays, calls } = createHarness();
    saveResumeToken('tab1-seat-token');

    await flow.begin(false, 'FRIEND');
    assert.equal(calls[0]!.tokenAtConstruct, 'tab1-seat-token');

    calls[0]!.events.onStateChange?.('error', 'resume_seat_taken: this seat already has an active connection');
    const shown = overlays.at(-1)!;
    assert.equal(shown.title, 'You are already playing in another tab');

    const retry = shown.actions.find((a) => a.label === 'Retry');
    const fresh = shown.actions.find((a) => a.label === 'Start a new match');
    assert.ok(retry, 'expected Retry action');
    assert.ok(fresh, 'expected Start a new match action');

    // Retry keeps token so reclaiming works once the old connection drops.
    retry.onClick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(loadResumeToken(), 'tab1-seat-token');
    assert.equal(calls[1]!.tokenAtConstruct, 'tab1-seat-token');

    // Start a new match clears this tab's token and joins fresh.
    calls[1]!.events.onStateChange?.('error', 'resume_seat_taken: this seat already has an active connection');
    overlays.at(-1)!.actions.find((a) => a.label === 'Start a new match')!.onClick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(loadResumeToken(), null);
    assert.equal(calls[2]!.tokenAtConstruct, null);
    assert.equal(calls[2]!.joinCode, 'FRIEND');

    // Other connection errors remain unchanged.
    const generic = connectionFailureOverlay('error', 'connection error');
    assert.equal(generic.title, 'Could not reach the match server');
  } finally {
    env.restore();
  }
});
