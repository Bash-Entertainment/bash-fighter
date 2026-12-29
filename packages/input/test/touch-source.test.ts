// Unit tests for TouchSource (issue #180): stick clamping, button bit
// toggling, poll() snapshot construction, pointer activity tracking, and reset.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BUTTON_ATTACK,
  BUTTON_JUMP,
  BUTTON_SHIELD,
  BUTTON_SPECIAL,
  fixed as fx,
} from '@bash-fighter/sim';
import { InputManager } from '../src/index.ts';
import { TouchSource } from '../src/touch.ts';

test('setStick clamps out-of-range axes to [-1, 1] and preserves in-range values', () => {
  const src = new TouchSource();

  src.setStick(2.5, -3);
  assert.deepEqual(src.poll(), {
    buttons: 0,
    stickX: fx.fromFloat(1),
    stickY: fx.fromFloat(-1),
  });

  src.setStick(0.5, -0.25);
  assert.deepEqual(src.poll(), {
    buttons: 0,
    stickX: fx.fromFloat(0.5),
    stickY: fx.fromFloat(-0.25),
  });
});

test('setButton toggles individual bits and releasing one keeps other held buttons', () => {
  const src = new TouchSource();

  src.setButton('jump', true);
  src.setButton('attack', true);
  assert.equal(src.poll().buttons, BUTTON_JUMP | BUTTON_ATTACK);

  src.setButton('jump', false);
  assert.equal(src.poll().buttons, BUTTON_ATTACK);

  // Releasing an unheld button must not disturb held bits.
  src.setButton('shield', false);
  assert.equal(src.poll().buttons, BUTTON_ATTACK);

  src.setButton('special', true);
  src.setButton('shield', true);
  assert.equal(src.poll().buttons, BUTTON_ATTACK | BUTTON_SPECIAL | BUTTON_SHIELD);
});

test('isActive reflects setActivePointerCount', () => {
  const src = new TouchSource();
  assert.equal(src.isActive(), false);

  src.setActivePointerCount(1);
  assert.equal(src.isActive(), true);

  src.setActivePointerCount(2);
  assert.equal(src.isActive(), true);

  src.setActivePointerCount(0);
  assert.equal(src.isActive(), false);
});

test('reset clears stick, buttons, and active pointer count', () => {
  const src = new TouchSource();
  src.setStick(0.75, -0.5);
  src.setButton('jump', true);
  src.setButton('special', true);
  src.setActivePointerCount(2);

  assert.equal(src.isActive(), true);
  assert.notEqual(src.poll().buttons, 0);

  src.reset();
  assert.equal(src.isActive(), false);
  assert.deepEqual(src.poll(), {
    buttons: 0,
    stickX: 0,
    stickY: 0,
  });
});

test('a tap that starts and ends between two polls reaches exactly one sample', () => {
  const manager = new InputManager();
  for (const slot of manager.slots) slot.gamepadIndex = null;
  const src = new TouchSource();
  manager.setTouchSource(0, src);

  src.setButton('attack', true);
  src.setActivePointerCount(1);
  src.setButton('attack', false);
  src.setActivePointerCount(0);

  assert.equal(manager.poll()[0]?.buttons, BUTTON_ATTACK);
  assert.equal(manager.poll()[0]?.buttons, 0);
});

test('reset drops a tap that was not sampled yet', () => {
  const src = new TouchSource();
  src.setButton('jump', true);
  src.setButton('jump', false);
  src.reset();
  assert.equal(src.isActive(), false);
  assert.equal(src.poll().buttons, 0);
});
