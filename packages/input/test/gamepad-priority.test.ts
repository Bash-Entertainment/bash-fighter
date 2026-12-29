// Regression tests for the 2026-09-14 gamepad-priority bug: pollSlot() used
// to give an attached gamepad priority over the keyboard unconditionally,
// so a merely-connected (or drifting) pad silently swallowed keyboard input
// and mis-attributed usage telemetry. Fix: a gamepad frame only outranks
// keyboard when it is non-neutral (isNeutralFrame, gamepad.ts). These tests
// build a fake gamepad the same way gamepad.test.ts does, and drive
// KeyboardSource the way keyboard.test.ts does (a fake window whose
// addEventListener captures the down/up handlers so keydown/keyup can be
// dispatched by calling them directly -- no real DOM needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InputManager, TouchSource } from '../src/index.ts';

interface FakeButton {
  pressed: boolean;
}

interface FakeGamepad {
  connected: boolean;
  axes: number[];
  buttons: FakeButton[];
}

function makeNeutralGamepad(overrides: Partial<FakeGamepad> = {}): FakeGamepad {
  return {
    connected: true,
    axes: [0, 0],
    buttons: [
      { pressed: false },
      { pressed: false },
      { pressed: false },
      { pressed: false },
      { pressed: false },
      { pressed: false },
    ],
    ...overrides,
  };
}

function withFakeGamepads<T>(pads: (FakeGamepad | null)[], fn: () => T): T {
  const g = globalThis as unknown as { navigator?: unknown };
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    value: { getGamepads: () => pads },
    configurable: true,
    writable: true,
  });
  try {
    return fn();
  } finally {
    if (previous) {
      Object.defineProperty(globalThis, 'navigator', previous);
    } else {
      delete g.navigator;
    }
  }
}

// Minimal fake window: KeyboardSource.attach() only calls addEventListener
// with 'keydown'/'keyup', so this captures those two callbacks and lets the
// test dispatch fake events directly, matching the pattern already used in
// keyboard.test.ts.
class FakeWindow {
  listeners = new Map<string, (e: unknown) => void>();
  addEventListener(type: string, cb: (e: unknown) => void): void {
    this.listeners.set(type, cb);
  }
  removeEventListener(type: string): void {
    this.listeners.delete(type);
  }
  fire(type: string, event: unknown): void {
    this.listeners.get(type)?.(event);
  }
}

function press(win: FakeWindow, code: string): void {
  win.fire('keydown', { preventDefault() {}, code, target: { tagName: 'DIV', isContentEditable: false } });
}

test('gamepad priority: neutral pad + held keyboard key -> keyboard frame and keyboard source', () => {
  withFakeGamepads([makeNeutralGamepad()], () => {
    const mgr = new InputManager();
    const win = new FakeWindow();
    mgr.attach(win as unknown as Window);
    // slot 0 default binding's "right" key -- see bindings.ts DEFAULT_P1_BINDING.
    press(win, 'KeyD');

    const [frame] = mgr.poll();
    assert.ok(frame);
    assert.notEqual(frame.stickX, 0);
    assert.equal(mgr.lastSourceForSlot(0), 'keyboard');
  });
});

test('gamepad priority: non-neutral pad wins over keyboard', () => {
  const pad = makeNeutralGamepad({ axes: [0.9, 0] });
  withFakeGamepads([pad], () => {
    const mgr = new InputManager();
    const win = new FakeWindow();
    mgr.attach(win as unknown as Window);
    press(win, 'KeyD'); // keyboard also held, but pad should win

    const [frame] = mgr.poll();
    assert.ok(frame);
    assert.equal(mgr.lastSourceForSlot(0), 'gamepad');
    assert.equal(frame.stickX > 0, true);
  });
});

test('gamepad priority: active touch beats both a non-neutral pad and keyboard', () => {
  const pad = makeNeutralGamepad({ axes: [0.9, 0] });
  withFakeGamepads([pad], () => {
    const mgr = new InputManager();
    const win = new FakeWindow();
    mgr.attach(win as unknown as Window);
    press(win, 'KeyD');
    const touch = new TouchSource();
    mgr.setTouchSource(0, touch);
    touch.setActivePointerCount(1);
    touch.setStick(-1, 0);

    const [frame] = mgr.poll();
    assert.ok(frame);
    assert.equal(mgr.lastSourceForSlot(0), 'touch');
    assert.equal(frame.stickX < 0, true);
  });
});

test('gamepad priority: neutral pad and neutral keyboard leave lastSource at the previous real source', () => {
  const pad = makeNeutralGamepad({ axes: [0.9, 0] });
  withFakeGamepads([pad], () => {
    const mgr = new InputManager();
    const win = new FakeWindow();
    mgr.attach(win as unknown as Window);
    press(win, 'KeyD');

    // Frame 1: non-neutral pad wins.
    mgr.poll();
    assert.equal(mgr.lastSourceForSlot(0), 'gamepad');

    // Frame 2: pad goes neutral, keyboard key released -- nothing this
    // slot has is producing real input. lastSource must not flap to
    // 'keyboard'; it should keep reporting 'gamepad', the last source
    // that actually drove the fighter.
    pad.axes = [0, 0];
    win.fire('keyup', { code: 'KeyD', target: { tagName: 'DIV', isContentEditable: false } });
    const [frame] = mgr.poll();
    assert.ok(frame);
    assert.equal(frame.buttons, 0);
    assert.equal(frame.stickX, 0);
    assert.equal(frame.stickY, 0);
    assert.equal(mgr.lastSourceForSlot(0), 'gamepad');
  });
});

test('gamepad priority: lastSourceForSlot defaults to keyboard before any poll, even with a non-neutral pad attached', () => {
  const pad = makeNeutralGamepad({ axes: [0.9, 0] });
  withFakeGamepads([pad], () => {
    const mgr = new InputManager();
    assert.equal(mgr.lastSourceForSlot(0), 'keyboard');
  });
});

// --- Active-pad selection for single-slot/online mode (#324) ---

test('auto gamepad (#324): idle pad at 0 and active pad at 1 picks pad 1', () => {
  const idle0 = makeNeutralGamepad();
  const active1 = makeNeutralGamepad({ axes: [0.8, 0] });
  withFakeGamepads([idle0, active1], () => {
    const mgr = new InputManager();
    mgr.setGamepadIndex(0, 'auto');
    const [frame] = mgr.poll();
    assert.ok(frame);
    assert.equal(mgr.lastSourceForSlot(0), 'gamepad');
    assert.equal(frame.stickX > 0, true);
  });
});

test('auto gamepad (#324): keeps using last active pad while active, then switches cleanly when idle and another pad gives input', () => {
  const pad0 = makeNeutralGamepad();
  const pad1 = makeNeutralGamepad({ axes: [0.8, 0] });
  withFakeGamepads([pad0, pad1], () => {
    const mgr = new InputManager();
    mgr.setGamepadIndex(0, 'auto');

    // Frame 1: pad 1 active -> latches onto pad 1.
    let [frame] = mgr.poll();
    assert.ok(frame && frame.stickX > 0);

    // Frame 2: both pad 1 and pad 0 give input simultaneously -> latched pad 1 wins so they cannot fight.
    pad0.axes = [-0.8, 0];
    [frame] = mgr.poll();
    assert.ok(frame && frame.stickX > 0, 'latched pad 1 keeps control while active');

    // Frame 3: pad 1 goes neutral while pad 0 has input -> switches to pad 0.
    pad1.axes = [0, 0];
    [frame] = mgr.poll();
    assert.ok(frame && frame.stickX < 0, 'switches to pad 0 once pad 1 goes idle');
    assert.equal(mgr.lastSourceForSlot(0), 'gamepad');
  });
});

test('auto gamepad (#324): handles active pad being unplugged without crashing and adopts another active pad', () => {
  const pad0 = makeNeutralGamepad();
  const pad1 = makeNeutralGamepad({ axes: [0.8, 0] });
  const slots: (FakeGamepad | null)[] = [pad0, pad1];
  withFakeGamepads(slots, () => {
    const mgr = new InputManager();
    mgr.setGamepadIndex(0, 'auto');

    let [frame] = mgr.poll();
    assert.ok(frame && frame.stickX > 0);

    // Unplug pad 1 while pad 0 is still idle -> neutral frame, no crash.
    slots[1] = null;
    [frame] = mgr.poll();
    assert.ok(frame);
    assert.equal(frame.stickX, 0);
    assert.equal(frame.buttons, 0);

    // Now player uses pad 0 -> slot 0 picks up pad 0.
    pad0.axes = [-0.7, 0];
    [frame] = mgr.poll();
    assert.ok(frame && frame.stickX < 0);
    assert.equal(mgr.lastSourceForSlot(0), 'gamepad');
  });
});

test('local two-player mode (#324): stays pinned to pad 0 for slot 0 and pad 1 for slot 1', () => {
  const pad0 = makeNeutralGamepad();
  const pad1 = makeNeutralGamepad({ axes: [0.9, 0] });
  withFakeGamepads([pad0, pad1], () => {
    const mgr = new InputManager();
    const [p1, p2] = mgr.poll();
    assert.ok(p1 && p2);
    assert.equal(p1.stickX, 0, 'idle pad 0 must not pull input from pad 1 for P1');
    assert.equal(p2.stickX > 0, true, 'P2 still reads pad 1');
  });
});

test('activeGamepadIndexForSlot: tracks active auto pad and returns null when non-gamepad input owns the slot', () => {
  const idle0 = makeNeutralGamepad();
  const active1 = makeNeutralGamepad({ axes: [0.8, 0] });
  const slots: (FakeGamepad | null)[] = [idle0, active1];
  withFakeGamepads(slots, () => {
    const mgr = new InputManager();
    mgr.setGamepadIndex(0, 'auto');
    assert.equal(mgr.activeGamepadIndexForSlot(0), null);

    mgr.poll();
    assert.equal(mgr.activeGamepadIndexForSlot(0), 1);

    // Disconnected auto pad clears active index cleanly.
    slots[1] = null;
    mgr.poll();
    assert.equal(mgr.activeGamepadIndexForSlot(0), null);
  });
});
