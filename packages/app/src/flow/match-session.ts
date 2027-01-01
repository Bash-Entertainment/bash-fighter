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
  // Which of the full-screen Controls/Moves panels is open. A local match
  // pauses while any of them covers it; an online match never pauses.
  private readonly openPanels = new Set<'controls' | 'moves'>();
  // Set while a C/M shortcut swaps one panel for the other, so hiding the
  // old panel and showing the new one never resumes the local match in
  // between (#477).
  private panelSwitchDepth = 0;
  private resumeAfterPanelSwitch = false;

  /** Starts a new match generation. Every per-frame loop of an older
   * match sees isCurrent() turn false and stops rescheduling itself. */
  nextGeneration(): number {
    return ++this.generation;
  }

  isCurrent(generation: number): boolean {
    return generation === this.generation;
  }

  /** True while a local match is the one being played. The panels use this
   * to show their local-match notice. */
  isLocalMatchRunning(): boolean {
    return Boolean(this.match && !this.netMatch);
  }

  /** True while a Controls/Moves panel is covering the game. A local match
   * started under an already-open panel begins paused instead of running
   * behind it. */
  hasOpenPanel(): boolean {
    return this.openPanels.size > 0;
  }

  /** A full-screen Controls/Moves panel opened or closed. A local match
   * pauses while any of them is open and resumes from where it stopped when
   * the last one closes; online matches keep running regardless. */
  setPanelOpen(panel: 'controls' | 'moves', open: boolean): void {
    const wasOpen = this.openPanels.size > 0;
    if (open) this.openPanels.add(panel);
    else this.openPanels.delete(panel);
    const isOpen = this.openPanels.size > 0;
    if (wasOpen === isOpen || this.netMatch || !this.match) return;
    if (isOpen) {
      // Already paused from before the switch: nothing to do.
      if (this.resumeAfterPanelSwitch) {
        this.resumeAfterPanelSwitch = false;
        return;
      }
      this.match.pause();
    } else if (this.panelSwitchDepth > 0) this.resumeAfterPanelSwitch = true;
    else this.match.resume();
  }

  /** Runs a panel swap so the local match stays paused while switching
   * from Controls to Moves or back, and only runs on afterwards if no
   * panel was left open (#477). */
  withPanelSwitch(run: () => void): void {
    this.panelSwitchDepth++;
    try {
      run();
    } finally {
      this.panelSwitchDepth--;
      if (this.panelSwitchDepth === 0 && this.resumeAfterPanelSwitch) {
        this.resumeAfterPanelSwitch = false;
        if (this.openPanels.size === 0 && !this.netMatch && this.match) this.match.resume();
      }
    }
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
