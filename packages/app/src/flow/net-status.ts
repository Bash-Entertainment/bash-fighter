import type { ConnectionState } from '../net-match.ts';

const STATE_LABEL: Record<ConnectionState, string> = {
  connecting: 'Connecting…',
  waiting: 'Waiting for players…',
  'in-match': 'In match',
  spectating: 'Spectating',
  'match-complete': 'Match complete',
  disconnected: 'Disconnected',
  reconnecting: 'Reconnecting…',
  error: 'Connection error',
  outdated: 'Out of date',
};

/** The detail NetMatch sends when a dropped connection is back. The player
 * waited for it, so it shows briefly even though the match goes on. */
const RECONNECTED = 'reconnected';
const RECONNECTED_VISIBLE_MS = 3000;

/** True while the connection has nothing to tell the player. A spectator who
 * asked for a seat and did not get one still sees why. */
export function isQuietState(state: ConnectionState, hasNotice: boolean): boolean {
  return state === 'in-match' || state === 'match-complete' || (state === 'spectating' && !hasNotice);
}

/** Online mode's status line, shown while connecting and whenever something is
 * wrong, plus the lobby's mode line. */
export class NetStatus {
  private readonly statusLine: HTMLDivElement;
  private readonly netModeLine: HTMLDivElement;
  private confirmTimer: number | undefined;

  constructor(parent: HTMLElement) {
    this.statusLine = document.createElement('div');
    this.statusLine.id = 'net-status';
    this.statusLine.className = 'hidden';
    this.statusLine.setAttribute('role', 'status');
    parent.appendChild(this.statusLine);

    // Mode line (2026-09-11, Timed Brawl mode rotation): shown alongside the
    // waiting-lobby status so a player knows which mode they are about to
    // play before it matters -- see server/src/mode-rotation.ts's
    // modeDisplayName, whose plain-language text (never the internal
    // 'timedKO'/'battleRoyale' identifier) is broadcast in LobbyMessage.modeName
    // and rendered here verbatim.
    this.netModeLine = document.createElement('div');
    this.netModeLine.id = 'net-mode-line';
    this.netModeLine.className = 'hidden';
    parent.appendChild(this.netModeLine);
  }

  /** `detail` extends the state's own label; `notice` is something the player
   * must be told even in a state that is otherwise quiet. */
  set(state: ConnectionState, detail?: string, notice?: string): void {
    const extra = notice ?? detail;
    const quiet = isQuietState(state, Boolean(notice));
    // The match restarts right after a reconnect and reports a plain 'in-match'.
    if (quiet && detail === undefined && this.confirmTimer !== undefined) return;
    window.clearTimeout(this.confirmTimer);
    this.confirmTimer = undefined;
    if (quiet && detail === RECONNECTED) {
      this.confirmTimer = window.setTimeout(() => {
        this.confirmTimer = undefined;
        this.statusLine.classList.add('hidden');
      }, RECONNECTED_VISIBLE_MS);
      this.statusLine.classList.remove('hidden');
      this.statusLine.textContent = 'Reconnected';
      this.statusLine.dataset.state = state;
      return;
    }
    this.statusLine.classList.toggle('hidden', quiet);
    this.statusLine.textContent = extra ? `${STATE_LABEL[state].replace('…', '')}: ${extra}` : STATE_LABEL[state];
    this.statusLine.dataset.state = state;
  }

  showMode(modeName: string | undefined): void {
    if (modeName) {
      this.netModeLine.textContent = modeName;
      this.netModeLine.classList.remove('hidden');
    } else {
      this.netModeLine.classList.add('hidden');
    }
  }

  hideMode(): void {
    this.netModeLine.classList.add('hidden');
  }

  /** The last lobby's mode name ('' before any), for feedback context. */
  get modeName(): string {
    return this.netModeLine.textContent ?? '';
  }
}
