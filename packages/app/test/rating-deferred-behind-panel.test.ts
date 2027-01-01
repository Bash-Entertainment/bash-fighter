// #476: the "How was the match?" question must never appear on top of the
// Controls or Moves panel. Online elimination fires while either panel can
// be open, so the rating offer waits for the panel to close, then shows
// with the same arguments; if the match ends first, the waiting offer is
// forgotten. No jsdom here, so the widgets are small recording fakes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OnlineMatchFlow, type OnlineMatchContext } from '../src/flow/online-match.ts';
import { MatchSession } from '../src/flow/match-session.ts';

interface Shown {
  mode: string;
  placement: number;
  trigger: string;
  autoHideMs: number;
}

function noopWidget(): never {
  return new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : () => undefined) }) as never;
}

function createHarness() {
  const shown: Shown[] = [];
  const claims: number[] = [];
  const session = new MatchSession();
  const ctx = {
    session,
    canvasRoot: { innerHTML: '' } as HTMLDivElement,
    audio: noopWidget(),
    hud: noopWidget(),
    isTouchActive: () => false,
    titleScreen: noopWidget(),
    preferences: noopWidget(),
    touchControls: noopWidget(),
    inMatchButtons: noopWidget(),
    endScreens: noopWidget(),
    spectatorBanner: noopWidget(),
    itemPickupCaption: noopWidget(),
    controlsHint: noopWidget(),
    matchOverlay: noopWidget(),
    rendererFailure: { events: {}, initWithTimeout: async () => true },
    spectateChip: noopWidget(),
    eliminationRatingOffer: {
      reset: () => undefined,
      claim: () => {
        claims.push(1);
        return true;
      },
    },
    eliminationRatingPanel: {
      show: (mode: string, placement: number, trigger = 'eliminated', autoHideMs = 0) => {
        shown.push({ mode, placement, trigger, autoHideMs });
      },
      hide: () => undefined,
      dockAboveChip: () => undefined,
    },
    matchIntro: noopWidget(),
    startCountdown: noopWidget(),
    attackHint: noopWidget(),
    netStatus: { modeName: 'timed-brawl', set: () => undefined, hideMode: () => undefined },
    waitingScreen: noopWidget(),
    feedbackPanel: noopWidget(),
  } as unknown as OnlineMatchContext;

  const flow = new OnlineMatchFlow(ctx);
  const internal = flow as unknown as {
    onEliminated: (placement: number, total: number) => void;
    onMatchOver: (w: number | null, r: boolean, l?: number[], s?: unknown) => void;
    clearSpectateStallTimer: () => void;
  };
  return { session, shown, claims, internal };
}

test('a rating offer waits for an open panel to close, then shows unchanged', () => {
  const h = createHarness();
  try {
    h.session.setPanelOpen('controls', true);
    h.internal.onEliminated(4, 20);
    assert.deepEqual(h.shown, [], 'the question must not cover the open panel');
    assert.equal(h.claims.length, 0, 'the once-per-match claim is not spent until it is shown');

    h.session.setPanelOpen('controls', false);
    assert.deepEqual(h.shown, [{ mode: 'timed-brawl', placement: 4, trigger: 'eliminated', autoHideMs: 0 }]);
    assert.equal(h.claims.length, 1);

    h.session.setPanelOpen('moves', true);
    h.session.setPanelOpen('moves', false);
    assert.equal(h.shown.length, 1, 'a later panel toggle does not repeat the offer');
  } finally {
    h.internal.clearSpectateStallTimer();
  }
});

test('the panel closed again is what releases the waiting offer, not any panel toggle', () => {
  const h = createHarness();
  try {
    h.session.setPanelOpen('controls', true);
    h.session.setPanelOpen('moves', true);
    h.internal.onEliminated(2, 20);
    h.session.setPanelOpen('controls', false);
    assert.deepEqual(h.shown, [], 'Moves is still open');
    h.session.setPanelOpen('moves', false);
    assert.equal(h.shown.length, 1);
  } finally {
    h.internal.clearSpectateStallTimer();
  }
});

test('a match ending while the offer waits drops it, and a later close shows nothing', () => {
  const h = createHarness();
  try {
    h.session.setPanelOpen('controls', true);
    h.internal.onEliminated(3, 20);
    h.internal.onMatchOver(0, false, undefined, undefined);
    h.session.setPanelOpen('controls', false);
    assert.deepEqual(h.shown, [], 'the end screen has its own rating');
    assert.equal(h.claims.length, 0);
  } finally {
    h.internal.clearSpectateStallTimer();
  }
});

test('with no panel open nothing changes: the offer shows immediately', () => {
  const h = createHarness();
  try {
    h.internal.onEliminated(5, 20);
    assert.deepEqual(h.shown, [{ mode: 'timed-brawl', placement: 5, trigger: 'eliminated', autoHideMs: 0 }]);
  } finally {
    h.internal.clearSpectateStallTimer();
  }
});

test('switching from Controls to Moves does not release the waiting offer', () => {
  const h = createHarness();
  try {
    h.session.setPanelOpen('controls', true);
    h.internal.onEliminated(3, 20);
    h.session.withPanelSwitch(() => {
      h.session.setPanelOpen('controls', false);
      h.session.setPanelOpen('moves', true);
    });
    assert.deepEqual(h.shown, [], 'Moves covers the match now');
    h.session.setPanelOpen('moves', false);
    assert.equal(h.shown.length, 1);
  } finally {
    h.internal.clearSpectateStallTimer();
  }
});
