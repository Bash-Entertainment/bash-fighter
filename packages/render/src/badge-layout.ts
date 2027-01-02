// Pure fighter name/slot badge placement geometry, kept dependency-free
// (no Pixi, no DOM) so it can be unit-tested directly -- see
// test/badge-layout.test.ts (issue #29: badges overlapping in-world).
// index.ts's Renderer.layoutBadges is a thin wrapper around
// computeBadgePlacements() below that hands the result to its pooled
// Pixi Text objects.

import { BADGE_NAME_FONT_SIZE, DANGER_PERCENT, LOCAL_BADGE_STYLE, percentStyle, type BadgeTextStyle } from './badge-style.ts';

export interface BadgeCandidate {
  slot: number;
  isLocalPlayer: boolean;
  /** Optional explicit label for a local fighter (e.g. `'P1'` / `'P2'` in
   * a two-player local match); falls back to `LOCAL_BADGE_LABEL` (`'YOU'`). */
  localLabel?: string;
  headX: number;
  /** Just above the drawn silhouette, so a label never starts on its owner. */
  headY: number;
  percent: number;
}

/** Screen-space box a fighter's own body+head occupies, used so a name
 * badge dropped above one fighter can be checked against every *other*
 * fighter's actual silhouette too, not just against other badges. A
 * bunched-up crowd routinely has fighters standing closer together than
 * a name label is wide, so a label placed with no other badge nearby
 * could still visually sit on top of a neighbour's sprite -- the
 * badge-vs-badge check alone never saw that collision. */
export interface BodyBox {
  slot: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface BadgeBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

interface Nudge {
  aside: number;
  up: number;
}

function moveBox(box: BadgeBox, dx: number, dy: number): BadgeBox {
  return { left: box.left + dx, right: box.right + dx, top: box.top + dy, bottom: box.bottom + dy };
}

/** Whether two boxes overlap by more than `slack` pixels. */
function boxesOverlap(a: BadgeBox, b: BadgeBox, slack = 0): boolean {
  return a.left + slack < b.right && a.right - slack > b.left && a.top + slack < b.bottom && a.bottom - slack > b.top;
}

export interface BadgePlacement {
  candidate: BadgeCandidate;
  /** The percent, or YOU for the local player. */
  label: string;
  style: BadgeTextStyle;
  /** Small second line above the label; null when it did not fit. */
  name: string | null;
  box: BadgeBox;
  /** Draw anchor (bottom centre). Differs from the head when the label was
   * slid back into the view or stacked a row up. */
  x: number;
  y: number;
}

/** Measures a label as it will actually be drawn. Production passes Pixi's
 * own CanvasTextMetrics; guessed character widths kept producing garbled
 * overlapping badges in live play (2026-09-18). */
export type MeasureText = (label: string, fontSize: number) => { width: number; height: number };

/** How many of the fighters closest to you keep their label before the
 * crowned leader gets a turn. */
const NEAREST_PROTECTED = 3;

/** A label already on screen keeps its place until it is clearly in the
 * way. In a moving crowd labels otherwise blink on and off several times a
 * second. */
const SHOWN_BODY_SLACK_PX = 8;
const SHOWN_DISTANCE_BONUS_PX = 80;
const FOLLOW_SLACK_PX = 3;

export interface BadgeContext {
  crownSlot: number | null;
  /** Slots whose label was placed by the previous solve. */
  shown: ReadonlySet<number>;
}

/** Who gets label space first: you, the fighters next to you, the crowned
 * leader, then everyone else by distance. With no local player (a spectator)
 * the leader comes first. */
export function badgePriority(candidates: readonly BadgeCandidate[], { crownSlot, shown }: BadgeContext): BadgeCandidate[] {
  const locals = candidates.filter((c) => c.isLocalPlayer);
  const local = locals[0];
  const others = candidates.filter((c) => !c.isLocalPlayer);
  if (local) {
    const distance = (c: BadgeCandidate): number =>
      Math.hypot(c.headX - local.headX, c.headY - local.headY) - (shown.has(c.slot) ? SHOWN_DISTANCE_BONUS_PX : 0);
    others.sort((a, b) => distance(a) - distance(b));
  }
  const crownIndex = others.findIndex((c) => c.slot === crownSlot);
  const crownTurn = local ? NEAREST_PROTECTED : 0;
  if (crownIndex > crownTurn) others.splice(crownTurn, 0, ...others.splice(crownIndex, 1));
  return [...locals, ...others];
}

/** Decides which fighters get a label this frame and where. A label sits
 * above its own fighter's head and never on any fighter's body or another
 * label; one that cannot do that is left out, because two numbers on top of
 * each other tell the player nothing. Yours is always placed. */
export function computeBadgePlacements(
  candidates: readonly BadgeCandidate[],
  bodyBoxes: readonly BodyBox[],
  names: readonly string[] | undefined,
  view: { width: number; height: number },
  measureText: MeasureText,
  context: BadgeContext = { crownSlot: null, shown: new Set() },
): BadgePlacement[] {
  const { crownSlot, shown } = context;
  const taken: BadgeBox[] = [];
  const placements: BadgePlacement[] = [];
  const localX = candidates.find((c) => c.isLocalPlayer)?.headX ?? 0;
  const place = (c: BadgeCandidate, label: string, style: BadgeTextStyle, name: string | null, nudges: readonly Nudge[]): boolean => {
    const away = c.headX < localX ? -1 : 1;
    const natural = badgeBox(c.headX, c.headY, label, style, name, c.slot === crownSlot, measureText);
    for (const { aside, up } of nudges) {
      const { box, dx, dy } = clampBoxToView(moveBox(natural, away * aside, -up), view);
      if (taken.some((t) => boxesOverlap(t, box))) continue;
      const slack = shown.has(c.slot) ? SHOWN_BODY_SLACK_PX : 0;
      if (!c.isLocalPlayer && bodyBoxes.some((b) => boxesOverlap(b, box, slack))) continue;
      taken.push(box);
      placements.push({ candidate: c, label, style, name, box, x: c.headX + away * aside + dx, y: c.headY - up + dy });
      return true;
    }
    return false;
  };

  badgePriority(candidates, context).forEach((c, rank) => {
    if (c.isLocalPlayer) {
      place(c, c.localLabel ?? LOCAL_BADGE_LABEL, LOCAL_BADGE_STYLE, null, LOCAL_NUDGES);
      const { box } = placements[placements.length - 1] as BadgePlacement;
      taken.push({ ...box, top: box.top - LOCAL_POINTER_CLEARANCE_PX, bottom: box.top });
      return;
    }
    // A fighter whose head is off the view gets no label: clamped to the edge
    // it would float beside nobody.
    if (c.headX < 0 || c.headX > view.width || c.headY < 0 || c.headY > view.height) return;
    const pct = Math.max(0, Math.round(c.percent));
    const style = percentStyle(pct);
    const label = `${pct}%`;
    const name = worldName(names?.[c.slot], candidates.length);
    if (name && place(c, label, style, name, NO_NUDGE)) return;
    // Only the labels that matter most may dodge a neighbour's; for the rest
    // an absent number is quieter than one floating away from its owner.
    const mayDodge = rank <= NEAREST_PROTECTED || c.slot === crownSlot;
    place(c, label, style, null, mayDodge ? NUDGES : NO_NUDGE);
  });
  return placements;
}

/** Up to this many fighters, bots are named in the world too. In a bigger
 * crowd a name marks a human. */
const NAME_BOTS_UP_TO = 10;

function worldName(name: string | undefined, fighterCount: number): string | null {
  if (!name) return null;
  if (!name.startsWith('CPU ')) return shortenBadgeName(name);
  return fighterCount <= NAME_BOTS_UP_TO ? shortenBadgeName(name.slice(4)) : null;
}

/** Where a label that matters may go when its own spot is taken: aside, away
 * from you, then one row up. No further: a percent well away from its own
 * fighter reads as belonging to whoever it hovers over. */
const NUDGES: readonly Nudge[] = [
  { aside: 0, up: 0 },
  { aside: 20, up: 0 },
  { aside: 0, up: 24 },
  { aside: 20, up: 24 },
];
const NO_NUDGE = NUDGES.slice(0, 1);
/** Two players on one screen: P2 steps aside from P1, else above P1's pointer
 * or below P1's label, so both are always drawn. */
const LOCAL_NUDGES: readonly Nudge[] = [
  { aside: 0, up: 0 },
  { aside: 36, up: 0 },
  { aside: 0, up: 72 },
  { aside: 0, up: -28 },
];
/** Height kept free above the local player's YOU, so no other fighter's
 * percent stacks on the pointer and reads as yours. */
const LOCAL_POINTER_CLEARANCE_PX = 48;

/** Slides a box (and the (dx,dy) its anchor moved by) fully inside the
 * visible canvas, the same idea as computeLocalPointer's off-screen
 * clamp. */
function clampBoxToView(box: BadgeBox, view: { width: number; height: number }): { box: BadgeBox; dx: number; dy: number } {
  const dx = shiftIntoViewX(box, view);
  const dy = shiftIntoViewY(box, view);
  return { box: moveBox(box, dx, dy), dx, dy };
}

function shiftIntoViewX(box: BadgeBox, view: { width: number }): number {
  if (box.left < 0) return -box.left;
  if (box.right > view.width) return view.width - box.right;
  return 0;
}

function shiftIntoViewY(box: BadgeBox, view: { height: number }): number {
  if (box.top < 0) return -box.top;
  if (box.bottom > view.height) return view.height - box.bottom;
  return 0;
}

/** A placed badge as drawn on a frame between two placement solves: moved
 * along with its fighter since the solve, so it may have drifted off the
 * view or onto a neighbour's badge. */
export interface FollowedBadge {
  x: number;
  y: number;
  box: BadgeBox;
  visible: boolean;
}

/** Makes a frame's followed badges obey the two rules the solve
 * guaranteed: every badge sits wholly inside the view, and no two badges
 * overlap. Clamps each one back inside the view, then hides any that
 * overlaps a badge earlier in the list; the list is in placement order,
 * so the local player's badge and the nearest fighters' win. Mutates in
 * place and allocates nothing, since it runs every frame. */
export function settleFollowedBadges(badges: FollowedBadge[], view: { width: number; height: number }): void {
  for (let i = 0; i < badges.length; i++) {
    const b = badges[i] as FollowedBadge;
    const box = b.box;
    const dx = shiftIntoViewX(box, view);
    const dy = shiftIntoViewY(box, view);
    b.x += dx;
    b.y += dy;
    box.left += dx;
    box.right += dx;
    box.top += dy;
    box.bottom += dy;
    b.visible = true;
    for (let j = 0; j < i; j++) {
      const other = badges[j] as FollowedBadge;
      if (other.visible && boxesOverlap(other.box, box, FOLLOW_SLACK_PX)) {
        b.visible = false;
        break;
      }
    }
  }
}

/** Fixed screen-space gap, in pixels, between the top of the local
 * player's own badge box and the bottom tip of the local-player pointer
 * (see computeLocalPointer below). Kept
 * so the pointer never visually touches the badge it sits above. */
export const LOCAL_POINTER_GAP_PX = 4;

/** Where to draw the one persistent "this is you" pointer, given this
 * frame's badge placements. Screen-space and constant-size by design
 * (see index.ts's drawLocalPointer): the old approach drew a marker in
 * *world* space on the fighter itself, so it was scaled down by the
 * camera zoom exactly like the fighter's own body -- at true 20-fighter
 * zoom on a wide stage that shrank it to a few pixels, which is the
 * actual defect a real player reported ("which one is me"). Anchoring
 * off the local player's own badge placement (rather than recomputing
 * head position independently) guarantees the pointer only ever appears
 * when the local player has a real, placed badge to sit above -- so it
 * can never appear with no local player (attract mode) and never floats
 * disconnected from the identity cue it's reinforcing. Returns null when
 * there is no local-player placement this frame. */
export type LocalPointerInput = Pick<BadgePlacement, 'candidate' | 'x' | 'y'> & {
  box: Pick<BadgeBox, 'top'>;
};

export function computeLocalPointer(
  placements: readonly LocalPointerInput[],
  view?: { width: number; height: number },
): LocalPointer | null {
  const local = placements.find((p) => p.candidate.isLocalPlayer);
  if (!local) return null;
  const x = local.x ?? local.candidate.headX;
  const y = local.box.top - LOCAL_POINTER_GAP_PX;
  if (!view) return { x, y, offScreen: false, angle: 0 };
  // A fighter can genuinely be outside the frame: launched toward a blast
  // zone, or momentarily beyond the edge while the camera's follow damping
  // catches up. That is exactly the moment a player most needs to know
  // where they are, and until now the pointer simply went with them and
  // vanished. Clamp it to the edge of the view and record the direction it
  // was pushed from, so it can be drawn pointing off-screen at the fighter
  // rather than down at empty air.
  const inset = OFF_SCREEN_POINTER_INSET_PX;
  const cx = Math.min(Math.max(x, inset), Math.max(inset, view.width - inset));
  const cy = Math.min(Math.max(y, inset), Math.max(inset, view.height - inset));
  const offScreen = cx !== x || cy !== y;
  return {
    x: cx,
    y: cy,
    offScreen,
    // Screen space: 0 points down, matching the resting pointer. The
    // pointer's tip is at angle 0 aimed down, so the angle that aims the
    // tip at the fighter from the clamped position is atan2(cx - x, y - cy)
    // -- the reverse of the offset to the fighter.
    angle: offScreen ? Math.atan2(cx - x, y - cy) : 0,
  };
}

export interface LocalPointer {
  x: number;
  y: number;
  /** True when the local fighter is outside the view and this pointer has
   *  been clamped to the edge, pointing at them. */
  offScreen: boolean;
  /** Radians to rotate the pointer by, 0 being its resting downward
   *  orientation. Always 0 when the fighter is on screen. */
  angle: number;
}

/** How far inside the view edge a clamped off-screen pointer sits, in
 *  pixels -- far enough in that the whole triangle is visible. */
export const OFF_SCREEN_POINTER_INSET_PX = 16;


/** Fixed screen-space corner readout for the local player's own damage --
 * decoupled entirely from the in-world badge collision system above.
 * The 20-fighter phone-density case can legitimately force the local
 * player's world badge to drop its damage suffix (see
 * damage-badge-legibility.test.ts, phone viewport): the in-world badge is
 * a bonus when it fits, this corner readout is the guarantee. Always
 * present whenever there is a local player with a known percent, exactly
 * like computeLocalPointer never depends on anything overlapping. Fixed
 * pixel position and size, same reasoning as the local pointer: it must
 * read the same whether the local player is alone on screen or one of
 * twenty, and it must survive a 390px-wide phone viewport where a
 * fighter's own sprite is only ~26px tall. */
export interface LocalDamageReadout {
  x: number;
  y: number;
  text: string;
  /** True at/above kill percent --
   * the one place colour is used here, and only as a second channel: the
   * numeral itself already carries the value under grayscale. */
  danger: boolean;
  fontSize: number;
}

export const LOCAL_DAMAGE_READOUT_MARGIN_PX = 16;
const LOCAL_DAMAGE_READOUT_FONT_SIZE = 60;
/** Phones, where the readout shares the corner with the stick. */
const LOCAL_DAMAGE_READOUT_FONT_SIZE_SMALL = 46;
const SMALL_VIEW_WIDTH_PX = 600;
/** Height in px of anything the page has put over the bottom-left corner of
 * the canvas -- in practice the touch movement stick. The readout is drawn
 * into the canvas and the stick is a DOM element above it, so without this
 * the biggest number on screen sits under the player's left thumb. Set by
 * TouchControls as it shows and hides. */
let bottomLeftInsetPx = 0;

/** Below this view height (landscape phones) there is no room above the
 * stick without landing the readout in the middle of the arena, so it is
 * placed beside the stick instead. Mirrors the CSS `max-height: 500px`. */
const SHORT_VIEW_HEIGHT_PX = 500;

/** Caption beside the local damage readout for a browser's first matches.
 * A paid playtester (12-21) could not tell whether a high % was good or
 * bad; this states the rule in the one place the number is read. */
export const LOCAL_DAMAGE_CAPTION_TEXT = 'higher % = you fly farther';
export const LOCAL_DAMAGE_CAPTION_FONT_SIZE = 12;
/** Lifetime matches (this one included) that still show the caption. */
export const LOCAL_DAMAGE_CAPTION_MATCHES = 2;

export function showLocalDamageCaption(matchesPlayedIncludingThis: number): boolean {
  return matchesPlayedIncludingThis >= 1 && matchesPlayedIncludingThis <= LOCAL_DAMAGE_CAPTION_MATCHES;
}

export function setLocalReadoutBottomInset(px: number): void {
  bottomLeftInsetPx = Number.isFinite(px) && px > 0 ? px : 0;
}

export function computeLocalDamageReadout(
  percent: number | undefined,
  view: { width: number; height: number },
): LocalDamageReadout | null {
  if (percent === undefined) return null;
  const pct = Math.max(0, Math.round(percent));
  const m = LOCAL_DAMAGE_READOUT_MARGIN_PX;
  const besideStick = view.height < SHORT_VIEW_HEIGHT_PX;
  return {
    x: besideStick ? m + bottomLeftInsetPx : m,
    y: view.height - m - (besideStick ? 0 : bottomLeftInsetPx),
    text: `${pct}%`,
    danger: pct >= DANGER_PERCENT,
    fontSize: besideStick || view.width < SMALL_VIEW_WIDTH_PX ? LOCAL_DAMAGE_READOUT_FONT_SIZE_SMALL : LOCAL_DAMAGE_READOUT_FONT_SIZE,
  };
}

export const LOCAL_BADGE_LABEL = 'YOU';
/** Longest name a world badge shows before it is cut with an ellipsis.
 * The full name stays in the standings. */
export const BADGE_NAME_MAX_CHARS = 8;

export function shortenBadgeName(name: string): string {
  const chars = [...name];
  return chars.length <= BADGE_NAME_MAX_CHARS ? name : `${chars.slice(0, BADGE_NAME_MAX_CHARS - 1).join('')}…`;
}
/** Room the crown marker takes on top of its wearer's label. */
export const CROWN_HEIGHT_PX = 14;
// Stroke bleed is exact geometry (half the stroke width extends past
// the glyph outline on every side), not a font-rendering guess, so it
// stays as an explicit constant even though width/height now come from
// real measurement. index.ts's actual Pixi stroke width must match it.
export const BADGE_STROKE_WIDTH_PX = 3;

function badgeBox(
  x: number,
  y: number,
  label: string,
  style: BadgeTextStyle,
  name: string | null,
  crowned: boolean,
  measureText: MeasureText,
): BadgeBox {
  const main = measureText(label, style.fontSize);
  const nameSize = name ? measureText(name, BADGE_NAME_FONT_SIZE) : { width: 0, height: 0 };
  const halfWidth = Math.max(main.width, nameSize.width) / 2 + BADGE_STROKE_WIDTH_PX;
  const height = main.height + nameSize.height + (crowned ? CROWN_HEIGHT_PX : 0);
  return { left: x - halfWidth, right: x + halfWidth, top: y - height - BADGE_STROKE_WIDTH_PX, bottom: y + 1 };
}
