// Standard Gamepad API polling: axis 0/1 for the left stick, standard
// mapping button indices for jump/attack/special/shield. Polled on demand
// (poll-based API, no events) once per app frame.
import { fixed as fx, makeInputFrame, type InputFrame } from '@bash-fighter/sim';
import { BUTTON_ATTACK, BUTTON_JUMP, BUTTON_SHIELD, BUTTON_SPECIAL } from '@bash-fighter/sim';

// Standard mapping (https://www.w3.org/TR/gamepad/#remapping): 0=A/Cross
// (jump in a match, confirm in a menu), 1=B/Circle (attack, back in a menu),
// 2=X/Square (special), 5=RB/R1 (shield), 12=D-pad up, 13=D-pad down,
// 14=D-pad left, 15=D-pad right.
export const PAD_BUTTON_A = 0;
export const PAD_BUTTON_B = 1;
export const PAD_BUTTON_X = 2;
export const PAD_BUTTON_RB = 5;
export const PAD_DPAD_UP = 12;
export const PAD_DPAD_DOWN = 13;
export const PAD_DPAD_LEFT = 14;
export const PAD_DPAD_RIGHT = 15;
const DEADZONE = 0.2;

export function axisToFixed(v: number): number {
  const clamped = Math.abs(v) < DEADZONE ? 0 : v;
  return fx.fromFloat(Math.max(-1, Math.min(1, clamped)));
}

function getGamepads(): readonly (Gamepad | null | undefined)[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return [];
  return navigator.getGamepads();
}

/** Bitmask of every button currently held on gamepad `padIndex` (0 when that
 *  pad is missing or disconnected). Used to ignore buttons that were already
 *  down when a match attached, until the player lets them go. */
export function pressedButtonMask(padIndex: number): number {
  const pad = getGamepads()[padIndex];
  if (!pad || !pad.connected) return 0;
  let mask = 0;
  for (let i = 0; i < pad.buttons.length; i++) {
    if (pad.buttons[i]?.pressed) mask |= 1 << i;
  }
  return mask;
}

/** Returns the InputFrame for gamepad `padIndex`, or null if not connected.
 *  Buttons in `suppressMask` read as released: a button held before a match
 *  attached (e.g. the A that started it) must not also jump or attack. */
export function pollGamepad(padIndex: number, suppressMask = 0): InputFrame | null {
  const pad = getGamepads()[padIndex];
  if (!pad || !pad.connected) return null;
  const pressed = (button: number): boolean =>
    Boolean(pad.buttons[button]?.pressed) && (suppressMask & (1 << button)) === 0;

  let buttons = 0;
  if (pressed(PAD_BUTTON_A)) buttons |= BUTTON_JUMP;
  if (pressed(PAD_BUTTON_B)) buttons |= BUTTON_ATTACK;
  if (pressed(PAD_BUTTON_X)) buttons |= BUTTON_SPECIAL;
  if (pressed(PAD_BUTTON_RB)) buttons |= BUTTON_SHIELD;

  const dpadUp = pressed(PAD_DPAD_UP);
  const dpadDown = pressed(PAD_DPAD_DOWN);
  const dpadLeft = pressed(PAD_DPAD_LEFT);
  const dpadRight = pressed(PAD_DPAD_RIGHT);

  const stickX =
    dpadLeft || dpadRight
      ? (dpadRight ? fx.ONE : 0) - (dpadLeft ? fx.ONE : 0)
      : axisToFixed(pad.axes[0] ?? 0);
  const stickY =
    dpadUp || dpadDown
      ? (dpadUp ? fx.ONE : 0) - (dpadDown ? fx.ONE : 0)
      : axisToFixed(-(pad.axes[1] ?? 0)); // invert: up should be positive Y

  return makeInputFrame(buttons, stickX, stickY);
}

/** True when an InputFrame carries no actual input: no buttons held and
 * both stick axes at rest (post-deadzone fixed-point zero). Shared by the
 * pollSlot() priority chain (a gamepad frame only outranks keyboard when it
 * is non-neutral) and by packages/app/src/net-match.ts's hadInput check --
 * kept here rather than duplicated so both agree on what "no input" means. */
export function isNeutralFrame(frame: InputFrame): boolean {
  return frame.buttons === 0 && frame.stickX === 0 && frame.stickY === 0;
}

export function listConnectedGamepads(): number[] {
  const pads = getGamepads();
  const result: number[] = [];
  for (let i = 0; i < pads.length; i++) {
    if (pads[i]?.connected) result.push(i);
  }
  return result;
}

/** The menu-relevant state of the first connected pad, for packages/app's
 *  gamepad menu module: D-pad/left stick direction and the raw pressed bits
 *  for A and B. Raw bits, not edge-detected: the menu module owns the
 *  "react on press, not while held" and "ignore a button already down when
 *  the screen appeared" rules. */
export interface GamepadMenuState {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  a: boolean;
  b: boolean;
}

const MENU_DEADZONE = 0.5;

export function readGamepadMenuState(): GamepadMenuState | null {
  const pads = getGamepads();
  let pad: Gamepad | null | undefined = null;
  for (let i = 0; i < pads.length; i++) {
    if (pads[i]?.connected) {
      pad = pads[i];
      break;
    }
  }
  if (!pad) return null;
  const held = (button: number): boolean => Boolean(pad.buttons[button]?.pressed);
  const axisX = pad.axes[0] ?? 0;
  const axisY = pad.axes[1] ?? 0;
  return {
    up: held(PAD_DPAD_UP) || axisY <= -MENU_DEADZONE,
    down: held(PAD_DPAD_DOWN) || axisY >= MENU_DEADZONE,
    left: held(PAD_DPAD_LEFT) || axisX <= -MENU_DEADZONE,
    right: held(PAD_DPAD_RIGHT) || axisX >= MENU_DEADZONE,
    a: held(PAD_BUTTON_A),
    b: held(PAD_BUTTON_B),
  };
}
