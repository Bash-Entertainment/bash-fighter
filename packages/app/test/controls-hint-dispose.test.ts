import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ControlsHint } from '../src/ui/controls-hint.ts';
import { OnlineMatchFlow } from '../src/flow/online-match.ts';

function withFakeHintDom<T>(fn: (controls: {
  windowListeners: Map<string, Set<() => void>>;
  timers: Map<number, { fn: () => void; cleared: boolean }>;
  elClasses: Set<string>;
}) => T): T {
  const keys = ['location', 'document', 'window', 'localStorage', 'setTimeout', 'clearTimeout'] as const;
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const k of keys) saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));

  const elClasses = new Set(['hidden']);
  const element = {
    classList: {
      contains: (name: string) => elClasses.has(name),
      add: (...names: string[]) => names.forEach((n) => elClasses.add(n)),
      remove: (...names: string[]) => names.forEach((n) => elClasses.delete(n)),
      toggle: (name: string, force?: boolean) => {
        const next = force ?? !elClasses.has(name);
        if (next) elClasses.add(name);
        else elClasses.delete(name);
        return next;
      },
    },
    textContent: '',
    id: '',
  };

  const windowListeners = new Map<string, Set<() => void>>();
  let nextTimerId = 1;
  const timers = new Map<number, { fn: () => void; cleared: boolean }>();

  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => element },
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      addEventListener: (type: string, cb: () => void) => {
        let set = windowListeners.get(type);
        if (!set) {
          set = new Set();
          windowListeners.set(type, set);
        }
        set.add(cb);
      },
      removeEventListener: (type: string, cb: () => void) => {
        windowListeners.get(type)?.delete(cb);
      },
    },
  });
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { search: '' } });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => null, setItem: () => undefined },
  });
  Object.defineProperty(globalThis, 'setTimeout', {
    configurable: true,
    value: (cb: () => void) => {
      const id = nextTimerId++;
      timers.set(id, { fn: cb, cleared: false });
      return id;
    },
  });
  Object.defineProperty(globalThis, 'clearTimeout', {
    configurable: true,
    value: (id: number) => {
      const entry = timers.get(id);
      if (entry) entry.cleared = true;
    },
  });

  try {
    return fn({ windowListeners, timers, elClasses });
  } finally {
    for (const k of keys) {
      const desc = saved.get(k);
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete (globalThis as Record<string, unknown>)[k];
    }
  }
}

test('ControlsHint.dispose() is idempotent and prevents pending timers or inputs from restoring the hint', () => {
  withFakeHintDom(({ windowListeners, timers, elClasses }) => {
    const hint = new ControlsHint({ appendChild: () => undefined } as unknown as HTMLElement);
    hint.maybeShow(false);
    assert.equal(hint.isVisible, true);

    // Simulate movement before match ends so ATTACK_NEXT_MAX_MS timer is queued.
    for (const cb of windowListeners.get('keydown') ?? []) cb();
    assert.equal(elClasses.has('urgent'), true);
    assert.equal(hint.isVisible, true);

    const queuedCallbacks = [...timers.values()].map((entry) => entry.fn);
    assert.ok(queuedCallbacks.length >= 1);

    // Disposing twice must be safe and clean up classes & timers.
    hint.dispose();
    hint.dispose();
    assert.equal(hint.isVisible, false);
    assert.equal(elClasses.has('hidden'), true);
    assert.equal(elClasses.has('urgent'), false);
    for (const entry of timers.values()) assert.equal(entry.cleared, true);
    assert.equal(windowListeners.get('keydown')?.size ?? 0, 0);

    // Even if an already-scheduled timer callback runs late, the hint stays hidden.
    for (const cb of queuedCallbacks) cb();
    assert.equal(hint.isVisible, false);
  });
});

test('OnlineMatchFlow disposes controlsHint at match end, on elimination, and when leaving/restarting', () => {
  withFakeHintDom(() => {
    const hint = new ControlsHint({ appendChild: () => undefined } as unknown as HTMLElement);
    const noop = () => undefined;
    const fakeCtx = {
      session: {
        lastMatchWasOnline: false,
        nextGeneration: () => 1,
        isCurrent: () => false,
        stopNetMatch: noop,
        hasOpenPanel: () => false,
        onPanelChange: () => noop,
        match: null,
        netMatch: {
          nameFor: () => 'Bot',
          localSlot: () => 0,
          localCharacterId: () => null,
          hasGivenInput: () => false,
          localInputTicks: () => 0,
          currentSnapshots: () => [],
        },
      },
      canvasRoot: {},
      audio: { play: noop, playVictory: noop, setMuted: noop, isMuted: () => false, startLobbyMusic: noop, stopLobbyMusic: noop },
      hud: { show: noop, hide: noop, update: noop, setTrailHint: noop },
      matchOverlay: { show: noop, hide: noop, isVisible: false, announceWinner: noop },
      spectatorBanner: { show: noop, hide: noop },
      titleScreen: { leave: noop, startScreen: { selectedCharacterId: 'placeholder' } },
      endScreens: {
        visit: { shown: noop },
        winScreen: { hide: noop, show: noop, autoContinueEnabled: false, otherFighter: { offer: noop } },
        timedBrawlEndScreen: { hide: noop, show: noop, autoContinueEnabled: false, otherFighter: { offer: noop } },
      },
      inMatchButtons: { showAll: noop, showForSeat: noop, hideAll: noop },
      touchControls: { show: noop, hide: noop, source: {} },
      controlsHint: hint,
      itemPickupCaption: { clear: noop, pickup: noop, release: noop, update: noop },
      isTouchActive: () => false,
      preferences: { applyBindings: noop },
      rendererFailure: { events: {}, initWithTimeout: async () => false },
      spectateChip: { show: noop, hide: noop },
      eliminationRatingOffer: { reset: noop, claim: () => false },
      eliminationRatingPanel: { show: noop, hide: noop, dockAboveChip: noop },
      matchIntro: { show: noop, hide: noop },
      startCountdown: { show: noop },
      attackHint: { dismiss: noop, reset: noop, update: () => false },
      netStatus: { set: noop, hideMode: noop, showMode: noop, modeName: 'online' },
      waitingScreen: { show: noop, showConnecting: noop, hide: noop, setMode: noop, setSpectating: noop, setShareLink: noop, setCount: noop },
      feedbackPanel: { show: noop },
    };

    const flow = new OnlineMatchFlow(fakeCtx as unknown as ConstructorParameters<typeof OnlineMatchFlow>[0]);
    const internal = flow as unknown as {
      onMatchOver: (w: number | null, r: boolean, l?: number[], s?: unknown) => void;
      onEliminated: (placement: number, total: number) => void;
      onStateChange: (s: string) => void;
      clearSpectateStallTimer: () => void;
    };

    try {
      // Showing hint during match, then ending match hides it before results screen shows.
      hint.maybeShow(false);
      assert.equal(hint.isVisible, true);
      internal.onMatchOver(0, true);
      assert.equal(hint.isVisible, false);

      // Showing hint then hitting elimination overlay hides it.
      hint.maybeShow(false);
      assert.equal(hint.isVisible, true);
      internal.onEliminated(5, 20);
      assert.equal(hint.isVisible, false);

      // Showing hint then hitting disconnected overlay hides it.
      hint.maybeShow(false);
      assert.equal(hint.isVisible, true);
      internal.onStateChange('disconnected');
      assert.equal(hint.isVisible, false);
    } finally {
      internal.clearSpectateStallTimer();
    }
  });
});

test('local-match flow disposes controlsHint at match start and in onMatchOver', () => {
  const localSrc = readFileSync(new URL('../src/flow/local-match.ts', import.meta.url), 'utf8');
  const onMatchOverIdx = localSrc.indexOf('onMatchOver:');
  assert.ok(onMatchOverIdx > 0);
  assert.ok(localSrc.slice(0, onMatchOverIdx).includes('controlsHint.dispose()'));
  assert.ok(localSrc.slice(onMatchOverIdx).includes('controlsHint.dispose()'));
});
