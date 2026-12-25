// How a fighter's world label looks. Damage reads by size and weight first and
// colour second, so who is ready to be knocked out shows in grayscale too.
import { PALETTE } from './palette.ts';

export interface BadgeTextStyle {
  fontSize: number;
  fontWeight: '600' | '800' | '900';
  fill: number;
}

/** Damage at which a solid hit usually knocks a fighter out. */
export const DANGER_PERCENT = 100;
const HURT_PERCENT = 50;

export const BADGE_NAME_FONT_SIZE = 11;
export const LOCAL_BADGE_STYLE: BadgeTextStyle = { fontSize: 16, fontWeight: '900', fill: PALETTE.accent };

const FRESH: BadgeTextStyle = { fontSize: 13, fontWeight: '600', fill: 0xb4b7bc };
const HURT: BadgeTextStyle = { fontSize: 17, fontWeight: '800', fill: PALETTE.hud };
const DANGER: BadgeTextStyle = { fontSize: 21, fontWeight: '900', fill: PALETTE.danger };

export function percentStyle(percent: number): BadgeTextStyle {
  if (percent >= DANGER_PERCENT) return DANGER;
  return percent >= HURT_PERCENT ? HURT : FRESH;
}
