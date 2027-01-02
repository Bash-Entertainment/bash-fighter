// Gamepad menu navigation (#507): the title screen says a pad works, but
// InputManager only reads pads inside a match. This module polls the first
// connected pad while a menu, end screen, overlay or panel is open and
// moves DOM focus / clicks buttons for it, and does nothing during a match
// (no layer is visible then).
import { readGamepadMenuState, type GamepadMenuState } from '@bash-fighter/input';

/** End screens sit over a match that just ended while the player is still
 *  mashing the pad: presses are accepted once this long has passed with
 *  nothing pressed or held, and every press during the wait starts it again. */
export const END_SCREEN_GRACE_MS = 1000;
export const GAMEPAD_FOCUS_CLASS = 'gamepad-focused';
/** Bubbling event fired by the focused control when the pad moves focus, so
 *  AutoContinue can treat a pad move like a key press. */
export const GAMEPAD_FOCUS_EVENT = 'bash-fighter:gamepad-focus';

export interface GamepadMenuLayer {
  /** Changes when a different screen takes over; re-appearing counts as a
   *  new screen for the "already down" rule. */
  key: string;
  root: HTMLElement;
  /** B: close the panel or go back. Absent on a screen with nowhere to go. */
  onBack?: () => void;
  /** Minimum quiet time (nothing pressed or held) before a press counts. */
  graceMs?: number;
  /** Preferred button when the pad first interacts with this screen. */
  primary?: () => HTMLElement | null;
}

type Direction = 'up' | 'down' | 'left' | 'right';
type ActionName = keyof GamepadMenuState;

const NEUTRAL: GamepadMenuState = { up: false, down: false, left: false, right: false, a: false, b: false };
const SELECTOR = 'button, summary, input, textarea, select, a[href], [tabindex]:not([tabindex="-1"])';

function isCandidate(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled) return false;
  if (typeof el.tabIndex === 'number' && el.tabIndex < 0) return false;
  if (el.style && el.style.display === 'none') return false;
  if (typeof el.closest === 'function' && el.closest('.hidden')) return false;
  // A real browser gives zero rects to controls inside a collapsed
  // <details> (the title's local-play block); the fake test DOM has no
  // getClientRects, so only apply this where the API exists.
  if (typeof el.getClientRects === 'function' && el.getClientRects().length === 0) return false;
  return true;
}

function candidates(root: HTMLElement): HTMLElement[] {
  const found = Array.from(root.querySelectorAll(SELECTOR) as unknown as ArrayLike<HTMLElement>);
  return found.filter(isCandidate);
}

function isPrimary(el: HTMLElement): boolean {
  return el.classList?.contains('btn-primary') === true;
}

function isTextEntry(el: HTMLElement | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag !== 'INPUT') return false;
  const type = (el as HTMLInputElement).type;
  return type === '' || type === 'text' || type === 'search' || type === 'email' || type === 'number';
}

function defaultCandidate(layer: GamepadMenuLayer, items: readonly HTMLElement[]): HTMLElement | null {
  const preferred = layer.primary?.();
  if (preferred && items.includes(preferred)) return preferred;
  return items.find(isPrimary) ?? items[0] ?? null;
}

function activeElement(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  return (document.activeElement as HTMLElement | null) ?? null;
}

/** True when the control shows the browser's keyboard focus ring. A
 *  button that only has focus from a mouse click does not match. */
function showsFocusRing(el: HTMLElement): boolean {
  return typeof el.matches === 'function' && el.matches(':focus-visible');
}

/** Pure edge detector: a fresh press this poll (down now, up last poll). */
export function freshPress(action: ActionName, state: GamepadMenuState, prev: GamepadMenuState): boolean {
  return state[action] && !prev[action];
}

function hasAnyInput(state: GamepadMenuState): boolean {
  return state.up || state.down || state.left || state.right || state.a || state.b;
}

export class GamepadMenuController {
  private readonly layers: () => readonly GamepadMenuLayer[];
  private readonly now: () => number;
  private readonly readPad: () => GamepadMenuState | null;
  private activeKey: string | null = null;
  // Last time a button or direction was pressed or held; end-screen grace
  // needs one full quiet period after it.
  private quietSince = 0;
  // Once this screen has seen that quiet period, every press counts.
  private graceOver = false;
  // True once the pad has actually produced input: the focus ring is only
  // shown on screen appearance when the pad was the last thing used.
  private padUsed = false;
  private prev: GamepadMenuState = NEUTRAL;
  private focused: HTMLElement | null = null;
  private rafHandle = 0;
  private readonly onOtherInput = (): void => {
    this.padUsed = false;
    this.clearFocus();
  };

  constructor(
    layers: () => readonly GamepadMenuLayer[],
    deps: { now?: () => number; readPad?: () => GamepadMenuState | null } = {},
  ) {
    this.layers = layers;
    this.now = deps.now ?? (() => performance.now());
    this.readPad = deps.readPad ?? readGamepadMenuState;
  }

  /** Runs poll() once per animation frame for the life of the page. */
  start(): void {
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('keydown', this.onOtherInput, true);
      window.addEventListener('pointerdown', this.onOtherInput, true);
    }
    if (typeof requestAnimationFrame !== 'function') return;
    const step = (): void => {
      this.poll();
      this.rafHandle = requestAnimationFrame(step);
    };
    this.rafHandle = requestAnimationFrame(step);
  }

  stop(): void {
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('keydown', this.onOtherInput, true);
      window.removeEventListener('pointerdown', this.onOtherInput, true);
    }
    if (typeof cancelAnimationFrame === 'function' && this.rafHandle !== 0) cancelAnimationFrame(this.rafHandle);
    this.rafHandle = 0;
    this.clearFocus();
    this.activeKey = null;
    this.prev = NEUTRAL;
  }

  /** The topmost layer currently on screen, or null during a match. */
  private activeLayer(): GamepadMenuLayer | null {
    for (const layer of this.layers()) {
      if (!layer.root.classList.contains('hidden')) return layer;
    }
    return null;
  }

  poll(): void {
    const layer = this.activeLayer();
    if (!layer) {
      this.clearFocus();
      this.activeKey = null;
      this.prev = NEUTRAL;
      return;
    }
    const state = this.readPad();
    const nowMs = this.now();
    const appeared = layer.key !== this.activeKey;
    if (appeared) {
      this.activeKey = layer.key;
      this.quietSince = nowMs;
      this.graceOver = false;
      this.clearFocus();
      // A dialog that focused its own Close button on open already has a
      // sensible starting point: show the pad ring there without moving it
      // -- but only when the pad is what the player has been using, so a
      // mouse-opened panel with no pad shows no ring.
      if (this.padUsed) {
        const active = activeElement();
        if (active && !isTextEntry(active) && candidates(layer.root).includes(active)) {
          this.focused = active;
          active.classList.add(GAMEPAD_FOCUS_CLASS);
        }
      }
    }
    if (!state) {
      this.prev = NEUTRAL;
      return;
    }
    this.adoptFocusedReplacement(layer);
    // Grace: presses count once `graceMs` has passed with nothing pressed or
    // held; any input during the wait restarts it. After that the screen
    // responds to every press, so moving and confirming is not slowed down.
    if (nowMs - this.quietSince >= (layer.graceMs ?? 0)) this.graceOver = true;
    if (hasAnyInput(state)) {
      this.padUsed = true;
      this.quietSince = nowMs;
    }
    // Already-down rule: a button held when the screen appeared is not a
    // press. Snapshotting it as prev means no edge until it goes up and
    // comes down again; a held button never fires twice.
    const prev = appeared ? state : this.prev;
    this.prev = state;
    if (!this.graceOver) return;

    if (freshPress('left', state, prev)) this.move(layer, 'left');
    else if (freshPress('right', state, prev)) this.move(layer, 'right');
    else if (freshPress('up', state, prev)) this.move(layer, 'up');
    else if (freshPress('down', state, prev)) this.move(layer, 'down');
    if (freshPress('a', state, prev)) this.activate(layer);
    else if (freshPress('b', state, prev)) layer.onBack?.();
  }

  /** A panel that redraws its controls (Controls when a key is chosen)
   *  leaves the remembered button out of the page. Follow whatever the
   *  panel focused in its place, so the ring stays on the same row. */
  private adoptFocusedReplacement(layer: GamepadMenuLayer): void {
    const prev = this.focused;
    if (!prev || candidates(layer.root).includes(prev)) return;
    const active = activeElement();
    if (!active || active === prev || isTextEntry(active) || !candidates(layer.root).includes(active)) return;
    prev.classList?.remove(GAMEPAD_FOCUS_CLASS);
    this.focused = active;
    active.classList?.add(GAMEPAD_FOCUS_CLASS);
  }

  private currentElement(items: readonly HTMLElement[]): HTMLElement | null {
    if (this.focused && items.includes(this.focused)) return this.focused;
    const active = activeElement();
    if (active && !isTextEntry(active) && items.includes(active) && showsFocusRing(active)) return active;
    return null;
  }

  private move(layer: GamepadMenuLayer, dir: Direction): void {
    const items = candidates(layer.root);
    if (items.length === 0) return;
    const current = this.currentElement(items);
    if (!current || current !== this.focused) {
      // First d-pad press after keyboard/mouse input only shows where the
      // pad is: highlight the control that already has the keyboard focus
      // ring or the default action, instead of jumping past it.
      this.setFocused(current ?? defaultCandidate(layer, items));
      return;
    }
    const delta = dir === 'left' || dir === 'up' ? -1 : 1;
    const idx = items.indexOf(current);
    this.setFocused(items[(idx + delta + items.length) % items.length] ?? null);
  }

  private activate(layer: GamepadMenuLayer): void {
    const items = candidates(layer.root);
    if (items.length === 0) return;
    const target = this.currentElement(items) ?? defaultCandidate(layer, items);
    if (!target) return;
    this.setFocused(target);
    if (typeof target.click === 'function') target.click();
    else target.dispatchEvent(new Event('click'));
  }

  private setFocused(el: HTMLElement | null): void {
    if (this.focused === el) return;
    this.clearFocus();
    this.focused = el;
    if (!el) return;
    el.classList?.add(GAMEPAD_FOCUS_CLASS);
    if (typeof el.focus === 'function') el.focus();
    if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
    // Bubble from the newly focused control so a host like AutoContinue can
    // treat a pad move like a key press.
    el.dispatchEvent(new Event(GAMEPAD_FOCUS_EVENT, { bubbles: true }));
  }

  private clearFocus(): void {
    if (this.focused) this.focused.classList?.remove(GAMEPAD_FOCUS_CLASS);
    this.focused = null;
  }
}
