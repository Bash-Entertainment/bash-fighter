// Regression coverage for #471: opening Controls or Moves during a local
// match must pause it (clock and fighters stand still), resuming must not
// catch up on the paused time, a key held when the panel opened must not
// stick, leaving while paused must not restart the match, and online matches
// must behave exactly as before.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Match } from '../src/match.ts';
import { MatchSession } from '../src/flow/match-session.ts';
import type { NetMatch } from '../src/net-match.ts';

class FakeWindow {
  private readonly listeners = new Map<string, Set<(e: unknown) => void>>();
  addEventListener(type: string, cb: (e: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(cb);
  }
  removeEventListener(type: string, cb: (e: unknown) => void): void {
    this.listeners.get(type)?.delete(cb);
  }
  dispatch(type: string, event: unknown): void {
    for (const cb of this.listeners.get(type) ?? []) cb(event);
  }
  key(type: 'keydown' | 'keyup', code: string): void {
    this.dispatch(type, { code, target: { tagName: 'BODY', isContentEditable: false }, preventDefault() {} });
  }
}

interface FakeBrowser {
  win: FakeWindow;
  step(nowMs: number): void;
  pendingFrames(): number;
  scheduledCount(): number;
}

function withFakeBrowser<T>(fn: (browser: FakeBrowser) => T): T {
  const g = globalThis as Record<string, unknown>;
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const k of ['window', 'document', 'navigator', 'requestAnimationFrame', 'cancelAnimationFrame']) {
    saved.set(k, Object.getOwnPropertyDescriptor(g, k));
  }

  let nextId = 1;
  let scheduled = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const win = new FakeWindow();
  const define = (k: string, value: unknown): void => {
    Object.defineProperty(g, k, { value, configurable: true, writable: true });
  };
  define('window', win);
  define('document', { hidden: false, addEventListener: () => undefined, removeEventListener: () => undefined });
  define('navigator', { getGamepads: () => [] });
  define('requestAnimationFrame', (cb: FrameRequestCallback): number => {
    const id = nextId++;
    scheduled++;
    frames.set(id, cb);
    return id;
  });
  define('cancelAnimationFrame', (id: number): void => void frames.delete(id));

  const step = (nowMs: number): void => {
    const entries = [...frames.entries()];
    frames.clear();
    for (const [, cb] of entries) cb(nowMs);
  };

  try {
    return fn({ win, step, pendingFrames: () => frames.size, scheduledCount: () => scheduled });
  } finally {
    for (const [k, desc] of saved) {
      if (desc) Object.defineProperty(g, k, desc);
      else delete g[k];
    }
  }
}

function makeMatch(): Match {
  const match = new Match({} as HTMLElement, undefined, 1, {}, undefined, undefined, 2, null, undefined);
  (match as unknown as { renderer: unknown }).renderer = {
    render: () => undefined,
    isContextLost: () => false,
    getFramesPresented: () => 1,
    destroy: () => undefined,
  };
  match.input.setGamepadIndex(0, null);
  match.input.setGamepadIndex(1, null);
  return match;
}

test('pausing stops the local match clock, resuming does not catch up, and a held key is released', () => {
  withFakeBrowser(({ win, step, pendingFrames }) => {
    const match = makeMatch();
    match.input.attach(win as unknown as Window);
    match.start();
    step(0);
    for (let i = 1; i <= 60; i++) step((i * 1000) / 60 + 0.001);
    assert.equal(match.currentTick, 60, 'one second of play is 60 ticks');

    // Hold a direction key when the panel opens.
    win.key('keydown', 'KeyD');
    assert.ok(match.input.poll()[0]!.stickX > 0, 'held key drives the fighter');

    match.pause();
    assert.equal(match.isPaused, true);
    assert.equal(pendingFrames(), 0, 'the loop is not rescheduled while paused');
    assert.equal(match.input.poll()[0]!.stickX, 0, 'a key held when the panel opened is released');
    // Keys pressed while the panel is open never reach the game.
    win.key('keydown', 'KeyF');
    assert.equal(match.input.poll()[0]!.buttons, 0, 'input is detached while paused');

    // Five seconds pass wall-clock while the panel is open; closing it
    // restarts the loop's clock rather than replaying those 5 seconds.
    match.resume();
    assert.equal(match.isPaused, false);
    step(6000);
    assert.equal(match.currentTick, 60, 'resuming does not catch up the paused time');
    step(6000 + 1000 / 60 + 0.001);
    assert.equal(match.currentTick, 61, 'and play continues one tick at a time');
    match.stop();
  });
});

test('leaving while paused never restarts the match when the panel closes', () => {
  withFakeBrowser(({ scheduledCount }) => {
    const session = new MatchSession();
    const match = makeMatch();
    session.match = match;
    match.start();

    session.setPanelOpen('controls', true);
    assert.equal(match.isPaused, true);

    // Leaving the match while the panel is open stops it for good.
    match.stop();
    session.match = null;
    const scheduledAfterStop = scheduledCount();
    session.setPanelOpen('controls', false);

    assert.equal(session.hasOpenPanel(), false);
    assert.equal(match.isPaused, false);
    assert.equal(scheduledCount(), scheduledAfterStop, 'closing the panel must not restart a stopped match');
  });
});

test('MatchSession pauses only local matches, once while any panel is open, and ignores online matches', () => {
  const session = new MatchSession();
  let pauseCalls = 0;
  let resumeCalls = 0;
  session.match = {
    pause: () => void pauseCalls++,
    resume: () => void resumeCalls++,
  } as unknown as Match;

  session.setPanelOpen('controls', true);
  assert.equal(pauseCalls, 1);
  session.setPanelOpen('moves', true);
  assert.equal(pauseCalls, 1, 'a second panel open does not pause twice');
  session.setPanelOpen('controls', false);
  assert.equal(resumeCalls, 0, 'still paused while Moves is open');
  session.setPanelOpen('moves', false);
  assert.equal(resumeCalls, 1, 'closing the last panel resumes once');

  // Online match: the panel never pauses it.
  const online = { stop: () => undefined, renderer: { destroy: () => undefined } };
  session.netMatch = online as unknown as NetMatch;
  pauseCalls = 0;
  resumeCalls = 0;
  session.setPanelOpen('controls', true);
  session.setPanelOpen('controls', false);
  assert.equal(pauseCalls, 0);
  assert.equal(resumeCalls, 0);
  assert.equal(session.netMatch, online as unknown as NetMatch);
});

test('panels notify open/close and local match start respects an already-open panel', () => {
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  const local = readFileSync(new URL('../src/flow/local-match.ts', import.meta.url), 'utf8');
  const settings = readFileSync(new URL('../src/ui/settings-panel.ts', import.meta.url), 'utf8');
  const moves = readFileSync(new URL('../src/ui/move-reference-panel.ts', import.meta.url), 'utf8');
  assert.match(main, /session\.setPanelOpen\('moves', open\)/);
  assert.match(main, /session\.setPanelOpen\('controls', open\)/);
  assert.match(settings, /onOpenChange\?\.\(true\)/);
  assert.match(settings, /onOpenChange\?\.\(false\)/);
  assert.match(moves, /onOpenChange\?\.\(true\)/);
  assert.match(moves, /onOpenChange\?\.\(false\)/);
  assert.match(local, /if \(session\.hasOpenPanel\(\)\) localMatch\.pause\(\);/);
});
