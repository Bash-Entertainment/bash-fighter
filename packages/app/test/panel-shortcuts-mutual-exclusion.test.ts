// Regression coverage for #477: C then M (and M then C) must switch panels
// instead of opening one underneath the other, only one of Controls/Moves
// is ever open at a time, and C/M do nothing while Feedback is open so
// nobody loses typed feedback.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_P1_BINDING, DEFAULT_P2_BINDING } from '@bash-fighter/input';
import { installShortcuts } from '../src/flow/shortcuts.ts';
import { MatchSession } from '../src/flow/match-session.ts';
import type { Match } from '../src/match.ts';
import type { SettingsPanel } from '../src/ui/settings-panel.ts';
import type { MoveReferencePanel } from '../src/ui/move-reference-panel.ts';
import type { FeedbackPanel } from '../src/ui/feedback-panel.ts';

async function withRealPanels<T>(
  fn: (ctx: {
    fire: (key: string, code: string) => void;
    controls: { isOpen: boolean; root: HTMLElement };
    moves: { isOpen: boolean; root: HTMLElement; hide(): void };
    feedback: { isOpen: boolean; root: HTMLElement; show(): void };
    activeElement: () => unknown;
    body: unknown;
  }) => T,
): Promise<T> {
  const { FakeElement, installFakeDom } = await import('./helpers/fake-panel-dom.ts');
  const { SettingsPanel } = await import('../src/ui/settings-panel.ts');
  const { MoveReferencePanel } = await import('../src/ui/move-reference-panel.ts');
  const { FeedbackPanel } = await import('../src/ui/feedback-panel.ts');
  const dom = installFakeDom();
  try {
    const parent = new FakeElement('div');
    const session = new MatchSession();
    const controls = new SettingsPanel(
      parent as unknown as HTMLElement,
      { p1: DEFAULT_P1_BINDING, p2: DEFAULT_P2_BINDING, reducedMotion: false, volume: 1 },
      { onBindingChange: () => {}, onReducedMotionChange: () => {}, onVolumeChange: () => {}, onOpenChange: (open) => session.setPanelOpen('controls', open) },
    );
    const moves = new MoveReferencePanel(parent as unknown as HTMLElement, (open) => session.setPanelOpen('moves', open));
    const feedback = new FeedbackPanel(parent as unknown as HTMLElement, () => false);
    installShortcuts(session, controls, moves, feedback);
    const doc = globalThis.document as unknown as { activeElement: unknown; body: unknown };
    const win = globalThis.window as EventTarget;
    const fire = (key: string, code: string): void => {
      win.dispatchEvent(Object.assign(new Event('keydown'), { key, code }));
    };
    return fn({
      fire,
      controls: controls as unknown as { isOpen: boolean; root: HTMLElement },
      moves: moves as unknown as { isOpen: boolean; root: HTMLElement; hide(): void },
      feedback: feedback as unknown as { isOpen: boolean; root: HTMLElement; show(): void },
      activeElement: () => doc.activeElement,
      body: doc.body,
    });
  } finally {
    dom.restore();
  }
}

test('real panels: C then M leaves only Moves visible with focus inside it, and Feedback blocks both keys', async () => {
  await withRealPanels(({ fire, controls, moves, feedback, activeElement, body }) => {
    const win = globalThis.window as EventTarget;
    fire('c', 'KeyC');
    assert.equal(controls.isOpen, true);
    assert.equal(moves.isOpen, false);
    fire('m', 'KeyM');
    assert.equal(controls.isOpen, false, 'Controls closes when Moves opens');
    assert.equal(moves.isOpen, true, 'Moves is the one visible panel');
    assert.equal(moves.root.contains(activeElement() as Node), true, 'focus is inside the visible Moves panel');

    // Tab stays inside the visible Moves panel.
    win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Tab', code: 'Tab', shiftKey: false }));
    assert.equal(moves.root.contains(activeElement() as Node), true, 'Tab stays inside Moves');

    // Feedback open: C and M do nothing.
    moves.hide();
    feedback.show();
    fire('c', 'KeyC');
    fire('m', 'KeyM');
    assert.equal(controls.isOpen, false, 'C does nothing with Feedback open');
    assert.equal(moves.isOpen, false, 'M does nothing with Feedback open');
    assert.equal(feedback.isOpen, true);
    assert.notEqual(activeElement(), body);
  });
});

function withWindowKeydown<T>(fn: (fire: (overrides?: Record<string, unknown>) => void) => T): T {
  const g = globalThis as Record<string, unknown>;
  const prevWin = Object.getOwnPropertyDescriptor(g, 'window');
  const listeners: Array<(e: unknown) => void> = [];
  Object.defineProperty(g, 'window', {
    value: {
      addEventListener: (type: string, cb: (e: unknown) => void) => {
        if (type === 'keydown') listeners.push(cb);
      },
    },
    configurable: true,
    writable: true,
  });
  const fire = (overrides: Record<string, unknown> = {}): void => {
    const ev = {
      key: 'c',
      code: 'KeyC',
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      target: { tagName: 'BODY', isContentEditable: false },
      preventDefault() {},
      ...overrides,
    };
    for (const cb of listeners) cb(ev);
  };
  try {
    return fn(fire);
  } finally {
    if (prevWin) Object.defineProperty(g, 'window', prevWin);
    else delete g.window;
  }
}

function setup() {
  const session = new MatchSession();
  let pauseCalls = 0;
  let resumeCalls = 0;
  let paused = false;
  session.match = {
    pause: () => {
      pauseCalls++;
      paused = true;
    },
    resume: () => {
      resumeCalls++;
      paused = false;
    },
  } as unknown as Match;

  const state = { controls: false, moves: false, feedback: false };
  const settingsPanel = {
    get isOpen() { return state.controls; },
    show: () => {
      state.controls = true;
      session.setPanelOpen('controls', true);
    },
    hide: () => {
      state.controls = false;
      session.setPanelOpen('controls', false);
    },
    current: () => ({ p1: DEFAULT_P1_BINDING, p2: DEFAULT_P2_BINDING }),
  } as unknown as SettingsPanel;
  const movesPanel = {
    get isOpen() { return state.moves; },
    show: () => {
      state.moves = true;
      session.setPanelOpen('moves', true);
    },
    hide: () => {
      state.moves = false;
      session.setPanelOpen('moves', false);
    },
  } as unknown as MoveReferencePanel;
  const feedbackPanel = {
    get isOpen() { return state.feedback; },
  } as unknown as FeedbackPanel;

  installShortcuts(session, settingsPanel, movesPanel, feedbackPanel);
  return {
    state,
    pauseCalls: () => pauseCalls,
    resumeCalls: () => resumeCalls,
    isPaused: () => paused,
  };
}

test('C then M closes Controls and opens Moves, keeping the local match paused', () => {
  withWindowKeydown((fire) => {
    const s = setup();
    fire({ key: 'c', code: 'KeyC' });
    assert.equal(s.state.controls, true);
    assert.equal(s.state.moves, false);
    assert.equal(s.pauseCalls(), 1);
    assert.equal(s.isPaused(), true);

    fire({ key: 'm', code: 'KeyM' });
    assert.equal(s.state.controls, false, 'Controls closes when Moves opens');
    assert.equal(s.state.moves, true, 'Moves opens on top');
    assert.equal(s.isPaused(), true, 'local match stays paused while switching panels');
    assert.equal(s.resumeCalls(), 0, 'the switch must not resume the match even briefly');

    fire({ key: 'm', code: 'KeyM' });
    assert.equal(s.state.moves, false);
    assert.equal(s.state.controls, false);
    assert.equal(s.resumeCalls(), 1, 'closing the last panel resumes the match');
  });
});

test('M then C closes Moves and opens Controls, keeping the local match paused', () => {
  withWindowKeydown((fire) => {
    const s = setup();
    fire({ key: 'm', code: 'KeyM' });
    assert.equal(s.state.moves, true);
    assert.equal(s.pauseCalls(), 1);

    fire({ key: 'c', code: 'KeyC' });
    assert.equal(s.state.moves, false, 'Moves closes when Controls opens');
    assert.equal(s.state.controls, true, 'Controls opens on top');
    assert.equal(s.isPaused(), true, 'local match stays paused while switching panels');
    assert.equal(s.resumeCalls(), 0, 'the switch must not resume the match even briefly');

    fire({ key: 'c', code: 'KeyC' });
    assert.equal(s.state.controls, false);
    assert.equal(s.state.moves, false);
    assert.equal(s.resumeCalls(), 1, 'closing the last panel resumes the match');
  });
});

test('C and M do nothing while Feedback is open', () => {
  withWindowKeydown((fire) => {
    const s = setup();
    s.state.feedback = true;
    fire({ key: 'c', code: 'KeyC' });
    fire({ key: 'm', code: 'KeyM' });
    assert.equal(s.state.controls, false, 'C must not open Controls over Feedback');
    assert.equal(s.state.moves, false, 'M must not open Moves over Feedback');
    assert.equal(s.pauseCalls(), 0, 'nothing changes while Feedback is open');
  });
});
