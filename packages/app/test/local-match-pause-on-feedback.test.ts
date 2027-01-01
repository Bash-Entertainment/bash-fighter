// Regression coverage for #487: opening Feedback during a local match must
// pause it (like Controls and Moves, #471) and resume it when it closes by
// button or Escape; online matches keep running, and the
// knockout rating question waits until Feedback is closed (#476).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MatchSession } from '../src/flow/match-session.ts';
import { OnlineMatchFlow, type OnlineMatchContext } from '../src/flow/online-match.ts';
import type { Match } from '../src/match.ts';
import type { NetMatch } from '../src/net-match.ts';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

function fakeMatch(): { match: Match; pauseCalls: () => number; resumeCalls: () => number } {
  let pause = 0;
  let resume = 0;
  const match = {
    pause: () => void pause++,
    resume: () => void resume++,
  } as unknown as Match;
  return { match, pauseCalls: () => pause, resumeCalls: () => resume };
}

function noopWidget(): never {
  return new Proxy({}, { get: (_target, key) => (key === 'then' ? undefined : () => undefined) }) as never;
}

test('a local match pauses while Feedback is open and resumes once it closes; online keeps running', () => {
  const session = new MatchSession();
  const local = fakeMatch();
  session.match = local.match;

  session.setPanelOpen('feedback', true);
  assert.equal(local.pauseCalls(), 1, 'opening Feedback pauses the local match');
  assert.equal(session.hasOpenPanel(), true, 'Feedback counts as an open panel');

  session.setPanelOpen('feedback', false);
  assert.equal(local.resumeCalls(), 1, 'closing Feedback resumes the local match');
  assert.equal(session.hasOpenPanel(), false);

  // Online match: a panel never pauses it.
  const online = { stop: () => undefined, renderer: { destroy: () => undefined } };
  session.netMatch = online as unknown as NetMatch;
  session.setPanelOpen('feedback', true);
  session.setPanelOpen('feedback', false);
  assert.equal(local.pauseCalls(), 1, 'Feedback must not pause an online match');
  assert.equal(local.resumeCalls(), 1);
  assert.equal(session.netMatch, online as unknown as NetMatch);
});

test('Feedback reports open on show and closed on the close button and Escape, and a send keeps the thank-you visible', async () => {
  const { FeedbackPanel } = await import('../src/ui/feedback-panel.ts');
  const dom = installFakeDom();
  const g = globalThis as Record<string, unknown>;
  const savedFetch = g.fetch;
  const savedLocation = g.location;
  g.location = { hostname: 'localhost', search: '' };
  g.fetch = async () => ({ ok: true, json: async () => ({ ok: true }) });
  try {
    const parent = new FakeElement('div');
    const events: boolean[] = [];
    const panel = new FeedbackPanel(parent as unknown as HTMLElement, () => false, (open) => events.push(open));
    const win = globalThis.window as EventTarget;

    panel.show();
    assert.deepEqual(events, [true], 'show() reports open');
    const closeBtn = (panel.root as unknown as FakeElement).querySelector('.move-reference-close')!;
    closeBtn.dispatchEvent(new Event('click'));
    assert.equal(panel.isOpen, false);
    assert.deepEqual(events, [true, false], 'the Close button reports closed');

    panel.show();
    win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape', code: 'Escape', preventDefault() {} }));
    assert.equal(panel.isOpen, false);
    assert.deepEqual(events, [true, false, true, false], 'Escape reports closed');

    panel.show();
    const textarea = (panel.root as unknown as FakeElement).querySelector('.feedback-textarea') as unknown as { value: string };
    textarea.value = 'camera felt too far out';
    const submitBtn = (panel.root as unknown as FakeElement).querySelector('.feedback-submit-btn')!;
    submitBtn.dispatchEvent(new Event('click'));
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(panel.isOpen, true, 'the thank-you line stays on screen after a send');
    assert.deepEqual(events, [true, false, true, false, true], 'the match waits until the player closes the panel');
  } finally {
    g.fetch = savedFetch;
    if (savedLocation === undefined) delete g.location;
    else g.location = savedLocation;
    dom.restore();
  }
});

test('main.ts wires Feedback into setPanelOpen and the panel reports both transitions', () => {
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../src/ui/feedback-panel.ts', import.meta.url), 'utf8');
  assert.match(main, /new FeedbackPanel\(appRoot, \(\) => touchCapable, \(open\) => session\.setPanelOpen\('feedback', open\)\)/);
  assert.match(panel, /onOpenChange\?\.\(true\)/);
  assert.match(panel, /onOpenChange\?\.\(false\)/);
});

test('the knockout rating question waits while Feedback is open, then shows unchanged', () => {
  const shown: unknown[] = [];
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
    eliminationRatingOffer: { reset: () => undefined, claim: () => true },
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
    clearSpectateStallTimer: () => void;
  };
  try {
    session.setPanelOpen('feedback', true);
    internal.onEliminated(4, 20);
    assert.deepEqual(shown, [], 'the question must not cover Feedback');

    session.setPanelOpen('feedback', false);
    assert.deepEqual(shown, [{ mode: 'timed-brawl', placement: 4, trigger: 'eliminated', autoHideMs: 0 }]);
  } finally {
    internal.clearSpectateStallTimer();
  }
});
