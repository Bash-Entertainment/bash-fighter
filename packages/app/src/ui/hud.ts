// In-match HUD: clock, standings, rules line, elimination feed and your own
// score, all drawn straight over the arena with no panel behind them. Your
// own damage percent is drawn by the renderer (computeLocalDamageReadout);
// the own-score block here sits directly above it.
import type { FighterSnapshot } from '@bash-fighter/sim';
import { survivorsLineText, objectiveLineText, ownScoreText, ownPlaceText, eliminationFeedLine, sortFeedEntriesNewestFirst, OBJECTIVE_LINE_VISIBLE_MS, type EliminationFeedEntry } from './hud-text.ts';
import { HudStandings, setText, type WinCondition } from './hud-standings.ts';
import type { MatchStanding } from '../exit-intent.ts';
import { TRAIL_HINT_TEXT } from '../trail-unlocks.ts';
import { koStandingInfo } from '../timed-brawl.ts';

export interface HudFighterExtra {
  eliminated: boolean;
  placement: number | null;
}

/** Timed Brawl's countdown, omitted for every other mode. */
export interface HudTimedBrawlInfo {
  clockText: string;
}

export interface HudMatchInfo {
  winCondition: WinCondition;
  /** "0:42" elapsed since match start, or remaining for Timed Brawl --
   * callers pass whichever is more useful for the mode. */
  clockText: string;
}

/** Caps the elimination feed so 20 fighters dying in ~90 seconds never
 * becomes a wall of text (see eliminationFeedLine in hud-text.ts). */
const ELIMINATION_FEED_LIMIT = 4;

/** Roughly half a fighter, so the HUD clears before they are behind it. */
const FIGHTER_COVER_MARGIN_PX = 24;

function div(className: string, parent: HTMLElement): HTMLDivElement {
  const el = document.createElement('div');
  el.className = className;
  parent.append(el);
  return el;
}

export class Hud {
  readonly root: HTMLDivElement;
  private readonly clockLine: HTMLDivElement;
  private readonly survivorsLine: HTMLDivElement;
  private readonly objectiveLine: HTMLDivElement;
  private readonly trailHintLine: HTMLDivElement;
  private readonly standings = new HudStandings();
  private readonly eliminationFeed: HTMLDivElement;
  private readonly ownBlock: HTMLDivElement;
  private readonly ownScore: HTMLDivElement;
  private readonly ownPlace: HTMLDivElement;
  private objectiveShownAt: number | null = null;
  /** Latest Timed Brawl clock and own rank, for the first-match leave prompt. */
  standing: MatchStanding | null = null;
  /** Tracks which slots we have already emitted a feed line for, reset
   * whenever a new match starts (see show()) so a rematch doesn't carry
   * over the previous match's eliminations. */
  private seenEliminated: boolean[] = [];
  /** Every elimination observed this match, kept ordered by true game
   * time (see sortFeedEntriesNewestFirst in hud-text.ts) rather than by
   * the order this client happened to render them in -- fixes a real
   * production bug where a laggy frame batching two deaths, or a
   * mid-match spectator join seeing several already-eliminated
   * fighters at once, rendered the feed in slot order instead of
   * elimination order. Not capped here; capped only at render time so
   * a late-observed-but-actually-older elimination can never displace
   * a genuinely more recent one. */
  private feedEntries: EliminationFeedEntry[] = [];
  private feedObservedCounter = 0;

  constructor(parent: HTMLElement) {
    this.root = div('hidden', parent);
    this.root.id = 'hud';
    const centre = div('hud-centre', this.root);
    this.clockLine = div('hud-clock-line', centre);
    this.survivorsLine = div('survivors-line', centre);
    this.objectiveLine = div('hud-objective', centre);
    this.trailHintLine = div('hud-trail-hint', centre);
    this.trailHintLine.textContent = TRAIL_HINT_TEXT;
    this.trailHintLine.style.display = 'none';
    const side = div('hud-side', this.root);
    side.append(this.standings.root);
    this.eliminationFeed = div('elimination-feed', side);
    this.ownBlock = div('hud-own', this.root);
    this.ownScore = div('hud-own-score', this.ownBlock);
    this.ownPlace = div('hud-own-place', this.ownBlock);
  }

  show(): void {
    // main.ts calls show() every frame, so only a hidden-to-shown change
    // restarts the objective line's timer.
    if (this.root.classList.contains('hidden')) this.objectiveShownAt = null;
    this.root.classList.remove('hidden');
    // New match: forget the previous match's elimination feed so a
    // rematch starts clean instead of showing stale "X eliminated"
    // lines from the last game.
    this.seenEliminated = [];
    this.feedEntries = [];
    this.feedObservedCounter = 0;
    this.eliminationFeed.replaceChildren();
  }

  hide(): void {
    this.root.classList.add('hidden');
    this.setTrailHint(false);
  }

  /** Turns whatever covers the local fighter see-through. */
  revealFighter(at: { x: number; y: number } | null): void {
    for (const block of [this.standings.root, this.eliminationFeed, this.clockLine, this.survivorsLine, this.objectiveLine, this.trailHintLine, this.ownBlock]) {
      const r = at && block.getBoundingClientRect();
      const m = FIGHTER_COVER_MARGIN_PX;
      const covers = Boolean(at && r && at.x > r.left - m && at.x < r.right + m && at.y > r.top - m && at.y < r.bottom + m);
      block.classList.toggle('see-through', covers);
    }
  }

  setTrailHint(visible: boolean): void {
    this.trailHintLine.style.display = visible ? '' : 'none';
  }

  update(
    snapshots: readonly FighterSnapshot[],
    extras?: readonly HudFighterExtra[],
    localIndex = -1,
    names?: readonly string[],
    timedBrawl?: HudTimedBrawlInfo,
    matchInfo?: HudMatchInfo,
    // Optional per-slot tag labels for local multi-player matches (e.g.
    // `{ 0: 'P1', 1: 'P2' }`). Omitted online so the local player keeps 'YOU'.
    localLabels?: Readonly<Record<number, string>>,
  ): void {
    const winCondition = matchInfo?.winCondition ?? (timedBrawl ? 'timedKO' : 'battleRoyale');
    setText(this.clockLine, timedBrawl?.clockText ?? matchInfo?.clockText ?? '');
    // Elsewhere the clock only counts up, and how many are left matters more.
    this.clockLine.classList.toggle('elapsed', !timedBrawl);
    const survivors = snapshots.filter((s, i) => !(extras?.[i]?.eliminated ?? s.eliminated)).length;
    setText(this.survivorsLine, survivorsLineText(survivors, snapshots.length, Boolean(timedBrawl)));
    this.standings.update(snapshots, extras, localIndex, names, winCondition, localLabels);
    this.updateObjective(winCondition, localIndex < 0);
    this.updateOwnBlock(snapshots, extras, localIndex, winCondition, matchInfo?.clockText ?? '');
    this.updateFeed(snapshots, extras, names);
  }

  private updateObjective(winCondition: WinCondition, spectating: boolean): void {
    setText(this.objectiveLine, objectiveLineText(winCondition, spectating));
    this.objectiveShownAt ??= performance.now();
    this.objectiveLine.classList.toggle('faded', performance.now() - this.objectiveShownAt > OBJECTIVE_LINE_VISIBLE_MS);
  }

  private updateOwnBlock(
    snapshots: readonly FighterSnapshot[],
    extras: readonly HudFighterExtra[] | undefined,
    localIndex: number,
    winCondition: WinCondition,
    clockText: string,
  ): void {
    this.standing = null;
    const own = snapshots[localIndex];
    // Without a living fighter there is no damage number to leave room for.
    this.ownBlock.classList.toggle('alone', !own || (extras?.[localIndex]?.eliminated ?? own.eliminated));
    if (!own) {
      setText(this.ownScore, 'Spectating');
      setText(this.ownPlace, '');
      return;
    }
    const eliminated = extras?.[localIndex]?.eliminated ?? own.eliminated;
    const placement = extras?.[localIndex]?.placement ?? (own.placement > 0 ? own.placement : null);
    if (winCondition === 'timedKO') {
      const info = koStandingInfo(snapshots.map((s, slot) => ({ slot, koCount: s.koCount, deathCount: s.deathCount })), localIndex);
      if (info) this.standing = { clockText, rank: info.ownRank, total: info.totalFighters };
    }
    setText(this.ownScore, ownScoreText(winCondition, { koCount: own.koCount, stocks: own.stocks, eliminated }));
    setText(this.ownPlace, ownPlaceText(
      this.standing?.rank ?? (eliminated ? placement : null),
      snapshots.length,
      winCondition !== 'timedKO' || snapshots.some((s) => s.koCount > 0),
    ));
  }

  /** Detects newly-eliminated fighters and keeps a short feed of them. */
  private updateFeed(
    snapshots: readonly FighterSnapshot[],
    extras: readonly HudFighterExtra[] | undefined,
    names: readonly string[] | undefined,
  ): void {
    for (let i = 0; i < snapshots.length; i++) {
      const s = snapshots[i] as FighterSnapshot;
      const extra = extras?.[i];
      const eliminated = extra?.eliminated ?? s.eliminated;
      if (!eliminated) continue;
      if (this.seenEliminated[i]) continue;
      this.seenEliminated[i] = true;
      const placement = extra?.placement ?? (s.placement > 0 ? s.placement : null);
      const name = names?.[i] && (names[i] as string).length > 0 ? (names[i] as string) : `#${i + 1}`;
      this.feedEntries.push({ name, placement, observedOrder: this.feedObservedCounter++ });
    }
    // Sort by true elimination order (placement, ascending -- see
    // sortFeedEntriesNewestFirst), not by when we happened to observe
    // it, then keep only the N most recent for both display and
    // storage so the array can't grow unbounded over a long match.
    const ordered = sortFeedEntriesNewestFirst(this.feedEntries).slice(0, ELIMINATION_FEED_LIMIT);
    this.feedEntries = ordered;
    this.eliminationFeed.replaceChildren(
      ...ordered.map((entry) => {
        const row = document.createElement('div');
        row.className = 'elimination-feed-line';
        row.textContent = eliminationFeedLine(entry.name, entry.placement);
        return row;
      }),
    );
  }
}
