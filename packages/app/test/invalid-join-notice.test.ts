// Behaviour test for #496: an invalid ?join= invite code must keep its
// fallback notice readable across connecting/waiting states until the match
// starts, and must not linger into the next match or appear on valid links.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { followInviteLink } from '../src/flow/invite-links.ts';
import { OnlineMatchFlow, type OnlineMatchContext } from '../src/flow/online-match.ts';
import { MatchSession } from '../src/flow/match-session.ts';
import { createRendererFailureHandling } from '../src/flow/renderer-failure.ts';
import type { NetMatch, NetMatchEvents } from '../src/net-match.ts';
import type { MatchOverlay } from '../src/ui/match-overlay.ts';
import type { NetStatus } from '../src/flow/net-status.ts';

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
      setItem: (k: string, v: string) => { store.set(k, String(v)); },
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
  const statusCalls: Array<{ state: string; detail: string | undefined }> = [];
  const waitingNotices: Array<string | undefined> = [];
  const eventsList: NetMatchEvents[] = [];
  const netStatus = {
    set: (state: string, detail?: string) => { statusCalls.push({ state, detail }); },
    hideMode: () => undefined,
    showMode: () => undefined,
    modeName: '',
  } as unknown as NetStatus;
  const waitingScreen = {
    show: () => undefined,
    showConnecting: () => undefined,
    hide: () => undefined,
    setMode: () => undefined,
    setSpectating: () => undefined,
    setShareLink: () => undefined,
    setCount: () => undefined,
    setNotice: (notice: string | undefined) => { waitingNotices.push(notice); },
  } as unknown as OnlineMatchContext['waitingScreen'];
  const matchOverlay = { show: () => undefined, hide: () => undefined } as unknown as MatchOverlay;
  const ctx: OnlineMatchContext = {
    session: new MatchSession(),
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
    netStatus,
    waitingScreen,
    feedbackPanel: noopWidget(),
  };

  const flow = new OnlineMatchFlow(ctx, ((_url, events) => {
    eventsList.push(events!);
    return {
      input: {},
      renderer: { destroy: () => undefined },
      init: () => Promise.resolve(),
      connect: () => undefined,
      stop: () => undefined,
      localSlot: () => 0,
    } as unknown as NetMatch;
  }));

  return { flow, netStatus, statusCalls, waitingNotices, eventsList };
}

const EXPECTED = "That link's code wasn't valid. Joining the next public match";

test('invalid ?join=AB keeps notice visible through connecting and waiting, then clears for next match', async () => {
  const env = installFakeBrowserEnv();
  try {
    const { flow, netStatus, statusCalls, waitingNotices, eventsList } = createHarness();
    followInviteLink('?join=AB', flow, netStatus);
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.equal(eventsList.length, 1);
    const events = eventsList[0]!;

    events.onStateChange?.('connecting');
    assert.deepEqual(statusCalls.at(-1), { state: 'connecting', detail: EXPECTED });
    assert.equal(waitingNotices.at(-1), EXPECTED);

    events.onLobby?.(1, 20, 120, 'Timed Brawl');
    assert.equal(statusCalls.at(-1)?.state, 'waiting');
    assert.match(statusCalls.at(-1)?.detail ?? '', new RegExp(EXPECTED.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.equal(waitingNotices.at(-1), EXPECTED);

    events.onStateChange?.('in-match');
    assert.deepEqual(statusCalls.at(-1), { state: 'in-match', detail: undefined });
    assert.equal(waitingNotices.at(-1), undefined);

    // Next match after it must not show the notice.
    await flow.begin(true);
    eventsList[1]!.onStateChange?.('connecting');
    assert.deepEqual(statusCalls.at(-1), { state: 'connecting', detail: undefined });
    assert.equal(waitingNotices.at(-1), undefined);
  } finally {
    env.restore();
  }
});

test('valid ?join=ABCD and normal matches never show the invalid join notice', async () => {
  const env = installFakeBrowserEnv();
  try {
    const { flow, netStatus, statusCalls, waitingNotices, eventsList } = createHarness();
    followInviteLink('?join=ABCD', flow, netStatus);
    await new Promise((resolve) => setTimeout(resolve, 0));
    eventsList[0]!.onStateChange?.('connecting');
    eventsList[0]!.onLobby?.(1, 20, 120, 'Timed Brawl');
    assert.equal(waitingNotices.every((n) => n === undefined), true);
    assert.equal(statusCalls.some((c) => (c.detail ?? '').includes("wasn't valid")), false);

    await flow.begin(false);
    eventsList[1]!.onStateChange?.('connecting');
    assert.equal(waitingNotices.at(-1), undefined);
    assert.deepEqual(statusCalls.at(-1), { state: 'connecting', detail: undefined });
  } finally {
    env.restore();
  }
});

test('status chip and waiting notice wrap safely on a 390px phone screen', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  assert.match(css, /#net-status\s*\{[^}]*max-width:\s*calc\(100vw - 24px\);[^}]*overflow-wrap:\s*anywhere;/);
  assert.match(css, /\.waiting-notice\s*\{[^}]*max-width:\s*min\(360px,\s*calc\(100% - 32px\)\);[^}]*overflow-wrap:\s*anywhere;/);
});
