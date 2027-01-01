import type { Match } from '../match.ts';
import type { NetMatch } from '../net-match.ts';
import type { SimMatchAdapter } from '../spectator/sim-adapter.ts';
import type { SpectatorController } from '../spectator/controller.ts';

/** The app's one record of which match currently owns the canvas: the
 * local (offline) Match, the online NetMatch, and the local match's
 * spectator wiring. Shared by the local and online flows, the settings
 * panel and the keyboard shortcuts, so all of them see the same match
 * rather than each holding a copy that could silently go stale. */
export class MatchSession {
  match: Match | null = null;
  netMatch: NetMatch | null = null;
  adapter: SimMatchAdapter | null = null;
  spectator: SpectatorController | null = null;
  // Tracks which mode the most recently finished match was so the shared
  // win screen's "Rematch" button starts another match of the *same* kind
  // instead of always dropping back into the local two-player harness --
  // see the comment in end-screens.ts for the bug this fixes.
  lastMatchWasOnline = false;
  /** performance.now() when the current online match began for this
   * client, or 0 before the first one. Read by the exit-intent prompt. */
  liveMatchBeganAtMs = 0;
  private generation = 0;
  // Which full-screen panel is open (Controls, Moves, Feedback). A local
  // match pauses while any of them covers it; an online match never pauses.
  private readonly openPanels = new Set<'controls' | 'moves' | 'feedback'>();
  private readonly panelListeners = new Set<(open: boolean) => void>();
  private switchingPanels = false;
  private announcedPanelOpen = false;

  /** Starts a new match generation. Every per-frame loop of an older
   * match sees isCurrent() turn false and stops rescheduling itself. */
  nextGeneration(): number {
    return ++this.generation;
  }

  isCurrent(generation: number): boolean {
    return generation === this.generation;
  }

  get currentGeneration(): number {
    return this.generation;
  }

  /** True while a local match is the one being played. The panels use this
   * to show their local-match notice. */
  isLocalMatchRunning(): boolean {
    return Boolean(this.match && !this.netMatch);
  }

  /** True while a Controls/Moves/Feedback panel is covering the game. A local
   * match started under an already-open panel begins paused instead of running
   * behind it. */
  hasOpenPanel(): boolean {
    return this.openPanels.size > 0;
  }

  /** Called once per open/close transition of the Controls/Moves/Feedback
   * panels, before pause/resume, so online flows can defer UI until the panel
   * is gone. Returns an unsubscribe function. */
  onPanelChange(listener: (open: boolean) => void): () => void {
    this.panelListeners.add(listener);
    return () => {
      this.panelListeners.delete(listener);
    };
  }

  /** A full-screen Controls/Moves/Feedback panel opened or closed. A local
   * match pauses while any of them is open and resumes from where it stopped
   * when the last one closes; online matches keep running regardless. */
  setPanelOpen(panel: 'controls' | 'moves' | 'feedback', open: boolean): void {
    if (open) this.openPanels.add(panel);
    else this.openPanels.delete(panel);
    if (!this.switchingPanels) this.announcePanelChange();
  }

  /** Runs a swap from Controls to Moves or back. The moment in between, with
   * both closed, does not count: a local match stays paused and a waiting
   * rating question keeps waiting (#477). */
  withPanelSwitch(run: () => void): void {
    this.switchingPanels = true;
    try {
      run();
    } finally {
      this.switchingPanels = false;
      this.announcePanelChange();
    }
  }

  private announcePanelChange(): void {
    const isOpen = this.hasOpenPanel();
    if (isOpen === this.announcedPanelOpen) return;
    this.announcedPanelOpen = isOpen;
    for (const listener of this.panelListeners) listener(isOpen);
    if (this.netMatch || !this.match) return;
    if (isOpen) this.match.pause();
    else this.match.resume();
  }

  /** True while either an online or local match is actively underway (past
   *  the lobby/waiting screen and not yet finished). */
  isMatchActive(): boolean {
    if (this.netMatch) return this.netMatch.hasStarted() && !this.netMatch.isOver();
    if (this.match) return !this.match.isOver();
    return false;
  }

  /** Stops and clears the current online match before another flow takes
   * ownership of the canvas. Clear the reference first so callbacks during
   * teardown cannot make the session look online-active. */
  stopNetMatch(): void {
    const netMatch = this.netMatch;
    this.netMatch = null;
    if (!netMatch) return;
    netMatch.stop();
    netMatch.renderer.destroy();
  }
}
