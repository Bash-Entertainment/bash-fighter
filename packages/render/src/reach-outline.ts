// Attack reach outline for the local fighter (experiment: players had no
// way to see how far a swing reaches or whether it landed). While the local fighter's move
// has a live hitbox, its exact collision box is outlined; after the window
// closes the outline fades, and if the swing landed a hit it flashes a
// solid brighter amber instead, so a hit and a whiff never look the same.
//
// Presentation only: reads render-frame fighter state and character data,
// never the sim's internals, and writes nothing back.
import {
  fixed as fx,
  findMove,
  windowAtFrame,
  FighterStateId,
  type CharacterData,
} from '@bash-fighter/sim';
import type { Graphics } from 'pixi.js';
import { worldToScreen, type CameraView } from './camera.ts';
import { PALETTE } from './palette.ts';
import type { RenderFighterState, RenderFrame } from './types.ts';

/** Axis-aligned box in world units (Y-up), same space as fighter x/y. */
export interface WorldRect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** The hitboxes live for this fighter right now, placed exactly as
 * Sim.resolveHitsFor places them: moveFrame has already been advanced for
 * this tick, so the window that resolved hits is at moveFrame - 1; offsetX
 * mirrors with facing; boxes are centred on fighter position + offset. */
export function activeHitboxRects(
  fighter: Pick<RenderFighterState, 'x' | 'y' | 'facing' | 'state' | 'moveId' | 'moveFrame'>,
  character: CharacterData,
): WorldRect[] {
  if (fighter.state !== FighterStateId.ATTACK || fighter.moveId < 0) return [];
  const move = findMove(character, fighter.moveId as never);
  if (!move) return [];
  const located = windowAtFrame(move, fighter.moveFrame - 1);
  if (!located || located.window.kind !== 'active') return [];
  return located.window.hitboxes.map((hb) => {
    const offsetX = fx.toFloat(hb.offsetX);
    const cx = fighter.x + (fighter.facing < 0 ? -offsetX : offsetX);
    const cy = fighter.y + fx.toFloat(hb.offsetY);
    const halfW = fx.toFloat(hb.width) / 2;
    const halfH = fx.toFloat(hb.height) / 2;
    return { minX: cx - halfW, minY: cy - halfH, maxX: cx + halfW, maxY: cy + halfH };
  });
}

/** What the local fighter's current move looks like to the outline, or
 * null when there is no local fighter to outline (spectating, eliminated,
 * or not attacking). Other fighters are never considered: twenty outlines
 * at once would be clutter, and only your own reach is the question. */
export interface LocalSwing {
  moveId: number;
  moveFrame: number;
  rects: WorldRect[];
}

export function localSwing(frame: Pick<RenderFrame, 'fighters' | 'characters' | 'localPlayerIndex'>): LocalSwing | null {
  const slot = frame.localPlayerIndex;
  if (slot === undefined) return null;
  const fighter = frame.fighters[slot];
  const character = frame.characters[slot];
  if (!fighter || !character || fighter.eliminated || fighter.state !== FighterStateId.ATTACK) return null;
  return { moveId: fighter.moveId, moveFrame: fighter.moveFrame, rects: activeHitboxRects(fighter, character) };
}

export interface ReachOutlineDraw {
  rects: readonly WorldRect[];
  /** True for the landed-hit flash (solid fill, brighter amber). */
  hit: boolean;
  /** 0..1 multiplier on the style's alpha. */
  alpha: number;
}

/** Fade after the hitbox window closes on a whiff. */
export const REACH_FADE_MS = 100;
/** How long the landed-hit flash lasts, counted from the first frame it is
 * drawn (the renderer's hit-pause can hold the picture for up to ~100ms
 * first, and the flash should not burn out behind it). */
export const REACH_HIT_FLASH_MS = 180;
/** A landed hit is credited to the last swing if it is reported while the
 * hitbox is live or within this long after. Online, hits come from
 * server-confirmed snapshots and arrive a round trip after the predicted
 * swing drew; locally they arrive the same frame. */
export const REACH_HIT_ATTRIBUTION_MS = 400;

/** Per-renderer state for the local fighter's outline. Wall-clock driven,
 * like the rest of the renderer's effects. */
export class ReachOutline {
  private rects: WorldRect[] = [];
  private moveId = -1;
  private lastMoveFrame = -1;
  private inAttack = false;
  /** Swings started so far, and which one the outline is showing. */
  private swingCount = 0;
  private shownSwing = 0;
  private live = false;
  private windowClosedAtMs: number | null = null;
  private hitPending = false;
  private hitShownAtMs: number | null = null;

  /** Called every render() before any hit-pause early return, so a swing
   * and the hit it landed are seen together. `landedHit` is true when this
   * frame carries a `landed` PendingHitEffect (the local fighter hit
   * someone); it is credited to the shown swing only if that swing was
   * live recently enough to have caused it. */
  observe(nowMs: number, swing: LocalSwing | null, landedHit: boolean): void {
    this.track(nowMs, swing);
    if (!landedHit || this.rects.length === 0 || this.hitShownAtMs !== null) return;
    const recent = this.live || (this.windowClosedAtMs !== null && nowMs - this.windowClosedAtMs <= REACH_HIT_ATTRIBUTION_MS);
    if (recent) this.hitPending = true;
  }

  /** What to draw this frame, or null for nothing. */
  current(nowMs: number): ReachOutlineDraw | null {
    if (this.rects.length === 0) return null;
    if (this.hitPending) {
      this.hitPending = false;
      this.hitShownAtMs = nowMs;
    }
    if (this.hitShownAtMs !== null && nowMs - this.hitShownAtMs < REACH_HIT_FLASH_MS) {
      // Hold full strength for the first half, then fade out.
      const t = (nowMs - this.hitShownAtMs) / REACH_HIT_FLASH_MS;
      return { rects: this.rects, hit: true, alpha: t < 0.5 ? 1 : 2 * (1 - t) };
    }
    if (this.live) return { rects: this.rects, hit: false, alpha: 1 };
    if (this.windowClosedAtMs !== null && nowMs - this.windowClosedAtMs < REACH_FADE_MS) {
      return { rects: this.rects, hit: false, alpha: 1 - (nowMs - this.windowClosedAtMs) / REACH_FADE_MS };
    }
    return null;
  }

  private track(nowMs: number, swing: LocalSwing | null): void {
    if (swing && (!this.inAttack || swing.moveId !== this.moveId || swing.moveFrame < this.lastMoveFrame)) {
      this.swingCount++;
    }
    this.inAttack = swing !== null;
    if (swing) {
      this.moveId = swing.moveId;
      this.lastMoveFrame = swing.moveFrame;
    }
    const rects = swing?.rects ?? [];
    if (rects.length > 0) {
      // A new swing takes over only once its own hitbox goes live, so the
      // previous swing's fade or flash is not cut short by mere startup.
      if (this.shownSwing !== this.swingCount) {
        this.shownSwing = this.swingCount;
        this.hitPending = false;
        this.hitShownAtMs = null;
      }
      this.rects = rects;
      this.live = true;
      this.windowClosedAtMs = null;
    } else if (this.live) {
      this.live = false;
      this.windowClosedAtMs = nowMs;
    }
  }
}

const OUTLINE_WIDTH_PX = 2;
const OUTLINE_ALPHA = 0.6;
const HIT_FILL_ALPHA = 0.55;
const EDGE_WIDTH_PX = 1;
const EDGE_ALPHA = 0.7;

/** Screen-space rectangle (Y-down pixels) for a world rect under `cam`. */
export function rectToScreen(
  r: WorldRect,
  cam: CameraView,
  vw: number,
  vh: number,
): { x: number; y: number; width: number; height: number } {
  const topLeft = worldToScreen(r.minX, r.maxY, cam, vw, vh);
  const bottomRight = worldToScreen(r.maxX, r.minY, cam, vw, vh);
  return { x: topLeft.x, y: topLeft.y, width: bottomRight.x - topLeft.x, height: bottomRight.y - topLeft.y };
}

/** Paints `draw` (or clears, for null) in screen space, so the line stays
 * 2px at every camera zoom while the box itself scales with the world. */
export function drawReachOutline(
  g: Graphics,
  draw: ReachOutlineDraw | null,
  cam: CameraView,
  vw: number,
  vh: number,
): void {
  g.clear();
  if (!draw) return;
  for (const r of draw.rects) {
    const s = rectToScreen(r, cam, vw, vh);
    if (draw.hit) {
      g.rect(s.x, s.y, s.width, s.height).fill({ color: PALETTE.reachHit, alpha: HIT_FILL_ALPHA * draw.alpha });
    }
    // Dark edge under the amber line, so it still reads where it crosses
    // a gold or ochre fighter (slots 0 and 12) -- including your own body.
    g.rect(s.x, s.y, s.width, s.height).stroke({
      color: PALETTE.reachEdge,
      width: OUTLINE_WIDTH_PX + 2 * EDGE_WIDTH_PX,
      alpha: EDGE_ALPHA * draw.alpha,
    });
    g.rect(s.x, s.y, s.width, s.height).stroke(
      draw.hit
        ? { color: PALETTE.reachHit, width: OUTLINE_WIDTH_PX, alpha: draw.alpha }
        : { color: PALETTE.reachOutline, width: OUTLINE_WIDTH_PX, alpha: OUTLINE_ALPHA * draw.alpha },
    );
  }
}
