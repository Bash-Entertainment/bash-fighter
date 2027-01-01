// Contextual "how do I attack" hint for a newcomer's first match. The
// trigger rule lives in ../attack-hint.ts; this owns the DOM and the
// once-per-match / gone-for-good-after-an-attack lifecycle. Presentation
// only: it reads samples and never feeds anything back into the sim.
import { isReducedMotion } from '@bash-fighter/render';
import { attackHintText, shouldShowAttackHint, type AttackHintSample } from '../attack-hint.ts';

export interface AttackHintTarget {
  /** Highlights the on-screen Attack button with a label; touch only. */
  setTouchAttackHint(on: boolean): void;
}

export class AttackHint {
  private readonly el: HTMLDivElement;
  // A getter, not a value: a touchscreen laptop turns touch on at its
  // first touch, after this was constructed (#479).
  private readonly getTouch: () => AttackHintTarget | null;
  private readonly attackKeyLabel: () => string;
  private visible = false;
  private spent = false;

  get isVisible(): boolean {
    return this.visible;
  }

  constructor(
    parent: HTMLElement,
    getTouch: () => AttackHintTarget | null,
    attackKeyLabel: () => string,
  ) {
    this.getTouch = getTouch;
    this.attackKeyLabel = attackKeyLabel;
    this.el = document.createElement('div');
    this.el.className = 'attack-hint hidden';
    this.el.setAttribute('aria-live', 'polite');
    parent.appendChild(this.el);
  }

  /** Call at each match start: the hint may show again once per match. */
  reset(): void {
    this.hide();
    this.spent = false;
  }

  /** Feeds the latest sample; returns true on the call that first shows it. */
  update(sample: AttackHintSample | null): boolean {
    if (this.spent) return false;
    if (sample?.attackOrSpecialPressed || sample === null) {
      if (this.visible || sample?.attackOrSpecialPressed) this.dismiss();
      return false;
    }
    if (this.visible || !shouldShowAttackHint(sample)) return false;
    this.visible = true;
    this.show();
    return true;
  }

  /** Re-renders a visible hint after touch capability turns on mid-match
   *  (touchscreen laptop's first touch, #479). */
  refreshTouch(): void {
    if (!this.visible) return;
    this.el.classList.add('hidden');
    this.getTouch()?.setTouchAttackHint(false);
    this.show();
  }

  private show(): void {
    const touch = this.getTouch();
    if (touch) {
      touch.setTouchAttackHint(true);
    } else {
      this.el.textContent = attackHintText(this.attackKeyLabel());
      this.el.classList.toggle('reduced', isReducedMotion());
      this.el.classList.remove('hidden');
    }
  }

  /** Hides the hint for the rest of this match. */
  dismiss(): void {
    this.spent = true;
    this.hide();
  }

  private hide(): void {
    this.visible = false;
    this.el.classList.add('hidden');
    this.getTouch()?.setTouchAttackHint(false);
  }
}
