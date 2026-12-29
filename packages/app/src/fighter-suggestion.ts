// Which other fighter an end screen offers, and the list of fighters this
// browser has already played that the choice is based on.
import { DEFAULT_CHARACTER_ID } from '@bash-fighter/content';
import type { StorageLike } from './personal-best.ts';

export const PLAYED_FIGHTERS_KEY = 'bash-fighter-played-fighters';

/** Fighters that feel most unlike the default and are easy to enjoy come first. */
const SUGGESTION_ORDER = ['zephyr', 'scrapper', 'ballast', 'reed', 'wisp', 'voltling', 'anchor', DEFAULT_CHARACTER_ID];

/** The first fighter not yet played, never `current`; once all have been
 *  played, the one after `current`. */
export function suggestFighter(current: string, played: readonly string[]): string {
  const unplayed = SUGGESTION_ORDER.find((id) => id !== current && !played.includes(id));
  return unplayed ?? (SUGGESTION_ORDER[(SUGGESTION_ORDER.indexOf(current) + 1) % SUGGESTION_ORDER.length] as string);
}

export function readPlayedFighters(storage: StorageLike | null): string[] {
  try {
    const list: unknown = JSON.parse(storage?.getItem(PLAYED_FIGHTERS_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function recordPlayedFighter(storage: StorageLike | null, id: string): void {
  const played = readPlayedFighters(storage);
  if (played.includes(id)) return;
  try {
    storage?.setItem(PLAYED_FIGHTERS_KEY, JSON.stringify([...played, id]));
  } catch {
    // Storage blocked or full: the offer just repeats sooner.
  }
}
