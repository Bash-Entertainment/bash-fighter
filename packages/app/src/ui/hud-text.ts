// Pure survivors-line text logic, split out of hud.ts so it can be unit
// tested without pulling in @bash-fighter/render's barrel export (which
// hud.ts needs for PALETTE, but which also re-exports spectator-camera.ts
// -- a module with TypeScript parameter-property syntax that Node's
// built-in --test type-stripping cannot parse). Keeping this text logic
// import-free means its regression test (packages/app/test/hud-survivors.test.ts)
// doesn't depend on that unrelated module loading cleanly.
export function survivorsLineText(survivors: number, total: number, timedBrawl: boolean): string {
  return !timedBrawl && total > 2 ? `${survivors} / ${total} remaining` : '';
}

/** Human-readable mode name and its win condition, used by the rules line. */
export function modeLabelText(winCondition: 'battleRoyale' | 'timedKO' | 'stocks'): string {
  switch (winCondition) {
    case 'timedKO':
      return 'Timed Brawl';
    case 'stocks':
      return 'Stocks';
    default:
      return 'Battle Royale';
  }
}

export function winConditionText(winCondition: 'battleRoyale' | 'timedKO' | 'stocks'): string {
  switch (winCondition) {
    case 'timedKO':
      return 'most KOs when time expires';
    case 'stocks':
      return 'last stock standing';
    default:
      return 'last fighter standing';
  }
}

/** The persistent one-sentence objective line shown in the in-match HUD
 * for the whole match, in every mode (2026-09-19, added after a real
 * player finished a full Timed Brawl match and wrote "I don't
 * understand how to win or what to do" -- the mode's win condition was
 * never shown anywhere in-match). Deliberately built from
 * modeLabelText/winConditionText -- the same two functions the
 * match-status block already used -- rather than a fresh hardcoded
 * string per mode, so this line can never drift from what the rest of the
 * game says about the mode. */
export function objectiveLineText(
  winCondition: 'battleRoyale' | 'timedKO' | 'stocks',
  /** A spectator (?watch=CODE) holds no seat, so "you respawn" is simply
   *  untrue for them -- 2026-09-22, seen while watching a live match. */
  spectating = false,
): string {
  const mode = modeLabelText(winCondition);
  if (winCondition === 'timedKO') {
    if (spectating) {
      return `${mode}: fighters respawn when knocked out, and most knockouts when the clock runs out wins. Knocking out the crowned leader is worth 2.`;
    }
    // The respawn clause matters more than the win condition for a
    // newcomer: Timed Brawl is now the first match a first-time visitor
    // gets (server/src/mode-rotation.ts) precisely because being knocked
    // out does not end their match, and nothing else on screen says so.
    return `${mode}: you respawn when knocked out, and most knockouts when the clock runs out wins. Knocking out the crowned leader is worth 2.`;
  }
  return `${mode}: the ${winConditionText(winCondition)} wins.`;
}

/** How to win, for the card a newcomer sees at the start of their first
 * match. It says how a knockout happens, which no other text does. */
export function introGoalText(winCondition: 'battleRoyale' | 'timedKO' | 'stocks'): string {
  const how = 'Hit the others until they fly off the stage.';
  return winCondition === 'timedKO' ? `${how} Most knockouts wins.` : `${how} Last one left wins.`;
}

/** One line for the compact elimination feed under the standings. Kept
 * to a single short sentence per fighter -- with 20 fighters dying in
 * about 90 seconds (see wiki "Arena Collapse Cascade") the feed must
 * never become a wall of text, so callers cap how many of these are
 * kept on screen (see hud.ts's ELIMINATION_FEED_LIMIT), not this
 * function. */
export function eliminationFeedLine(name: string, placement: number | null): string {
  const who = name && name.length > 0 ? name : 'Fighter';
  if (placement === 1) return `${who} wins`;
  if (placement && placement > 0) return `${who} eliminated · ${ordinal(placement)}`;
  return `${who} eliminated`;
}

/** Standings display name: drops the redundant "CPU " prefix bots carry
 * (see packages/sim/src/ai/bot.ts's nameFor, which this deliberately does
 * not touch -- world-space labels and the elimination feed keep the full
 * "CPU Name" text; only the narrow standings list shows the
 * bare name). Human names have no prefix and
 * pass through unchanged. */
export function chipDisplayName(name: string): string {
  return name.startsWith('CPU ') ? name.slice(4) : name;
}

/** True elimination order for a feed entry: in every mode with
 * eliminations (battleRoyale, stocks) placements are handed out in
 * strict descending order as the match runs -- the first fighter out
 * gets the worst (highest) placement number and each later elimination
 * gets the next-lower number, down to the winner at 1st. So placement
 * itself *is* a chronological ordering, and sorting by it ascending
 * always puts the most recent elimination first -- regardless of the
 * order the client happened to observe/render them in (a laggy frame
 * that batches two deaths, or a mid-match spectator join that sees a
 * pile of already-eliminated fighters on its very first update(), see
 * hud.ts). We deliberately sort by this instead of by observation
 * order for that reason. */
export interface EliminationFeedEntry {
  name: string;
  placement: number | null;
  /** Tiebreaker only: the order this client first observed the
   * elimination. Used when placement is missing or (should not happen)
   * tied, so behaviour stays deterministic rather than depending on
   * object insertion order. */
  observedOrder: number;
}

export function sortFeedEntriesNewestFirst(entries: readonly EliminationFeedEntry[]): EliminationFeedEntry[] {
  return [...entries].sort((a, b) => {
    const ap = a.placement ?? Number.POSITIVE_INFINITY;
    const bp = b.placement ?? Number.POSITIVE_INFINITY;
    if (ap !== bp) return ap - bp;
    return b.observedOrder - a.observedOrder;
  });
}

/** Shared "1st"/"2nd"/"3rd"/"Nth" formatting, used by both the
 * elimination feed and the Timed Brawl live knockout standing so the
 * two never format placement differently. */
export function ordinal(n: number): string {
  const rem100 = n % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

/** The big line above your own damage: what you are scoring in this mode. */
export function ownScoreText(
  winCondition: 'battleRoyale' | 'timedKO' | 'stocks',
  own: { koCount: number; stocks: number; eliminated: boolean },
): string {
  if (own.eliminated) return 'Out';
  if (winCondition === 'timedKO') return `${own.koCount} KO${own.koCount === 1 ? '' : 's'}`;
  if (winCondition === 'stocks') return `${own.stocks} ${own.stocks === 1 ? 'life' : 'lives'}`;
  return '';
}

/** "3rd of 20", or nothing while the mode has no place to report. Until the
 * first knockout everyone is tied, so "1st" would mean nothing. */
export function ownPlaceText(rank: number | null, total: number, anyKo = true): string {
  return rank === null || !anyKo ? '' : `${ordinal(rank)} of ${total}`;
}

export interface StandingFighter {
  eliminated: boolean;
  placement: number | null;
  stocks: number;
  percent: number;
  koCount: number;
  deathCount: number;
}

/** The one number a standings row shows: the score that decides the mode. */
export function standingValue(
  winCondition: 'battleRoyale' | 'timedKO' | 'stocks',
  f: StandingFighter,
): { text: string; unit: string } {
  if (winCondition === 'timedKO') return { text: String(f.koCount), unit: f.koCount === 1 ? 'KO' : 'KOs' };
  if (f.eliminated) return { text: f.placement ? ordinal(f.placement) : '', unit: 'out' };
  if (winCondition === 'stocks') return { text: String(f.stocks), unit: f.stocks === 1 ? 'life' : 'lives' };
  return { text: `${f.percent}%`, unit: '' };
}

/** The rest of a row for a screen reader; sighted players read damage off
 *  the fighters themselves. */
export function standingDetailText(slot: number, f: StandingFighter, crowned: boolean, timedBrawl: boolean): string {
  const parts = [`fighter ${slot + 1}`, `${f.percent}% damage`];
  if (timedBrawl) parts.push(`knocked out ${f.deathCount} time${f.deathCount === 1 ? '' : 's'}`);
  if (crowned) parts.push('wears the crown');
  return `, ${parts.join(', ')}`;
}

/** How many leaders the standings list before "you", or null to list
 *  everyone. Phones, upright or sideways, get fewer. */
export function hudFocusTop(count: number, viewportShortSide: number): number | null {
  const leaders = viewportShortSide < 600 ? 3 : 5;
  return count > leaders + 1 ? leaders : null;
}

/** Slots the standings show: the first `top` of a best-to-worst order,
 *  plus the local player wherever they rank. */
export function hudFocusSlots(rankedSlots: readonly number[], localIndex: number, top = 5): Set<number> {
  const shown = new Set(rankedSlots.slice(0, top));
  if (localIndex >= 0) shown.add(localIndex);
  return shown;
}

/** Battle Royale has no score mid-match, so "leaders" are the fighters
 *  still standing, most stocks first, least damage next. */
export function battleRoyaleRank(fighters: readonly { eliminated: boolean; stocks: number; percent: number }[]): number[] {
  return fighters
    .map((f, slot) => ({ ...f, slot }))
    .sort((a, b) => Number(a.eliminated) - Number(b.eliminated) || b.stocks - a.stocks || a.percent - b.percent || a.slot - b.slot)
    .map((f) => f.slot);
}

/** The objective paragraph is read once; after this it fades out. */
export const OBJECTIVE_LINE_VISIBLE_MS = 8000;

/** Per-slot tag labels for a local match (`{ 0: 'P1', 1: 'P2' }` when two
 * human players share one keyboard), or `undefined` when there is only one
 * local player (which keeps the single `'YOU'` tag). */
export function localHumanLabels(humanCount: number): Readonly<Record<number, string>> | undefined {
  if (humanCount <= 1) return undefined;
  const labels: Record<number, string> = {};
  for (let i = 0; i < humanCount; i++) {
    labels[i] = `P${i + 1}`;
  }
  return labels;
}

/** Tag text for a HUD card (`'P1'` / `'P2'` in multi-player local, `'YOU'` for
 * the single local player online or 1P, or `''` for other fighters). */
export function hudCardTag(
  slot: number,
  localIndex: number,
  localLabels?: Readonly<Record<number, string>>,
): string {
  const explicit = localLabels?.[slot];
  if (explicit) return explicit;
  return slot === localIndex ? 'YOU' : '';
}
