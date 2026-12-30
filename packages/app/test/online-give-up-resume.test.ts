// Giving up during reconnect (#413): clicking "Give up and start a new
// match" must clear the stored resume token before starting the next match
// so the next hello has no `resume`, while keeping a friends-lobby joinCode.
// Clicking Retry on a failure overlay keeps the resume token as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OnlineMatchFlow, type OnlineMatchContext } from '../src/flow/online-match.ts';
import { MatchSession } from '../src/flow/match-session.ts';
import { createRendererFailureHandling } from '../src/flow/renderer-failure.ts';
import type { NetMatch, NetMatchEvents } from '../src/net-match.ts';
import type { MatchOverlay, MatchOverlayContent } from '../src/ui/match-overlay.ts';
import { loadResumeToken, saveResumeToken } from '../src/net/resume-token.ts';

function noopWidget(): never {
  return new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : () => undefined) }) as never;
}

function installFakeBrowserEnv(): { restore: () => void } {
  const g = globalThis as Record<string, unknown>;
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  const prevLoc = Object.getOwnPropertyDescriptor(globalThis, 'location');
  const prevRaf = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
  const prevCaf = Object.getOwnPropertyDescriptor(globalThis, 'cancelAnimationFrame');
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  });
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { protocol: 'http:', host: 'localhost:3000', search: '', origin: 'http://localhost:3000' },
  });
  g.requestAnimationFrame = () => 1;
  g.cancelAnimationFrame = () => undefined;
  return {
    restore: () => {
      if (prevStorage) Object.defineProperty(globalThis, 'sessionStorage', prevStorage);
      else delete g.sessionStorage;
      if (prevLoc) Object.defineProperty(globalThis, 'location', prevLoc);
      else delete g.location;
      if (prevRaf) Object.defineProperty(globalThis, 'requestAnimationFrame', prevRaf);
      else delete g.requestAnimationFrame;
      if (prevCaf) Object.defineProperty(globalThis, 'cancelAnimationFrame', prevCaf);
      else delete g.cancelAnimationFrame;
    },
  };
}

function createHarness() {
  const overlayShows: MatchOverlayContent[] = [];
  const calls: Array<{ joinCode: string | undefined; events: NetMatchEvents; tokenAtConstruct: string | null }> = [];
  const matchOverlay = {
    show: (content: MatchOverlayContent) => { overlayShows.push(content); },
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

  const flow = new OnlineMatchFlow(ctx, ((_url, events, _audio, _qa, _arena, _requeued, joinCode) => {
    calls.push({ joinCode, events: events!, tokenAtConstruct: loadResumeToken() });
    return {
      input: {},
      renderer: { destroy: () => undefined },
      init: () => Promise.resolve(),
      connect: () => undefined,
      stop: () => undefined,
    } as unknown as NetMatch;
  }));

  return { flow, overlayShows, calls };
}

test('"Give up and start a new match" clears resume token and preserves requestedJoinCode (#413)', async () => {
  const env = installFakeBrowserEnv();
  try {
    const { flow, overlayShows, calls } = createHarness();
    saveResumeToken('old-seat-token');

    await flow.begin(false, 'FRIEND');
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.tokenAtConstruct, 'old-seat-token');

    calls[0]!.events.onStateChange?.('reconnecting');
    const giveUp = overlayShows.at(-1)?.actions.find((a) => a.label === 'Give up and start a new match');
    assert.ok(giveUp, 'expected reconnecting overlay to expose Give up action');

    giveUp.onClick();
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(loadResumeToken(), null, 'stored resume token must be cleared before reconnecting');
    assert.equal(calls.length, 2);
    assert.equal(calls[1]!.tokenAtConstruct, null, 'new NetMatch must not observe the old resume token');
    assert.equal(calls[1]!.joinCode, 'FRIEND', 'friends-lobby join code must stay intact');
  } finally {
    env.restore();
  }
});

test('Retry keeps the stored resume token and requestedJoinCode intact (#413)', async () => {
  const env = installFakeBrowserEnv();
  try {
    const { flow, overlayShows, calls } = createHarness();
    saveResumeToken('keep-seat-token');

    await flow.begin(false, 'FRIEND');
    calls[0]!.events.onStateChange?.('disconnected');
    const retry = overlayShows.at(-1)?.actions.find((a) => a.label === 'Retry');
    assert.ok(retry, 'expected disconnected overlay to expose Retry action');

    retry.onClick();
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(loadResumeToken(), 'keep-seat-token');
    assert.equal(calls.length, 2);
    assert.equal(calls[1]!.tokenAtConstruct, 'keep-seat-token');
    assert.equal(calls[1]!.joinCode, 'FRIEND');
  } finally {
    env.restore();
  }
});
