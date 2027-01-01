// #495: welcomed lobby watcher receiving lobby_closed sees "Everyone left this lobby"
// with a Play button, and NetMatch does not overwrite it with disconnected on close.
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
    removeItem: (k: string) => store.delete(k),
    setItem: (k: string, v: string) => store.set(k, v),
  };
}

test('welcomed watcher receiving lobby_closed keeps lobby_closed error and shows Play', async () => {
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

  try {
    const { NetMatch } = await import('../src/net-match.ts');
    const states: Array<{ state: ConnectionState; detail?: string }> = [];
    const nm = new NetMatch('ws://localhost:9999', {
      onStateChange: (state, detail) => states.push({ state, detail }),
    }, undefined, undefined, undefined, undefined, 'ABCD', true);
    nm.connect('Watcher');
    const ws = FakeWebSocket.instances.at(-1)!;
    ws.emit('message', { data: JSON.stringify({ t: 'welcome', slot: -1, resumed: false, joinCode: 'ABCD' }) });
    ws.emit('message', { data: JSON.stringify({ t: 'error', code: 'lobby_closed', message: 'everyone left this lobby' }) });
    nm.stop();

    assert.deepEqual(states.at(-1), { state: 'error', detail: 'lobby_closed: everyone left this lobby' });
    assert.equal(states.some((s) => s.state === 'disconnected'), false);

    const copy = connectionFailureOverlay('error', 'lobby_closed: everyone left this lobby');
    assert.equal(copy.title, 'Everyone left this lobby');

    const overlays: MatchOverlayContent[] = [];
    const calls: Array<{ spectate: boolean | undefined; joinCode: string | undefined; events: NetMatchEvents }> = [];
    const matchOverlay = { show: (c: MatchOverlayContent) => overlays.push(c), hide: () => undefined } as unknown as MatchOverlay;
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
    const flow = new OnlineMatchFlow(ctx, (_u, events, _a, _q, _ar, _r, joinCode, spectate) => {
      calls.push({ spectate, joinCode, events: events! });
      return { input: {}, renderer: { destroy: () => undefined }, init: () => Promise.resolve(), connect: () => undefined, stop: () => undefined } as unknown as NetMatch;
    });
    await flow.begin(false, 'ABCD', true);
    calls[0]!.events.onStateChange?.('error', 'lobby_closed: everyone left this lobby');
    const shown = overlays.at(-1)!;
    assert.equal(shown.title, 'Everyone left this lobby');
    const play = shown.actions.find((a) => a.label === 'Play');
    assert.ok(play, 'expected Play button when lobby closes');
    play.onClick();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(calls.length, 2);
    assert.equal(calls[1]!.spectate, false);
    assert.equal(calls[1]!.joinCode, undefined);
  } finally {
    for (const k of keys) {
      const desc = saved.get(k);
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete (globalThis as Record<string, unknown>)[k];
    }
  }
});
