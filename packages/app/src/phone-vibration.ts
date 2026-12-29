// Triggers short haptic pulses on Android/touch phones via navigator.vibrate
// when touch is the active InputSourceKind, rate-limited so hit flurries
// never turn into a continuous buzz (#309). iOS Safari and browsers without
// navigator.vibrate are no-ops.
import type { InputSourceKind } from '@bash-fighter/input';

export const PHONE_VIBRATE_LANDED_MS = 15;
export const PHONE_VIBRATE_STRONG_MS = 40;
export const PHONE_VIBRATE_COOLDOWN_MS = 100;

export type PhoneVibrationKind = 'landed' | 'strongTaken' | 'knockout';

export interface PhoneVibrationTarget {
  enabled: boolean;
  inputSource: InputSourceKind;
  nowMs?: number;
  vibrate?: ((ms: number) => unknown) | null;
}

function durationForKind(kind: PhoneVibrationKind): number {
  return kind === 'landed' ? PHONE_VIBRATE_LANDED_MS : PHONE_VIBRATE_STRONG_MS;
}

function defaultNowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/** Rate-limits short phone vibration pulses (default once per 100 ms) so
 *  multi-hit bursts feel crisp rather than buzzing continuously. */
export class PhoneVibrationThrottle {
  private lastPulseAtMs = -Infinity;
  private readonly cooldownMs: number;

  constructor(cooldownMs = PHONE_VIBRATE_COOLDOWN_MS) {
    this.cooldownMs = cooldownMs;
  }

  /** Plays the pulse if enabled, touch input is active, vibration is supported,
   *  and the cooldown has elapsed. Returns true when a pulse was fired. */
  trigger(kind: PhoneVibrationKind, target: PhoneVibrationTarget): boolean {
    if (!target.enabled || target.inputSource !== 'touch') return false;

    const nowMs = target.nowMs ?? defaultNowMs();
    if (nowMs - this.lastPulseAtMs < this.cooldownMs) return false;

    const ms = durationForKind(kind);
    try {
      if (target.vibrate !== undefined) {
        if (typeof target.vibrate !== 'function') return false;
        target.vibrate(ms);
      } else if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        // Call as a method on navigator to preserve WebIDL `this` binding.
        navigator.vibrate(ms);
      } else {
        return false;
      }
    } catch {
      return false;
    }

    this.lastPulseAtMs = nowMs;
    return true;
  }
}
