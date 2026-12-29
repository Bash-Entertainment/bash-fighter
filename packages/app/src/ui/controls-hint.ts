import { DEFAULT_P1_BINDING, type KeyBinding } from '@bash-fighter/input';
import { formatKeyHints } from './binding-keycaps.ts';

// A reminder of the controls, shown at the start of a match to a player who
// has not attacked yet. It stays up until they press something or the match
// ends for them (the match flows call dispose()). The "you have seen this"
// flag is only written once they attack, so someone who presses nothing gets
// the hint again next time.
const STORAGE_KEY = 'bash-fighter:seen-controls-hint';
/** Fired by NetMatch the first tick the local seat presses attack. */
export const LOCAL_ATTACK_EVENT = 'bash-fighter:local-attack';
// Real sessions load the game, watch a match for ten or fifteen seconds and
// leave without ever pressing anything. The quiet strip at the bottom is easy
// to read past, so if nothing has been pressed by this point it gets louder.
const URGENT_AFTER_MS = 5000;
const LINGER_AFTER_INPUT_MS = 1200;
const FADE_MS = 600;

const TOUCH_TEXT = 'Drag the stick to move · tap Jump and Attack';
const TOUCH_URGENT = 'You are in the match. Drag the stick to move, tap Attack';
const TOUCH_ATTACK_NEXT = 'Now tap Attack to hit';
const ATTACK_NEXT_MAX_MS = 30000;

export class ControlsHint {
  private readonly el: HTMLDivElement;
  private readonly getP1Binding: () => KeyBinding;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private listening = false;
  private disposed = false;
  private touch = false;
  private moved = false;
  private readonly onInput = (): void => this.noteMovement();
  private readonly onAttack = (): void => this.acknowledge();

  get isVisible(): boolean {
    return !this.el.classList.contains('hidden');
  }

  constructor(parent: HTMLElement, getP1Binding: () => KeyBinding = () => DEFAULT_P1_BINDING) {
    this.getP1Binding = getP1Binding;
    this.el = document.createElement('div');
    this.el.id = 'controls-hint';
    this.el.className = 'controls-hint hidden';
    this.el.textContent = formatKeyHints(this.getP1Binding()).controlsText;
    parent.appendChild(this.el);
  }

  /** Refreshes keyboard hint copy if a key was rebound while the hint is open. */
  refreshText(): void {
    if (this.touch) return;
    const hints = formatKeyHints(this.getP1Binding());
    if (this.moved) this.el.textContent = hints.controlsAttackNext;
    else if (this.el.classList.contains('urgent')) this.el.textContent = hints.controlsUrgent;
    else this.el.textContent = hints.controlsText;
  }

  /** Call once per match start. Skipped for players who have already
   * played with it up (tracked in localStorage), so returning players who
   * know the controls are never nagged. */
  maybeShow(touch = false): void {
    if (this.hasPlayed()) return;
    this.touch = touch;
    this.el.textContent = touch ? TOUCH_TEXT : formatKeyHints(this.getP1Binding()).controlsText;
    this.el.classList.toggle('touch', touch);
    this.show();
  }

  private hasPlayed(): boolean {
    try {
      return localStorage.getItem(STORAGE_KEY) === '1';
    } catch {
      // localStorage unavailable (privacy mode etc.) -- fail open and show it.
      return false;
    }
  }

  private show(): void {
    this.disposed = false;
    this.clearTimers();
    this.moved = false;
    this.el.classList.remove('hidden', 'fading', 'urgent');
    if (!this.listening) {
      this.listening = true;
      window.addEventListener('keydown', this.onInput);
      window.addEventListener('pointerdown', this.onInput);
      window.addEventListener(LOCAL_ATTACK_EVENT, this.onAttack);
    }
    this.timers.push(setTimeout(() => this.escalate(), URGENT_AFTER_MS));
  }

  /** Nothing pressed yet: say so plainly instead of listing keys quietly. */
  private escalate(): void {
    if (this.disposed || this.el.classList.contains('hidden')) return;
    this.el.classList.add('urgent');
    this.el.textContent = this.touch ? TOUCH_URGENT : formatKeyHints(this.getP1Binding()).controlsUrgent;
  }

  /** Any key or touch that was not an attack: they found movement, so point
   * at attack instead of repeating the whole list. */
  private noteMovement(): void {
    if (this.disposed || this.moved) return;
    this.moved = true;
    this.clearTimers();
    this.el.classList.remove('fading', 'hidden');
    this.el.classList.add('urgent');
    this.el.textContent = this.touch ? TOUCH_ATTACK_NEXT : formatKeyHints(this.getP1Binding()).controlsAttackNext;
    this.timers.push(setTimeout(() => this.fade(), ATTACK_NEXT_MAX_MS));
  }

  /** The player attacked: remember that, then get out of the way. */
  private acknowledge(): void {
    if (this.disposed) return;
    try {
      localStorage.setItem(STORAGE_KEY, '1');
    } catch {
      /* ignore */
    }
    this.stopListening();
    this.clearTimers();
    this.el.classList.remove('urgent');
    this.timers.push(setTimeout(() => this.fade(), LINGER_AFTER_INPUT_MS));
  }

  private fade(): void {
    if (this.disposed) return;
    this.el.classList.add('fading');
    this.timers.push(setTimeout(() => {
      if (this.disposed) return;
      this.el.classList.add('hidden');
    }, FADE_MS));
  }

  private stopListening(): void {
    if (!this.listening) return;
    this.listening = false;
    window.removeEventListener('keydown', this.onInput);
    window.removeEventListener('pointerdown', this.onInput);
    window.removeEventListener(LOCAL_ATTACK_EVENT, this.onAttack);
  }

  private clearTimers(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  dispose(): void {
    this.disposed = true;
    this.stopListening();
    this.clearTimers();
    this.el.classList.remove('fading', 'urgent');
    this.el.classList.add('hidden');
  }
}
