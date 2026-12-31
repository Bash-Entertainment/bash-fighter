import {
  loadPersistedBindings,
  savePersistedBindings,
  DEFAULT_P1_BINDING,
  DEFAULT_P2_BINDING,
  type KeyBinding,
} from '@bash-fighter/input';
import { setReducedMotion } from '@bash-fighter/render';

// Reduced motion (accessibility, repo issue-shaped gap): persisted
// explicitly so a choice survives reload, but defaults to the OS-level
// `prefers-reduced-motion` media query the first time a player visits
// with nothing saved yet -- someone who has already told their system
// they get motion sickness from UI animation shouldn't have to also
// find and flip an in-game toggle before their first match.
const REDUCED_MOTION_KEY = 'bash-fighter-reduced-motion';
const CONTROLLER_VIBRATION_KEY = 'bash-fighter-controller-vibration';
const PHONE_VIBRATION_KEY = 'bash-fighter-phone-vibration';
const MENU_MUSIC_KEY = 'bash-fighter-menu-music';

function readStoredBoolPref(key: string): boolean | null {
  try {
    const stored = localStorage.getItem(key);
    if (stored === 'true') return true;
    if (stored === 'false') return false;
  } catch {
    // Storage blocked (strict cookie settings or embedded webviews):
    // fall back cleanly instead of failing the page boot.
  }
  return null;
}

function loadBoolPref(key: string, defaultValue: boolean): boolean {
  return readStoredBoolPref(key) ?? defaultValue;
}

function saveBoolPref(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Storage blocked: keep the in-memory value for this session.
  }
}

function loadReducedMotionPref(): boolean {
  const stored = readStoredBoolPref(REDUCED_MOTION_KEY);
  if (stored !== null) return stored;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** Anything with per-slot key bindings: a local Match's or a NetMatch's input. */
interface BindableInput {
  setBinding(slot: number, binding: KeyBinding): void;
}

/** The player's persisted control preferences: key bindings and reduced
 * motion. Volume and mute are persisted by AudioManager itself. */
export class PlayerPreferences {
  // Key-remapping settings (repo issue #9). Bindings live here -- one
  // source of truth applied to whichever InputManager(s) are currently
  // live (local Match, online NetMatch, or both if a player somehow has
  // one of each queued up) -- rather than each match owning its own copy
  // that would silently diverge from what the panel shows.
  readonly bindings: { p1: KeyBinding; p2: KeyBinding };
  private reducedMotionPref: boolean;
  private controllerVibrationPref: boolean;
  private phoneVibrationPref: boolean;
  private menuMusicPref: boolean;

  constructor() {
    const persisted = loadPersistedBindings();
    this.bindings = {
      p1: persisted ? persisted.p1 : DEFAULT_P1_BINDING,
      p2: persisted ? persisted.p2 : DEFAULT_P2_BINDING,
    };
    this.reducedMotionPref = loadReducedMotionPref();
    this.controllerVibrationPref = loadBoolPref(CONTROLLER_VIBRATION_KEY, true);
    this.phoneVibrationPref = loadBoolPref(PHONE_VIBRATION_KEY, true);
    this.menuMusicPref = loadBoolPref(MENU_MUSIC_KEY, true);
    setReducedMotion(this.reducedMotionPref);
  }

  get reducedMotion(): boolean {
    return this.reducedMotionPref;
  }

  get controllerVibration(): boolean {
    return this.controllerVibrationPref;
  }

  get phoneVibration(): boolean {
    return this.phoneVibrationPref;
  }

  get menuMusic(): boolean {
    return this.menuMusicPref;
  }

  setBinding(slot: 0 | 1, binding: KeyBinding): void {
    if (slot === 0) this.bindings.p1 = binding;
    else this.bindings.p2 = binding;
    savePersistedBindings(this.bindings.p1, this.bindings.p2);
  }

  setReducedMotion(reduced: boolean): void {
    this.reducedMotionPref = reduced;
    saveBoolPref(REDUCED_MOTION_KEY, reduced);
    setReducedMotion(reduced);
  }

  setControllerVibration(enabled: boolean): void {
    this.controllerVibrationPref = enabled;
    saveBoolPref(CONTROLLER_VIBRATION_KEY, enabled);
  }

  setPhoneVibration(enabled: boolean): void {
    this.phoneVibrationPref = enabled;
    saveBoolPref(PHONE_VIBRATION_KEY, enabled);
  }

  setMenuMusic(enabled: boolean): void {
    this.menuMusicPref = enabled;
    saveBoolPref(MENU_MUSIC_KEY, enabled);
  }

  applyBindings(input: BindableInput): void {
    input.setBinding(0, this.bindings.p1);
    input.setBinding(1, this.bindings.p2);
  }
}
