// End-screen beacon: one record per online end screen, saying how it
// finished. Session records only show who joined another match, not whether
// the others closed the page at once or stayed on a stopped countdown.
import { apiRequest } from './portal.ts';

export type EndScreenOutcome = 'button' | 'other-fighter' | 'auto' | 'left';

export interface EndScreenBeaconBody {
  outcome: EndScreenOutcome;
  seconds: number;
  countdown: boolean;
  touch: boolean;
  qa: boolean;
}

export class EndScreenVisit {
  private readonly send: (body: EndScreenBeaconBody) => void;
  private readonly now: () => number;
  private open: { atMs: number; countdown: boolean; touch: boolean; qa: boolean } | null = null;

  constructor(send: (body: EndScreenBeaconBody) => void = postEndScreen, now: () => number = () => performance.now()) {
    this.send = send;
    this.now = now;
  }

  shown(countdown: boolean, touch: boolean, qa: boolean): void {
    this.open = { atMs: this.now(), countdown, touch, qa };
  }

  /** Does nothing when no end screen is open, so every way out may call it. */
  finish(outcome: EndScreenOutcome): void {
    if (!this.open) return;
    const { atMs, ...rest } = this.open;
    this.open = null;
    this.send({ outcome, seconds: (this.now() - atMs) / 1000, ...rest });
  }
}

function postEndScreen(body: EndScreenBeaconBody): void {
  const api = apiRequest('/api/end-screen');
  void fetch(api.url, {
    method: 'POST',
    keepalive: true,
    headers: { 'content-type': api.contentType },
    body: JSON.stringify(body),
  }).catch(() => undefined);
}
