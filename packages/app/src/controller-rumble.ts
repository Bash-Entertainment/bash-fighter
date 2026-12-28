// Triggers dual-rumble haptic feedback on whichever gamepad is actively
// driving the local fighter, gated by the player's "Controller vibration"
// preference and observed InputSourceKind so idle desk pads stay silent (#308).
import type { InputSourceKind } from '@bash-fighter/input';

export type RumbleKind = 'landed' | 'taken' | 'knockout';

export interface RumbleParams {
  startDelay: number;
  duration: number;
  weakMagnitude: number;
  strongMagnitude: number;
}

export interface RumbleGamepad {
  connected?: boolean;
  vibrationActuator?: {
    playEffect?: (type: 'dual-rumble', params: RumbleParams) => unknown;
  } | null;
}

export interface RumbleTarget {
  enabled: boolean;
  inputSource: InputSourceKind;
  gamepadIndex: number | null;
  getGamepads?: () => ArrayLike<RumbleGamepad | null> | null | undefined;
}

function browserGamepads(): ArrayLike<RumbleGamepad | null> {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return [];
  }
  return (navigator.getGamepads() as ArrayLike<RumbleGamepad | null> | null) ?? [];
}

function computeRumbleParams(kind: RumbleKind, strength: number, strong: boolean): RumbleParams {
  if (kind === 'knockout') {
    return { startDelay: 0, duration: 300, weakMagnitude: 1, strongMagnitude: 1 };
  }
  const s = Math.max(0, Math.min(1, Number.isFinite(strength) ? strength : 0.5));
  if (kind === 'taken') {
    return {
      startDelay: 0,
      duration: strong ? 160 : 105,
      weakMagnitude: Math.min(1, 0.4 + 0.35 * s + (strong ? 0.15 : 0)),
      strongMagnitude: Math.min(1, 0.35 + 0.4 * s + (strong ? 0.15 : 0)),
    };
  }
  return {
    startDelay: 0,
    duration: strong ? 80 : 50,
    weakMagnitude: Math.min(1, 0.2 + 0.25 * s + (strong ? 0.1 : 0)),
    strongMagnitude: Math.min(1, 0.1 + 0.15 * s + (strong ? 0.1 : 0)),
  };
}

/** Plays a dual-rumble effect on the active gamepad when enabled and in use.
 *  Safe no-op when disabled, non-gamepad input is active, or no actuator exists. */
export function playControllerRumble(
  kind: RumbleKind,
  target: RumbleTarget,
  strength = 0.5,
  strong = false,
): void {
  if (!target.enabled || target.inputSource !== 'gamepad') return;
  if (target.gamepadIndex === null || target.gamepadIndex < 0) return;

  let pad: RumbleGamepad | null | undefined;
  try {
    const pads = (target.getGamepads ?? browserGamepads)();
    pad = pads?.[target.gamepadIndex];
  } catch {
    return;
  }
  if (!pad || pad.connected === false || !pad.vibrationActuator?.playEffect) return;

  const params = computeRumbleParams(kind, strength, strong);
  try {
    void Promise.resolve(pad.vibrationActuator.playEffect('dual-rumble', params)).catch(() => {});
  } catch {
    // Ignore browsers or controllers whose haptic actuator rejects or throws.
  }
}
