// Full-screen overlay for the two moments a player must not be left
// guessing what happened or what to do next: elimination ("you're out,
// here's exactly what happens if you click") and a lost connection
// ("here's what happened, here's how to try again"). Replaces a silent
// black canvas or a small corner-chip-only state with something a
// first-time player can actually read and act on.
//
// Deliberately not a takeover of the whole page forever -- callers hide()
// it the moment the situation resolves (reconnected, new match joined).
export interface MatchOverlayAction {
  label: string;
  /** `autoContinued` is true only when the countdown fired it, not a click. */
  onClick: (autoContinued?: boolean) => void;
  /** 'primary' (amber, the expected next click) or 'plain' (quiet text
   * link, an alternative). Defaults to 'primary'. */
  kind?: 'primary' | 'plain';
  /** When set, this action fires on its own after this many seconds and
   * its label counts down so the player can see it coming. Added
   * 2026-09-19: many sessions end at the player's own
   * elimination, while the button that would
   * have given them another match sat there unpressed. Any other action
   * on the overlay cancels the countdown. */
  autoAfterSec?: number;
}

export interface MatchOverlayContent {
  /** Small label above the title, e.g. "ELIMINATED" or "CONNECTION LOST".
   * Kept short and plain -- not a decorative eyebrow, an actual status
   * word the player needs. */
  kicker?: string;
  title: string;
  message: string;
  actions: MatchOverlayAction[];
  /** 'default' | 'danger' -- danger tints the kicker/accent red for a
   * genuine failure (lost connection) vs the neutral/amber tone used for
   * a normal in-game event (elimination). */
  tone?: 'default' | 'danger';
}

/** Slot label for the winner line in announceWinner, matching the HUD's
 * own '#' + (slot + 1) convention (packages/app/src/ui/hud.ts). */
function slotLabel(slot: number): string {
  return `#${slot + 1}`;
}

/** Pure text logic for announceWinner, split out so it has regression
 * coverage without needing a DOM (see match-overlay.test.ts) -- this is
 * the part that was actually wrong (missing entirely) in the 2026-09-10
 * stranded-spectator bug, not the DOM plumbing around it. */
/** The clause offering to keep watching the match. Once the match has
 * ended that offer is false, so announceWinner strips it back out --
 * which only works if callers use this exact constant to build the
 * message. Seen live on production 2026-09-11: an eliminated player's
 * overlay said "or keep watching this one play out" directly above a
 * single "Play again" button, the Keep spectating action having correctly
 * been removed. */
const KEEP_WATCHING_PHRASE = 'keep watching this one play out';
export const SPECTATE_OFFER = `, or ${KEEP_WATCHING_PHRASE}`;

/** The sentence promising the overlay will start the next match by itself.
 * Like SPECTATE_OFFER it must be built from this constant so it can be
 * taken back out when the countdown stops and the overlay stays open
 * (#485). */
export const AUTO_CONTINUE_OFFER = 'A new match starts on its own in a few seconds';

/** Drops the auto-continue promise from a message once its countdown has
 * been stopped -- either by opening feedback/the match ending while the
 * overlay stays up -- so the screen never promises a match that will not
 * start. Pure, so match-overlay.test.ts covers it without a DOM. */
export function messageWithoutAutoContinue(message: string): string {
  if (!message.includes(AUTO_CONTINUE_OFFER)) return message;
  const rest = message
    .replace(`${AUTO_CONTINUE_OFFER}, or `, 'You can ')
    .replace(`${AUTO_CONTINUE_OFFER}.`, '')
    .replace(`${AUTO_CONTINUE_OFFER}, `, '')
    .replace(AUTO_CONTINUE_OFFER, '')
    .trim();
  return rest.replace(/^[,;]\s*/, '').replace(/^./, (c) => c.toUpperCase());
}

/** Rewrites an eliminated-player message for a match that has ended:
 * the offer to keep watching and the promise of another match starting on
 * its own both no longer apply. Pure, so it is covered by
 * match-overlay.test.ts. */
export function messageAfterMatchEnd(message: string): string {
  const stoppedSpectateOffer = `You can ${KEEP_WATCHING_PHRASE}`;
  const rest = message
    .replace(SPECTATE_OFFER, '')
    .replace(`${stoppedSpectateOffer}.`, '')
    .replace(stoppedSpectateOffer, '')
    .trim();
  return messageWithoutAutoContinue(rest);
}

export function winnerAnnouncementLine(
  winnerSlot: number | null,
  localSlot: number | null | undefined,
  nameFor?: (slot: number) => string,
): string {
  if (winnerSlot == null) return 'The match ended with no winner.';
  if (localSlot != null && localSlot === winnerSlot) return 'The match ended. You won it!';
  const label = nameFor ? nameFor(winnerSlot) : slotLabel(winnerSlot);
  return `The match ended. ${label} won.`;
}

/** Label for an action that is counting itself down, e.g.
 * "Play again (8)". Pure so the wording has coverage without a DOM. */
export function countdownLabel(base: string, secondsLeft: number): string {
  if (secondsLeft <= 0) return base;
  return `${base} (${secondsLeft})`;
}

const DANGER_SPACE_GRACE_MS = 2000;

function keyId(e: Event): string {
  const ke = e as KeyboardEvent;
  return ke.code || ke.key || '';
}

function isSpaceKey(e: Event): boolean {
  const ke = e as KeyboardEvent;
  return ke.code === 'Space' || ke.key === ' ';
}

function isActivationKey(e: Event): boolean {
  const ke = e as KeyboardEvent;
  return isSpaceKey(e) || ke.code === 'Enter' || ke.code === 'NumpadEnter' || ke.key === 'Enter';
}

export class MatchOverlay {
  readonly root: HTMLDivElement;
  private readonly panel: HTMLDivElement;
  private readonly kickerEl: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly messageEl: HTMLDivElement;
  private readonly actionsEl: HTMLDivElement;
  private readonly liveEl: HTMLDivElement;
  private countdownTimer: ReturnType<typeof setInterval> | null = null;
  private countdownBtn: HTMLButtonElement | null = null;
  private countdownBtnLabel = '';
  private readonly heldKeys = new Set<string>();
  private suppressedKeys = new Set<string>();
  private dangerSpaceGraceUntil = 0;
  private blockKeyClick = false;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.id = 'match-overlay';
    this.root.className = 'match-overlay hidden';
    this.root.innerHTML = `
      <div class="match-overlay-panel">
        <div class="match-overlay-kicker"></div>
        <div class="match-overlay-title" id="match-overlay-title"></div>
        <div class="match-overlay-message" id="match-overlay-message"></div>
        <div class="match-overlay-actions"></div>
        <div class="match-overlay-live visually-hidden" role="status" aria-live="polite" aria-atomic="true"></div>
      </div>
    `;
    this.panel = this.root.querySelector('.match-overlay-panel') as HTMLDivElement;
    this.kickerEl = this.root.querySelector('.match-overlay-kicker') as HTMLDivElement;
    this.titleEl = this.root.querySelector('.match-overlay-title') as HTMLDivElement;
    this.messageEl = this.root.querySelector('.match-overlay-message') as HTMLDivElement;
    this.actionsEl = this.root.querySelector('.match-overlay-actions') as HTMLDivElement;
    this.liveEl = this.root.querySelector('.match-overlay-live') as HTMLDivElement;
    this.installWindowKeyTracker();
    parent.appendChild(this.root);
  }

  private installWindowKeyTracker(): void {
    if (typeof window === 'undefined') return;
    window.addEventListener('keydown', (e: Event) => {
      const id = keyId(e);
      if (id) this.heldKeys.add(id);
    });
    window.addEventListener('keyup', (e: Event) => {
      const id = keyId(e);
      if (!id) return;
      this.heldKeys.delete(id);
      this.suppressedKeys.delete(id);
    });
    window.addEventListener('blur', () => {
      this.heldKeys.clear();
      this.suppressedKeys.clear();
    });
  }

  private suppressTrailingClick(): void {
    this.blockKeyClick = true;
    queueMicrotask(() => {
      this.blockKeyClick = false;
    });
  }

  private attachButtonKeyGuard(btn: HTMLButtonElement): void {
    btn.addEventListener('pointerdown', () => {
      this.blockKeyClick = false;
    });
    btn.addEventListener('mousedown', () => {
      this.blockKeyClick = false;
    });
    btn.addEventListener('keydown', (e: Event) => {
      if (!isActivationKey(e)) return;
      const ke = e as KeyboardEvent;
      const id = keyId(e);
      // Block held repeats, pre-held activation keys, and any Space press
      // inside the 2s post-disconnect grace window; Enter works immediately
      // unless held when the danger overlay appeared.
      if (ke.repeat || (isSpaceKey(e) && Date.now() < this.dangerSpaceGraceUntil) || this.suppressedKeys.has(id)) {
        e.preventDefault();
        if (id) this.suppressedKeys.add(id);
        this.suppressTrailingClick();
        return;
      }
      this.blockKeyClick = false;
    });
    btn.addEventListener('keyup', (e: Event) => {
      if (!isActivationKey(e)) return;
      const id = keyId(e);
      if ((isSpaceKey(e) && Date.now() < this.dangerSpaceGraceUntil) || this.suppressedKeys.has(id)) {
        e.preventDefault();
        this.suppressTrailingClick();
      }
      this.suppressedKeys.delete(id);
    });
  }

  private setAlertDialogRole(active: boolean): void {
    if (active) {
      this.panel.setAttribute('role', 'alertdialog');
      this.panel.setAttribute('aria-modal', 'true');
      this.panel.setAttribute('aria-labelledby', 'match-overlay-title');
      this.panel.setAttribute('aria-describedby', 'match-overlay-message');
    } else {
      this.panel.removeAttribute('role');
      this.panel.removeAttribute('aria-modal');
      this.panel.removeAttribute('aria-labelledby');
      this.panel.removeAttribute('aria-describedby');
    }
  }

  show(content: MatchOverlayContent): void {
    const wasVisible = this.isVisible;
    const wasDanger = wasVisible && this.panel.dataset.tone === 'danger';
    const isDanger = content.tone === 'danger';
    const active = typeof document !== 'undefined' ? document.activeElement : null;
    const prevButtons = Array.from(this.actionsEl.querySelectorAll('button'));
    const focusedIndex = active ? prevButtons.indexOf(active as HTMLButtonElement) : -1;
    const focusWasInside =
      active !== null && typeof this.panel.contains === 'function' && this.panel.contains(active as Node);

    this.cancelCountdown();
    const nextKicker = content.kicker ?? '';
    if (this.kickerEl.textContent !== nextKicker) {
      this.kickerEl.textContent = nextKicker;
    }
    this.kickerEl.classList.toggle('hidden', !content.kicker);
    const titleChanged = this.titleEl.textContent !== content.title;
    if (titleChanged) this.titleEl.textContent = content.title;
    const messageChanged = this.messageEl.textContent !== content.message;
    if (messageChanged) this.messageEl.textContent = content.message;
    delete this.messageEl.dataset.winnerAnnounced;
    this.panel.dataset.tone = content.tone ?? 'default';
    this.setAlertDialogRole(isDanger);

    this.actionsEl.innerHTML = '';
    const buttons: HTMLButtonElement[] = [];
    for (const action of content.actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = action.kind === 'plain' ? 'btn btn-plain' : 'btn btn-primary';
      btn.textContent = action.label;
      if (isDanger) this.attachButtonKeyGuard(btn);
      btn.addEventListener('click', () => {
        if (isDanger && this.blockKeyClick) {
          this.blockKeyClick = false;
          return;
        }
        this.cancelCountdown();
        action.onClick();
      });
      this.actionsEl.appendChild(btn);
      buttons.push(btn);
      if (action.autoAfterSec && action.autoAfterSec > 0) {
        this.startCountdown(btn, action);
      }
    }

    const mainBtnIndex = content.actions.findIndex((a) => a.kind !== 'plain');
    const mainBtn = (mainBtnIndex >= 0 ? buttons[mainBtnIndex] : buttons[0]) ?? null;

    if (isDanger && !wasDanger) {
      this.suppressedKeys = new Set(this.heldKeys);
      this.dangerSpaceGraceUntil = Date.now() + DANGER_SPACE_GRACE_MS;
      this.blockKeyClick = false;
    } else if (!isDanger) {
      this.suppressedKeys.clear();
      this.dangerSpaceGraceUntil = 0;
      this.blockKeyClick = false;
    }

    this.root.classList.remove('hidden');

    if (isDanger && !wasDanger) {
      mainBtn?.focus();
    } else if (wasVisible && focusWasInside) {
      // show() rebuilds buttons on every state update; put focus back on the button it was on.
      (buttons[focusedIndex] ?? mainBtn)?.focus();
    }

    // Focus moving into the alertdialog announces the initial title and message
    // once; only drive the live region when an already-visible alert updates to
    // a different message (never on repeated identical ticks or countdowns).
    if (isDanger && wasDanger && (titleChanged || messageChanged)) {
      const announcement = content.message ? `${content.title}. ${content.message}` : content.title;
      if (this.liveEl.textContent !== announcement) {
        this.liveEl.textContent = announcement;
      }
    }
  }

  hide(): void {
    this.cancelCountdown();
    this.root.classList.add('hidden');
    this.setAlertDialogRole(false);
    this.panel.dataset.tone = 'default';
    this.liveEl.textContent = '';
    this.suppressedKeys.clear();
    this.dangerSpaceGraceUntil = 0;
    this.blockKeyClick = false;
  }

  private startCountdown(btn: HTMLButtonElement, action: MatchOverlayAction): void {
    let left = Math.ceil(action.autoAfterSec as number);
    this.countdownBtn = btn;
    this.countdownBtnLabel = action.label;
    btn.textContent = countdownLabel(action.label, left);
    this.countdownTimer = setInterval(() => {
      left -= 1;
      if (left > 0) {
        btn.textContent = countdownLabel(action.label, left);
        return;
      }
      this.cancelCountdown();
      btn.textContent = action.label;
      action.onClick(true);
    }, 1000);
  }

  private cancelCountdown(): void {
    if (this.countdownTimer === null) return;
    clearInterval(this.countdownTimer);
    this.countdownTimer = null;
    if (this.countdownBtn !== null) {
      this.countdownBtn.textContent = this.countdownBtnLabel;
      this.countdownBtn = null;
    }
    this.messageEl.textContent = messageWithoutAutoContinue(this.messageEl.textContent ?? '');
  }

  /** 2026-09-10: a spectator who was already eliminated (their own
   * placement overlay from onEliminated) must still be told who won once
   * the match genuinely resolves -- "no terminal state may leave the
   * player with nothing to say happened" applies to them too, even if
   * they clicked "Keep spectating" and dismissed the overlay. Appends the
   * winner line to whatever message is already showing (or re-shows the
   * overlay with just the winner line if it had been dismissed) without
   * keeping their "Play again" action and dropping "Keep spectating",
   * which is meaningless once the match is over. Safe to call multiple times. */
  announceWinner(
    winnerSlot: number | null,
    localSlot: number | null | undefined,
    nameFor?: (slot: number) => string,
    note = '',
  ): void {
    const already = this.messageEl.dataset.winnerAnnounced === String(winnerSlot);
    if (already) return;
    const line = winnerAnnouncementLine(winnerSlot, localSlot, nameFor);
    const base = messageAfterMatchEnd(this.messageEl.textContent ?? '');
    this.messageEl.textContent = `${base} ${line} ${note}`.trim();
    this.messageEl.dataset.winnerAnnounced = String(winnerSlot);
    // Once the match has genuinely ended there is nothing left to spectate,
    // so a "Keep spectating" action would dismiss the overlay into a frozen
    // final frame with no way back. Drop it and leave "Play again" alone.
    for (const btn of Array.from(this.actionsEl.querySelectorAll('button'))) {
      if (btn.textContent === 'Keep spectating') btn.remove();
    }
    // The match has resolved, so stop any auto-requeue countdown: the
    // action that would have cancelled it ("Keep spectating") has just
    // been removed, and yanking the player out of the winner
    // announcement they cannot opt out of would be a trap.
    this.cancelCountdown();
    for (const btn of Array.from(this.actionsEl.querySelectorAll('button'))) {
      const stripped = btn.textContent?.replace(/\s*\(\d+\)$/, '');
      if (stripped && stripped !== btn.textContent) btn.textContent = stripped;
    }
    this.root.classList.remove('hidden');
  }

  get isVisible(): boolean {
    return !this.root.classList.contains('hidden');
  }
}
