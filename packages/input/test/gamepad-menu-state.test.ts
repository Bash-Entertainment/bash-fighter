// Menu-side gamepad reads for #507: the raw A/B bits and D-pad/left-stick
// directions the app's gamepad menu module turns into focus moves and presses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BUTTON_ATTACK, BUTTON_JUMP } from '@bash-fighter/sim';
import {
  InputManager,
  PAD_BUTTON_A,
  PAD_BUTTON_B,
  PAD_DPAD_LEFT,
  PAD_DPAD_UP,
  readGamepadMenuState,
} from '../src/index.ts';

interface FakeButton {
  pressed: boolean;
}

interface FakeGamepad {
  connected: boolean;
  axes: number[];
  buttons: FakeButton[];
}

function makePad(overrides: Partial<FakeGamepad> = {}): FakeGamepad {
  return {
    connected: true,
    axes: [0, 0],
    buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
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
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else delete g.navigator;
  }
}

test('readGamepadMenuState returns null with no connected pad', () => {
  withFakeGamepads([], () => assert.equal(readGamepadMenuState(), null));
  withFakeGamepads([null, makePad({ connected: false })], () => assert.equal(readGamepadMenuState(), null));
});

test('readGamepadMenuState reads A/B and D-pad presses from the first connected pad', () => {
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false }));
  buttons[PAD_BUTTON_A]!.pressed = true;
  buttons[PAD_BUTTON_B]!.pressed = true;
  buttons[PAD_DPAD_LEFT]!.pressed = true;
  buttons[PAD_DPAD_UP]!.pressed = true;
  const pad = makePad({ buttons });
  withFakeGamepads([pad], () => {
    const state = readGamepadMenuState();
    assert.ok(state);
    assert.equal(state.a, true);
    assert.equal(state.b, true);
    assert.equal(state.left, true);
    assert.equal(state.up, true);
    assert.equal(state.down, false);
    assert.equal(state.right, false);
  });
});

test('readGamepadMenuState treats a pushed left stick as a direction, with a deadzone', () => {
  withFakeGamepads([makePad({ axes: [-0.8, 0.8] })], () => {
    const state = readGamepadMenuState();
    assert.ok(state);
    assert.equal(state.left, true);
    assert.equal(state.down, true);
    assert.equal(state.right, false);
    assert.equal(state.up, false);
  });
  withFakeGamepads([makePad({ axes: [0.3, -0.3] })], () => {
    const state = readGamepadMenuState();
    assert.ok(state);
    assert.equal(state.left, false);
    assert.equal(state.right, false);
    assert.equal(state.up, false);
    assert.equal(state.down, false);
  });
});

test('a gamepad button already held when InputManager attaches stays ignored until released', () => {
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false }));
  buttons[PAD_BUTTON_A]!.pressed = true;
  const pad = makePad({ buttons });
  withFakeGamepads([pad], () => {
    const mgr = new InputManager();
    mgr.attach(new EventTarget() as unknown as Window);
    // A is the A/Cross button: jump in a match. Held from a menu click, it
    // must not make the fighter jump on the first ticks.
    assert.equal(mgr.poll()[0]!.buttons & BUTTON_JUMP, 0, 'held-at-attach A must not jump');
    assert.equal(mgr.poll()[0]!.buttons & BUTTON_JUMP, 0, 'still nothing while held');

    buttons[PAD_BUTTON_A]!.pressed = false;
    mgr.poll();
    buttons[PAD_BUTTON_A]!.pressed = true;
    assert.equal(mgr.poll()[0]!.buttons & BUTTON_JUMP, BUTTON_JUMP, 'a fresh press after release works');
  });
});

test('a held non-jump gamepad button is suppressed too, and other inputs are unaffected', () => {
  const buttons = Array.from({ length: 16 }, () => ({ pressed: false }));
  buttons[PAD_BUTTON_A]!.pressed = true;
  const pad = makePad({ buttons, axes: [0.9, 0] });
  withFakeGamepads([pad], () => {
    const mgr = new InputManager();
    mgr.attach(new EventTarget() as unknown as Window);
    const frame = mgr.poll()[0]!;
    assert.equal(frame.buttons & BUTTON_JUMP, 0, 'held button suppressed');
    assert.equal(frame.stickX > 0, true, 'stick still moves');
    buttons[PAD_BUTTON_B]!.pressed = true;
    mgr.poll();
    assert.equal(mgr.poll()[0]!.buttons & BUTTON_ATTACK, BUTTON_ATTACK, 'a button not held at attach works');
  });
});
