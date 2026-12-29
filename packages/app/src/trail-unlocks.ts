// Cosmetic trails earned by finishing online matches. The count lives in
// localStorage (no account), so every promise made here is only made when
// that storage works.
import type { StorageLike } from './personal-best.ts';

export const FINISHED_KEY = 'bash-fighter-finished-matches';

/** In unlock order. */
export const TRAILS = [
  { name: 'Ember', unlockAt: 1, colour: 0xe8703c },
  { name: 'Frost', unlockAt: 3, colour: 0x8fc7e8 },
  { name: 'Gold', unlockAt: 10, colour: 0xe8b23c },
] as const;

export const TRAIL_HINT_TEXT = `Finish this match to unlock the ${TRAILS[0].name} trail`;
const HINT_AT_SEC = 6;
const HINT_FINAL_SEC = 20;
const HINT_DURATION_SEC = 6;

/** Finished matches so far, or null when storage is unavailable. */
export function readFinished(storage: StorageLike | null): number | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(FINISHED_KEY);
    return raw !== null && /^\d+$/.test(raw) ? Number(raw) : 0;
  } catch {
    return null;
  }
}

/** The newest trail earned with this many finished matches. */
export function activeTrail(finished: number | null): (typeof TRAILS)[number] | null {
  return [...TRAILS].reverse().find((t) => (finished ?? 0) >= t.unlockAt) ?? null;
}

/** The end screen's one trail line: what was just unlocked, else how far the next one is. */
function trailLine(before: number, after: number): string {
  const unlocked = TRAILS.find((t) => before < t.unlockAt && after >= t.unlockAt);
  if (unlocked) return `Unlocked: ${unlocked.name} trail. You'll wear it next match.`;
  const next = TRAILS.find((t) => after < t.unlockAt);
  if (!next) return '';
  const left = next.unlockAt - after;
  return `${next.name} trail in ${left} ${left === 1 ? 'match' : 'matches'}`;
}

/** Call once when the server ends a match. Counts it if it really finished
 * and this player took part, and returns the end screen's trail line
 * ('' when there is nothing to say or storage cannot keep the promise). */
export function finishMatch(
  storage: StorageLike | null,
  match: { resolved: boolean; heldSeat: boolean; gaveInput: boolean },
): string {
  const before = readFinished(storage);
  if (!storage || before === null || !match.resolved || !match.heldSeat) return '';
  if (!match.gaveInput) return trailLine(before, before);
  try {
    storage.setItem(FINISHED_KEY, String(before + 1));
  } catch {
    return '';
  }
  return trailLine(before, before + 1);
}

/** When the in-match hint is up: shortly after the start, and once more near
 * the clock's end. remainingSec is null in modes without a time limit. */
export function trailHintDue(sinceStartSec: number, remainingSec: number | null): boolean {
  const early = sinceStartSec >= HINT_AT_SEC && sinceStartSec < HINT_AT_SEC + HINT_DURATION_SEC;
  const late = remainingSec !== null && remainingSec <= HINT_FINAL_SEC && remainingSec > HINT_FINAL_SEC - HINT_DURATION_SEC;
  return early || late;
}
