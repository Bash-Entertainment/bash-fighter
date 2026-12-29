import type { CharacterData, FighterStateValue } from '@bash-fighter/sim';
import type { ArenaBounds, CameraView } from './camera.ts';

/** One fighter's render-ready state: world-space floats, already
 * interpolated between the two most recent sim ticks by the app layer. */
export interface RenderFighterState {
  x: number;
  y: number;
  facing: 1 | -1;
  state: FighterStateValue;
  moveId: number;
  moveFrame: number;
  percent: number; // Fixed
  stocks: number;
  shieldHealth: number; // Fixed
  hitstun: number;
  /** Match-level elimination (battle-royale "out"), distinct from the
   * sim's per-life DEAD state. An eliminated fighter is never drawn. */
  eliminated?: boolean;
  /** Taking ring (out-of-bounds) damage this tick; used by the app layer
   *  (`match.ts`, `net-match.ts`, and `effects-events.ts`) for ring-damage
   *  sound and hit effects rather than rendering. */
  inRingDanger?: boolean;
}

/** One item's render-ready state: world-space floats, already read from
 * sim.getItem(slot) by the app layer. `active: false` slots are skipped
 * by the renderer (pool entry hidden), same convention as fighters. */
export interface RenderItemState {
  active: boolean;
  typeId: number;
  x: number;
  y: number;
  held: boolean;
  holderFacing: 1 | -1;
  armed: boolean;
  fuseTicks: number;
}

/** One hazard's render-ready state, from sim.getHazard(slot). halfWidth
 * is a stylized world-unit marker size chosen by the app layer for
 * legibility, same convention as FighterSprite's BODY_WIDTH (not a
 * pixel-exact readout of the sim's hazard hitbox). */
export interface RenderHazardState {
  active: boolean;
  x: number;
  y: number;
  halfWidth: number;
}

/** The contact itself (spark, flash, shake, hit-pause), or the victim flying off (launch trail). */
export type HitFeedbackPart = 'impact' | 'launch';

/** A hit/elimination the app layer observed this tick, queued for the
 * renderer to translate from world to screen space using this frame's own
 * camera (the app layer does not know the camera, on purpose -- the
 * renderer stays the only thing that computes it). Presentation-only:
 * consumed once per render() call and never fed back into the sim. */
export interface PendingHitEffect {
  fighterIndex: number;
  worldX: number;
  worldY: number;
  dirX: number; // world-space direction (Y-up), need not be normalized
  dirY: number;
  strength: number; // 0..1
  strong: boolean; // true = heavy hit, drives longer flash + optional freeze
  /** True when the local player landed this hit: adds hit-pause, a stronger punch and a launch trail. */
  landed?: boolean;
  /** Draw only this half of the feedback. Omit for both. */
  part?: HitFeedbackPart;
}

export interface PendingEliminationEffect {
  worldX: number;
  worldY: number;
}

/** A bomb that just went off, queued like PendingEliminationEffect. The
 * renderer sizes the burst from the camera scale so it covers the real
 * 40x40 world-unit blast (#314/#315). */
export interface PendingExplosionEffect {
  worldX: number;
  worldY: number;
}

/** A falling rock that just stopped on a platform or ground surface (#370). */
export interface PendingHazardImpactEffect {
  worldX: number;
  worldY: number;
  halfWidth: number;
}

export interface RenderFrame {
  fighters: readonly RenderFighterState[];
  characters: readonly CharacterData[];
  items?: readonly RenderItemState[];
  hazards?: readonly RenderHazardState[];
  tick: number;
  hash: string;
  /** Slot wearing the Timed Brawl crown, if any. Drawn as an amber marker above its badge. */
  crownSlot?: number | null;
  /** Live arena bounds (e.g. a shrinking battle-royale blast zone) to
   * draw and frame instead of the static stage bounds. Falls back to the
   * Renderer's static StageBounds-derived arena when omitted. */
  liveArenaBounds?: ArenaBounds;
  /** Where the blast-zone boundary will be at a fixed lookahead (app
   * layer decides how far ahead -- see PREVIEW_LOOKAHEAD_TICKS in
   * packages/app). Drawn as a fainter amber preview line/band so a
   * player can see the boundary they need to react to, not just the one
   * they're already at. Omit or null when the mode has no shrink, or
   * once the shrink has already fully closed. */
  previewArenaBounds?: ArenaBounds | null;
  /** When set, the renderer paints with this exact camera instead of
   * computing its own fit-everyone camera. This is how the app layer's
   * spectator camera (follow / overview / smoothed) takes over — the
   * renderer stays a dumb painter and never decides spectate policy. */
  cameraOverride?: CameraView;
  /** Hit/block/elimination effects observed since the last render() call. */
  hitEffects?: readonly PendingHitEffect[];
  eliminationEffects?: readonly PendingEliminationEffect[];
  explosionEffects?: readonly PendingExplosionEffect[];
  hazardImpactEffects?: readonly PendingHazardImpactEffect[];
  /** Index into `fighters` of this client's own fighter, if any (absent
   * while spectating). Draws a persistent above-head marker so the local
   * player stays findable in a 20-fighter crowd. Presentation-only. */
  localPlayerIndex?: number;
  /** Per-slot labels for local human-controlled fighters (e.g. `{ 0: 'P1',
   * 1: 'P2' }` in a 2-player local match). When omitted, `localPlayerIndex`
   * falls back to `'YOU'`. Presentation-only. */
  localPlayerLabels?: Readonly<Record<number, string>>;
  /** Per-slot display names, index-aligned with `fighters`, for the
   * above-head badge. Presentation-only, sourced from the server's
   * per-connection metadata -- never simulation state, never hashed.
   * Empty string (or a missing/absent array) means "no chosen name for
   * this slot"; layoutBadges falls back to the slot number, and the
   * slot number remains available as a second fallback if the name
   * itself doesn't fit -- see layoutBadges for exactly how. */
  names?: readonly string[];
  /** Wall-clock ms to hold the previous frame's drawing before applying
   * new positions this call -- a presentation-only "freeze frame" on a
   * strong hit. Renderer decides internally how long based on strength;
   * the app layer only tells it a strong hit happened via hitEffects. */
}

