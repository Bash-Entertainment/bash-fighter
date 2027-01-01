// Regression tests for #325:
// 1. Clicking top-right buttons (Sound, Feedback, Controls, Moves) with a
//    pointer (detail > 0) releases focus so Space still jumps, whereas keyboard
//    activation (detail === 0) preserves focus for keyboard users.
// 2. C/M panel shortcuts are skipped when the key is bound to an action of a
//    local player, or when Ctrl, Cmd, or Alt is held.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_P1_BINDING, DEFAULT_P2_BINDING } from '@bash-fighter/input';
import type { AudioManager } from '@bash-fighter/audio';
import { mountTopRightControls, InMatchButtons } from '../src/flow/top-right-controls.ts';
import { installShortcuts } from '../src/flow/shortcuts.ts';
import type { MatchSession } from '../src/flow/match-session.ts';
import type { SettingsPanel } from '../src/ui/settings-panel.ts';
import type { MoveReferencePanel } from '../src/ui/move-reference-panel.ts';

class FakeElement {
  id = '';
  className = '';
  textContent = '';
  dataset: Record<string, string> = {};
  children: FakeElement[] = [];
  blurCalls = 0;
  private listeners = new Map<string, Array<(e: unknown) => void>>();
  classList = {
    add: (..._c: string[]) => {},
    remove: (..._c: string[]) => {},
    toggle: (_c: string, _force?: boolean) => {},
  };
  appendChild(child: FakeElement): FakeElement {
    this.children.push(child);
    return child;
  }
  setAttribute(_name: string, _value: string): void {}
  append(child: FakeElement): void {
    this.children.push(child);
  }
  prepend(child: FakeElement): void {
    this.children.unshift(child);
  }
  addEventListener(type: string, cb: (e: unknown) => void): void {
    const arr = this.listeners.get(type) ?? [];
    arr.push(cb);
    this.listeners.set(type, arr);
  }
  clickWith(detail: number): void {
    for (const cb of this.listeners.get('click') ?? []) cb({ detail });
  }
  blur(): void {
    this.blurCalls += 1;
  }
}

function withFakeDom<T>(fn: (created: FakeElement[], keydownListeners: Array<(e: unknown) => void>) => T): T {
  const g = globalThis as unknown as { document?: unknown; window?: unknown };
  const prevDoc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const prevWin = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const created: FakeElement[] = [];
  const keydownListeners: Array<(e: unknown) => void> = [];
  Object.defineProperty(globalThis, 'document', {
    value: {
      createElement: () => {
        const el = new FakeElement();
        created.push(el);
        return el;
      },
      createElementNS: () => new FakeElement(),
    },
    configurable: true,
    writable: true,
  });
  Object.defineProperty(globalThis, 'window', {
    value: {
      addEventListener: (type: string, cb: (e: unknown) => void) => {
        if (type === 'keydown') keydownListeners.push(cb);
      },
    },
    configurable: true,
    writable: true,
  });
  try {
    return fn(created, keydownListeners);
  } finally {
    if (prevDoc) Object.defineProperty(globalThis, 'document', prevDoc);
    else delete g.document;
    if (prevWin) Object.defineProperty(globalThis, 'window', prevWin);
    else delete g.window;
  }
}

test('mouse click on Sound and in-match buttons releases focus, while keyboard activation keeps it (#325)', () => {
  withFakeDom((created) => {
    let muted = false;
    const audio = {
      get isMuted() { return muted; },
      initOnGesture() {},
      toggleMuted() { muted = !muted; },
    } as unknown as AudioManager;

    const parent = new FakeElement();
    const row = mountTopRightControls(parent as unknown as HTMLElement, audio);
    const muteBtn = row.children[0]!;
    assert.equal(muteBtn.id, 'mute-btn');

    new InMatchButtons(row as unknown as HTMLElement, () => false, {
      openFeedback: () => {},
      openSettings: () => {},
      openMoves: () => {},
    });

    const buttons = created.filter((el) => el.id === 'mute-btn' || el.id.startsWith('in-match-'));
    assert.equal(buttons.length, 4);

    for (const btn of buttons) {
      btn.clickWith(0); // keyboard Enter/Space
      assert.equal(btn.blurCalls, 0, `${btn.id}: keyboard activation keeps focus`);

      btn.clickWith(1); // mouse/touch click
      assert.equal(btn.blurCalls, 1, `${btn.id}: pointer click releases focus`);
    }
    assert.equal(muted, false, 'sound toggled twice (keyboard then mouse)');
  });
});

test('C opens Controls by default, skips when bound to a local action, and ignores Ctrl/Cmd/Alt+C (#325)', () => {
  withFakeDom((_created, keydownListeners) => {
    let bindings = { p1: { ...DEFAULT_P1_BINDING }, p2: { ...DEFAULT_P2_BINDING } };
    let localRunning = false;
    let settingsOpen = false;
    let movesOpen = false;

    const session = {
      isLocalMatchRunning: () => localRunning,
      spectator: null,
    } as unknown as MatchSession;
    const settingsPanel = {
      get isOpen() { return settingsOpen; },
      show() { settingsOpen = true; },
      hide() { settingsOpen = false; },
      current: () => bindings,
    } as unknown as SettingsPanel;
    const movesPanel = {
      get isOpen() { return movesOpen; },
      show() { movesOpen = true; },
      hide() { movesOpen = false; },
    } as unknown as MoveReferencePanel;

    installShortcuts(session, settingsPanel, movesPanel);
    const fireKey = (overrides: Record<string, unknown>) => {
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
      for (const cb of keydownListeners) cb(ev);
    };

    // Unmodified C opens Controls by default.
    fireKey({});
    assert.equal(settingsOpen, true, 'C opens Controls by default');
    fireKey({});
    assert.equal(settingsOpen, false, 'C toggles Controls closed');

    // Ctrl+C / Cmd+C / Alt+C are ignored.
    fireKey({ ctrlKey: true });
    assert.equal(settingsOpen, false, 'Ctrl+C is ignored');
    fireKey({ metaKey: true });
    assert.equal(settingsOpen, false, 'Cmd+C is ignored');
    fireKey({ altKey: true });
    assert.equal(settingsOpen, false, 'Alt+C is ignored');

    // Rebinding a P1 action to KeyC suppresses the Controls shortcut.
    bindings = { p1: { ...DEFAULT_P1_BINDING, attack: 'KeyC' }, p2: { ...DEFAULT_P2_BINDING } };
    fireKey({});
    assert.equal(settingsOpen, false, 'C does nothing when bound to P1 attack');

    // Rebinding P2 action to KeyM suppresses M in local 2-player mode, while unmodified M opens Moves otherwise.
    bindings = { p1: { ...DEFAULT_P1_BINDING }, p2: { ...DEFAULT_P2_BINDING, special: 'KeyM' } };
    localRunning = false;
    fireKey({ key: 'm', code: 'KeyM' });
    assert.equal(movesOpen, true, 'M opens Moves when only P2 bound KeyM outside local match');
    movesOpen = false;
    localRunning = true;
    fireKey({ key: 'm', code: 'KeyM' });
    assert.equal(movesOpen, false, 'M does nothing when bound to local P2 during a local match');
  });
});
