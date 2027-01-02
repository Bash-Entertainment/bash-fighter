// Presentation-only impact feedback: hit flashes, directional impact
// pops/sparks, and screen shake. Everything here is driven by wall-clock
// render time (performance.now()/rAF delta), never sim ticks -- it reads
// sim state but never influences it, and never touches the fixed 60Hz
// advance() cadence. See EffectsLayer.spawnHit/spawnElimination/shake.
import { Container, Graphics } from 'pixi.js';
import { PALETTE } from './palette.ts';
import { worldToScreen, type CameraView } from './camera.ts';

/** This frame's camera and viewport, used to turn world positions into
 * screen positions for drawing. Never used to decide speed. */
export interface TrailView {
  cam: CameraView;
  viewWidth: number;
  viewHeight: number;
}

export interface HitEffectInput {
  /** Screen-space contact point (already camera-transformed). */
  x: number;
  y: number;
  /** Unit-ish knockback direction in screen space (y flips like screen
   * coords: caller should pass already screen-oriented dir). */
  dirX: number;
  dirY: number;
  /** 0..1 normalized hit strength, used to scale every visual. */
  strength: number;
  /** 0..1 how much screen shake this specific hit should contribute,
   * decided by the caller from world-space distance between the hit and
   * the local player's own fighter (1 = local player is the victim or
   * right next to it, 0 = far side of a big arena). Flashes/sparks/pops
   * are unaffected -- shake is the one effect that moves the camera for
   * every fighter on screen, so it's the one that needs to care whether
   * the local player was actually involved. Omit (or pass 1) when there
   * is no local player to compare against, e.g. while spectating. */
  shakeAttenuation?: number;
  /** The local player landed this hit: bigger punch. */
  landed?: boolean;
}

interface Particle {
  g: Graphics;
  vx: number;
  vy: number;
  ageMs: number;
  lifeMs: number;
  size: number;
}

interface Pop {
  g: Graphics;
  ageMs: number;
  lifeMs: number;
  baseScale: number;
  /** How much the pop grows over its life, as a fraction of baseScale.
   * Hits/eliminations expand; an explosion outline stays at the blast's
   * real size, so it passes 0. */
  grow?: number;
}

interface TrailSegment {
  g: Graphics;
  ageMs: number;
  lifeMs: number;
}

const MIN_SHAKE_STRENGTH = 0.4;
const MAX_SHAKE_PX = 10;
const SHAKE_DECAY_PER_MS = 0.05; // 10 px cap finishes in 200 ms (< 250 ms)
const SHAKE_FREQ_X_RAD_PER_MS = 0.095;
const SHAKE_FREQ_Y_RAD_PER_MS = 0.13;
const SHAKE_EPSILON_PX = 1e-6;
const SPARK_COLOR = PALETTE.danger;
const POP_COLOR = PALETTE.hud;
const TRAIL_COLOR = PALETTE.hud;
const LAUNCH_TRAIL_COLOR = 0xe8b23c;

// A fighter has to be moving at least this fast in world space while in
// hitstun before it earns a launch trail -- normal walking/jumping never
// crosses this, only a real knockback launch does, so the trail reads as
// "that hit was violent" rather than appearing on ordinary movement.
// Measured in world units per ms so neither the frame rate nor camera
// pans/zooms change the decision. Derived from the original screen-space
// tuning: 9px per 16.6667ms frame at the 20-fighter zoom (scale 1.6 px per
// world unit, matchCameraConfig's minScale) = 5.625 world units per frame.
const TUNED_FRAME_MS = 1000 / 60;
const TUNED_SCALE_PX_PER_UNIT = 1.6;
const TRAIL_SPEED_THRESHOLD = 9 / TUNED_SCALE_PX_PER_UNIT / TUNED_FRAME_MS; // 0.3375 units/ms
// Speed above the threshold at which a trail reaches full thickness and
// alpha: the original 40px-per-frame ramp, converted the same way.
const TRAIL_SPEED_RAMP = 40 / TUNED_SCALE_PX_PER_UNIT / TUNED_FRAME_MS; // 1.5 units/ms
// Legibility pass (2026-09-19, impact-feedback task): at 20-fighter zoom
// (minScale 1.6, see cameraConfig in packages/render/src/index.ts) a
// fighter's own sprite is only ~22px wide on screen, so the original
// 2-5px-thick, 90-150ms trail read as barely-there in a busy brawl.
// Bumped thickness/alpha/lifetime without touching MAX_TRAIL_SEGMENTS --
// same node cap, just each one reads more clearly while it's alive.
// Hard cap on live trail segments across all fighters -- twenty
// fighters all being launched into a lethal blast at once must degrade
// gracefully (fewer/shorter segments), never accumulate unbounded
// Graphics nodes.
const MAX_TRAIL_SEGMENTS = 24;
const MAX_SPARK_PARTICLES = 120;
const MAX_POPS = 40;
/** Half-extent of a bomb blast in world units: the blast box is 40x40
 * (packages/content/src/items/data.ts, #314), inside the warning ring's
 * half-extent of 22 (item-sprite.ts BLAST_RING_HALF). The renderer turns
 * this into screen px with the camera scale. */
export const EXPLOSION_HALF_WORLD = 20;
const EXPLOSION_LIFE_MS = 260; // under the ~300 ms the issue asks for
const EXPLOSION_SPARKS = 14;
const ELIMINATION_LIFE_MS = 380;
const ELIMINATION_SPARKS = 12;
export const ELIMINATION_EDGE_MARGIN_PX = 24;

/** Keep a screen-space position inside the visible canvas with a small
 * margin so off-screen blast-zone KOs still show their burst on edge. */
export function clampToViewport(
  x: number,
  y: number,
  viewWidth: number,
  viewHeight: number,
  margin = ELIMINATION_EDGE_MARGIN_PX,
): { x: number; y: number } {
  const mx = Math.min(margin, viewWidth / 2);
  const my = Math.min(margin, viewHeight / 2);
  return {
    x: Math.max(mx, Math.min(viewWidth - mx, x)),
    y: Math.max(my, Math.min(viewHeight - my, y)),
  };
}
// Same reasoning as MAX_TRAIL_SEGMENTS, applied to impact sparks/pops:
// a 20-fighter pile-up can land many simultaneous hits (spawnHit is
// called once per hit, each pushing up to 9 spark particles plus one
// pop), and each live Graphics node has a real per-frame CPU cost
// (transform update, tessellated fill) that a phone's single weak core
// feels far more than this desktop does. Capped so a worst-case brawl
// degrades to fewer/shorter-lived particles instead of accumulating
// Graphics nodes without bound -- normal play (a handful of hits at a
// time) never gets close to these caps, so nothing visible changes there.


// Reduced-motion accessibility switch. Screen shake is the one effect
// here with a real vestibular-discomfort/motion-sickness risk (the
// camera itself moving, not just something on screen), so it's what
// this toggle targets -- hit flashes, sparks and pops are untouched
// since they don't move the camera and carry the actual hit-feedback
// information a player needs. Module-level (not per-EffectsLayer)
// because the app can hold more than one Renderer/EffectsLayer (local
// + online) and a single settings toggle must affect all of them
// without threading the flag through every constructor.
let shakeScale = 1;

/** Scale (or fully silence) screen shake app-wide. Called once from
 * main.ts at startup (from the persisted/OS `prefers-reduced-motion`
 * default) and again whenever the player flips the Settings toggle. */
export function setReducedMotion(reduced: boolean): void {
  shakeScale = reduced ? 0 : 1;
}

export function isReducedMotion(): boolean {
  return shakeScale === 0;
}

/** How long (ms) and how strongly a fighter's body should stay tinted
 * after taking a hit -- read by the app/renderer per fighter index. */
const FLASH_BASE_MS = 90;
const FLASH_STRONG_MS = 170;

export class EffectsLayer {
  readonly root = new Container();
  private readonly particleLayer = new Container();
  private readonly popLayer = new Container();
  private readonly trailLayer = new Container();
  private particles: Particle[] = [];
  private pops: Pop[] = [];
  private trails: TrailSegment[] = [];

  /** Live spark particle + pop + trail-segment count right now
   *  (2026-09-15, see docs/MEASUREMENT.md "Slow-frame attribution") -- a
   *  plain length read on three arrays this class already holds, no
   *  allocation. Only ever called by the app layer's telemetry when it
   *  has already decided a frame is worth attributing (see
   *  SlowFrameTracker in packages/app/src/session-report.ts), never once
   *  per frame unconditionally, so this getter itself cannot be the
   *  thing that makes a frame slow. */
  getLiveEffectsLoad(): number {
    return this.particles.length + this.pops.length + this.trails.length;
  }
  private launchRemainingMs = new Map<number, number>();
  // Last known world position per fighter index, used only to measure
  // world-space speed for the launch trail -- never read from or fed
  // back into sim state.
  private lastTrailPos = new Map<number, { x: number; y: number }>();

  // Per-fighter-index flash timers (index -> remaining ms + total ms for
  // fraction). Cleared automatically as they decay; a fighter that never
  // gets hit again just never appears here.
  private flashRemainingMs = new Map<number, number>();
  private flashTotalMs = new Map<number, number>();

  // Screen shake state: an offset applied by the caller to the world
  // container's position. Multiple hits in the same short window are
  // damped (added in quadrature-ish, capped) rather than summed linearly,
  // so a busy 20-fighter brawl does not vibrate permanently.
  private shakeMagnitude = 0; // current px amplitude
  private shakeTimeMs = 0; // elapsed ms for time-driven wobble

  constructor() {
    this.root.addChild(this.trailLayer);
    this.root.addChild(this.particleLayer);
    this.root.addChild(this.popLayer);
  }

  /** Register (or refresh) a hit flash for a fighter. `strong` picks the
   * longer of the two flash durations -- called with the same boolean the
   * audio layer uses to pick hit_heavy vs hit_light/medium, so visual and
   * audio weight always agree. */
  flashFighter(fighterIndex: number, strong: boolean): void {
    const ms = strong ? FLASH_STRONG_MS : FLASH_BASE_MS;
    this.flashRemainingMs.set(fighterIndex, ms);
    this.flashTotalMs.set(fighterIndex, ms);
  }

  /** 0..1, how "flashed" this fighter currently is (1 = just hit, 0 =
   * normal colour). Renderer multiplies this into the sprite's tint. */
  flashAmount(fighterIndex: number): number {
    const remaining = this.flashRemainingMs.get(fighterIndex);
    const total = this.flashTotalMs.get(fighterIndex);
    if (!remaining || !total) return 0;
    return Math.max(0, remaining / total);
  }

  /** Spawn the contact-point spark + directional pop for a hit. Strength
   * (0..1, already computed by the caller from knockback magnitude)
   * scales particle count, size, and travel distance so a heavy hit is
   * unmistakably bigger than a jab. */
  spawnHit(input: HitEffectInput): void {
    const strength = Math.max(0, Math.min(1, input.strength));
    const sparkCount = 3 + Math.round(strength * 6);
    for (let i = 0; i < sparkCount; i++) {
      if (this.particles.length >= MAX_SPARK_PARTICLES) {
        // Same degrade-gracefully rule as MAX_TRAIL_SEGMENTS: drop the
        // oldest (closest to fading anyway) rather than skip the new
        // hit's spark, so the pile-up that's actually happening right
        // now stays visible instead of the oldest leftover from a
        // moment ago.
        const oldest = this.particles.shift();
        oldest?.g.destroy();
      }
      const g = new Graphics();
      const size = 1.5 + strength * 2.5 + Math.random() * 1.5;
      g.circle(0, 0, size);
      g.fill({ color: SPARK_COLOR });
      g.position.set(input.x, input.y);
      this.particleLayer.addChild(g);
      const spread = (Math.random() - 0.5) * 1.4;
      const speed = (2 + strength * 6) * (0.6 + Math.random() * 0.8);
      const dx = input.dirX + spread;
      const dy = input.dirY + spread;
      const len = Math.hypot(dx, dy) || 1;
      this.particles.push({
        g,
        vx: (dx / len) * speed,
        vy: (dy / len) * speed,
        ageMs: 0,
        lifeMs: 160 + strength * 140,
        size,
      });
    }

    // Directional "smear" pop: a short stretched shape along the
    // knockback direction, bigger/longer for stronger hits.
    const pop = new Graphics();
    const len = 8 + strength * 28;
    const thickness = 3 + strength * 4;
    const angle = Math.atan2(input.dirY, input.dirX);
    pop.roundRect(-len / 2, -thickness / 2, len, thickness, thickness / 2);
    pop.fill({ color: POP_COLOR, alpha: 0.85 });
    pop.position.set(input.x, input.y);
    pop.rotation = angle;
    if (this.pops.length >= MAX_POPS) {
      const oldest = this.pops.shift();
      oldest?.g.destroy();
    }
    this.popLayer.addChild(pop);
    this.pops.push({ g: pop, ageMs: 0, lifeMs: 120 + strength * 80, baseScale: 1 });

    this.addShake(strength, input.landed ? 1.6 : 1, input.shakeAttenuation ?? 1);
  }

  /** Mark a fighter as launched by the local player so trailFighter draws a heavy amber streak. */
  markLaunch(fighterIndex: number, ms: number): void {
    this.launchRemainingMs.set(fighterIndex, ms);
  }

  /** Called once per fighter per render frame with its current world
   * position, the ms since the previous render frame and this frame's
   * camera. Presentation-only: reads positions the renderer already has,
   * never sim velocity/PRNG, and never writes anything back. Speed is
   * world-space displacement over elapsed ms, so frame rate and camera
   * motion do not change whether a trail is drawn. When the fighter is
   * moving fast enough while in hitstun, drops a short fading streak
   * behind it so a big launch reads as violent motion rather than a
   * silent teleport-slide. Capped so 20 simultaneous launches degrade to
   * fewer/shorter segments instead of piling up Graphics nodes. */
  trailFighter(
    fighterIndex: number,
    worldX: number,
    worldY: number,
    inHitstun: boolean,
    dtMs: number,
    view: TrailView,
  ): void {
    const prev = this.lastTrailPos.get(fighterIndex);
    this.lastTrailPos.set(fighterIndex, { x: worldX, y: worldY });
    const launched = (this.launchRemainingMs.get(fighterIndex) ?? 0) > 0;
    if (!prev || !(inHitstun || launched) || dtMs <= 0) return;
    const speed = Math.hypot(worldX - prev.x, worldY - prev.y) / dtMs;
    if (speed < TRAIL_SPEED_THRESHOLD) return;
    if (this.trails.length >= MAX_TRAIL_SEGMENTS) {
      // Drop the oldest segment rather than skip the new one -- under
      // heavy load this keeps the *most recent* hits visible, which is
      // what a player is looking at, instead of starving them in favour
      // of older trails that are about to expire anyway.
      const oldest = this.trails.shift();
      oldest?.g.destroy();
    }
    const speedFrac = Math.min(1, (speed - TRAIL_SPEED_THRESHOLD) / TRAIL_SPEED_RAMP);
    const thickness = launched ? 7 + speedFrac * 8 : 3 + speedFrac * 4;
    // Both ends go through this frame's camera, so the streak shows only
    // the fighter's own motion, not how far the view moved.
    const from = worldToScreen(prev.x, prev.y, view.cam, view.viewWidth, view.viewHeight);
    const to = worldToScreen(worldX, worldY, view.cam, view.viewWidth, view.viewHeight);
    const g = new Graphics();
    g.moveTo(from.x, from.y);
    g.lineTo(to.x, to.y);
    g.stroke({ color: launched ? LAUNCH_TRAIL_COLOR : TRAIL_COLOR, width: thickness, alpha: 0.5 + speedFrac * 0.3 });
    this.trailLayer.addChild(g);
    this.trails.push({ g, ageMs: 0, lifeMs: 110 + speedFrac * 80 });
  }

  /** Record a fighter's current world position without drawing a trail
   * (used during hit-pause freeze frames so the first frame after freeze
   * does not divide the entire freeze displacement by a single dtMs). */
  syncTrailPos(fighterIndex: number, worldX: number, worldY: number): void {
    this.lastTrailPos.set(fighterIndex, { x: worldX, y: worldY });
  }

  /** Drop tracked position state for a fighter that's no longer live
   * (eliminated / respawned) so a stale huge jump doesn't get read as a
   * trail-worthy "speed" on its next appearance. */
  resetTrail(fighterIndex: number): void {
    this.lastTrailPos.delete(fighterIndex);
  }

  /** A bigger, screen-anchored moment for a knockout / elimination: a bright
   * ring pop and outward sparks at the fighter's last arena position (plus a
   * stronger shake). Under reduced motion, keeps a static fading outline with
   * no sparks and no shake, matching spawnExplosion. */
  spawnElimination(x: number, y: number, shakeAttenuation = 1): void {
    const ring = new Graphics();
    ring.circle(0, 0, isReducedMotion() ? 14 : 10);
    ring.stroke({ color: PALETTE.danger, width: 4 });
    ring.position.set(x, y);
    if (this.pops.length >= MAX_POPS) {
      const oldest = this.pops.shift();
      oldest?.g.destroy();
    }
    this.popLayer.addChild(ring);
    if (isReducedMotion()) {
      this.pops.push({ g: ring, ageMs: 0, lifeMs: ELIMINATION_LIFE_MS, baseScale: 1, grow: 0 });
      return;
    }
    this.pops.push({ g: ring, ageMs: 0, lifeMs: ELIMINATION_LIFE_MS, baseScale: 1, grow: 2.0 });

    for (let i = 0; i < ELIMINATION_SPARKS; i++) {
      if (this.particles.length >= MAX_SPARK_PARTICLES) {
        const oldest = this.particles.shift();
        oldest?.g.destroy();
      }
      const g = new Graphics();
      const size = 2.5 + (i % 3);
      g.circle(0, 0, size);
      g.fill({ color: i % 2 === 0 ? PALETTE.danger : PALETTE.accent });
      g.position.set(x, y);
      this.particleLayer.addChild(g);
      const angle = (i / ELIMINATION_SPARKS) * Math.PI * 2;
      const speed = 3 + (i % 3) * 1.2;
      this.particles.push({
        g,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        ageMs: 0,
        lifeMs: ELIMINATION_LIFE_MS,
        size,
      });
    }
    this.addShake(1, /* eliminationBoost */ 1.5, shakeAttenuation);
  }

  /** A bomb going off (#315): a short burst covering the blast's real
   * footprint. `halfSizePx` is the blast half-extent already turned into
   * screen px by the caller (EXPLOSION_HALF_WORLD * camera scale), so it
   * reads at the true 40x40 world size at any zoom. Sparks reuse the
   * hit-particle cap, so a pile-up degrades the same way hits do.
   * Reduced motion: a fading outline at the same size, no sparks and no
   * shake -- the information (where, how big) stays, the motion goes. */
  spawnExplosion(x: number, y: number, halfSizePx: number, shakeAttenuation = 1): void {
    const half = Math.max(4, halfSizePx);
    const corner = half * 0.3;
    const box = new Graphics();
    box.roundRect(-half, -half, half * 2, half * 2, corner);
    if (isReducedMotion()) {
      box.stroke({ color: PALETTE.danger, width: 3 });
    } else {
      box.fill({ color: PALETTE.danger, alpha: 0.55 });
      box.stroke({ color: PALETTE.accent, width: 3 });
      // Bright core, half the blast size, so the centre reads hottest.
      box.roundRect(-half / 2, -half / 2, half, half, corner / 2);
      box.fill({ color: PALETTE.hud, alpha: 0.7 });
    }
    box.position.set(x, y);
    if (this.pops.length >= MAX_POPS) {
      const oldest = this.pops.shift();
      oldest?.g.destroy();
    }
    this.popLayer.addChild(box);
    this.pops.push({ g: box, ageMs: 0, lifeMs: EXPLOSION_LIFE_MS, baseScale: 1, grow: 0 });

    if (isReducedMotion()) return;
    for (let i = 0; i < EXPLOSION_SPARKS; i++) {
      if (this.particles.length >= MAX_SPARK_PARTICLES) {
        const oldest = this.particles.shift();
        oldest?.g.destroy();
      }
      const g = new Graphics();
      const size = 2 + Math.random() * 3;
      g.circle(0, 0, size);
      g.fill({ color: i % 2 === 0 ? PALETTE.accent : PALETTE.danger });
      g.position.set(x, y);
      this.particleLayer.addChild(g);
      const angle = (i / EXPLOSION_SPARKS) * Math.PI * 2 + Math.random() * 0.4;
      // Reach roughly the blast edge over the burst's life.
      const speed = (half / 12) * (0.6 + Math.random() * 0.6);
      this.particles.push({
        g,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        ageMs: 0,
        lifeMs: EXPLOSION_LIFE_MS,
        size,
      });
    }
    this.addShake(0.8, 1, shakeAttenuation);
  }

  /** A falling rock hitting a surface (#370): a small dust/debris ring and
   * pebbles at the impact spot, scaled to the rock's half-width in screen px. */
  spawnHazardImpact(x: number, y: number, halfWidthPx: number): void {
    const half = Math.max(4, halfWidthPx);
    const ring = new Graphics();
    ring.ellipse(0, 0, half, half * 0.35);
    ring.stroke({ color: PALETTE.hazardFill, width: 2 });
    if (!isReducedMotion()) {
      ring.ellipse(0, 0, half * 0.65, half * 0.22);
      ring.fill({ color: PALETTE.hazardOutline, alpha: 0.45 });
    }
    ring.position.set(x, y);
    if (this.pops.length >= MAX_POPS) {
      const oldest = this.pops.shift();
      oldest?.g.destroy();
    }
    this.popLayer.addChild(ring);
    this.pops.push({ g: ring, ageMs: 0, lifeMs: 180, baseScale: 1, grow: isReducedMotion() ? 0 : 0.4 });

    if (isReducedMotion()) return;
    const count = 5;
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= MAX_SPARK_PARTICLES) {
        const oldest = this.particles.shift();
        oldest?.g.destroy();
      }
      const g = new Graphics();
      const size = 1.5 + (i % 2);
      g.circle(0, 0, size);
      g.fill({ color: i % 2 === 0 ? PALETTE.hazardFill : PALETTE.hazardOutline });
      g.position.set(x, y);
      this.particleLayer.addChild(g);
      // Fan upward (-PI .. 0 in screen coords where -y is up).
      const angle = -Math.PI * (0.15 + (i / (count - 1)) * 0.7);
      const speed = Math.max(1.2, half * 0.22);
      this.particles.push({
        g,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        ageMs: 0,
        lifeMs: 180,
        size,
      });
    }
  }

  /** Quadrature-ish combine so simultaneous hits (common with 20
   * fighters) approach a cap instead of summing linearly into nausea.
   * `distanceAttenuation` (0..1) is decided by the caller from how far
   * the hit was from the local player's own fighter -- a hit on the far
   * side of a 20-fighter arena that the local player had nothing to do
   * with should not shake their whole screen, so it scales the
   * contribution down to (and including) zero rather than being an
   * all-or-nothing cutoff, which reads more like natural falloff than a
   * hard pop in/out. */
  private addShake(strength: number, boost = 1, distanceAttenuation = 1): void {
    if (shakeScale === 0 || strength < MIN_SHAKE_STRENGTH) return;
    const atten = Math.max(0, Math.min(1, distanceAttenuation));
    if (atten <= 0) return;
    const add = (1.5 + strength * 5) * boost * shakeScale * atten;
    if (this.shakeMagnitude <= 0) {
      this.shakeTimeMs = 0;
    }
    this.shakeMagnitude = Math.min(MAX_SHAKE_PX, Math.hypot(this.shakeMagnitude, add));
  }

  /** Advance all timers/particles by `dtMs` of wall-clock render time.
   * Returns the current shake offset to apply to the world container.
   *
   * Dev-only capture aid: if `window.__debugEffectTimeScale` is set to a
   * number, dtMs is scaled by it before anything ages (e.g. 0.02 makes a
   * ~200ms burst take ~10s of real time to fade). Screenshot round-trips
   * in browser automation lag the live canvas by 1-2s, longer than any
   * of these effects live, so this is how a weak-hit and a strong-hit
   * frame get captured side by side for review. Defaults to 1 (no
   * change) whenever the flag isn't set, so it costs nothing in
   * production and can't accidentally ship slow. Left behind (not
   * deleted after use) because it is generically useful for reviewing
   * any future impact-effect tuning the same way. */
  update(dtMs: number): { x: number; y: number } {
    for (const [k, v] of this.launchRemainingMs) {
      if (v - dtMs <= 0) this.launchRemainingMs.delete(k);
      else this.launchRemainingMs.set(k, v - dtMs);
    }
    const timeScale =
      typeof window !== 'undefined' && typeof (window as unknown as Record<string, unknown>).__debugEffectTimeScale === 'number'
        ? ((window as unknown as Record<string, unknown>).__debugEffectTimeScale as number)
        : 1;
    dtMs *= timeScale;
    for (const [idx, remaining] of this.flashRemainingMs) {
      const next = remaining - dtMs;
      if (next <= 0) this.flashRemainingMs.delete(idx);
      else this.flashRemainingMs.set(idx, next);
    }

    this.particles = this.particles.filter((p) => {
      p.ageMs += dtMs;
      if (p.ageMs >= p.lifeMs) {
        p.g.destroy();
        return false;
      }
      const t = p.ageMs / p.lifeMs;
      p.g.x += p.vx * (dtMs / 16.6667);
      p.g.y += p.vy * (dtMs / 16.6667);
      p.g.alpha = 1 - t;
      p.g.scale.set(1 - 0.4 * t);
      return true;
    });

    this.pops = this.pops.filter((p) => {
      p.ageMs += dtMs;
      if (p.ageMs >= p.lifeMs) {
        p.g.destroy();
        return false;
      }
      const t = p.ageMs / p.lifeMs;
      p.g.alpha = (1 - t) * 0.9;
      p.g.scale.set(p.baseScale * (1 + t * (p.grow ?? 1.6)));
      return true;
    });

    this.trails = this.trails.filter((seg) => {
      seg.ageMs += dtMs;
      if (seg.ageMs >= seg.lifeMs) {
        seg.g.destroy();
        return false;
      }
      seg.g.alpha = 1 - seg.ageMs / seg.lifeMs;
      return true;
    });

    if (this.shakeMagnitude > 0) {
      this.shakeTimeMs += dtMs;
      this.shakeMagnitude = Math.max(0, this.shakeMagnitude - SHAKE_DECAY_PER_MS * dtMs);
      if (this.shakeMagnitude <= SHAKE_EPSILON_PX) {
        this.shakeMagnitude = 0;
      }
    }

    if (this.shakeMagnitude <= 0) {
      this.shakeTimeMs = 0;
      return { x: 0, y: 0 };
    }
    // Time-driven smooth Lissajous wobble clamped to shakeMagnitude radially so
    // 60 Hz and 120 Hz displays trace the same curve and duration over wall time.
    const dx = Math.cos(this.shakeTimeMs * SHAKE_FREQ_X_RAD_PER_MS);
    const dy = Math.sin(this.shakeTimeMs * SHAKE_FREQ_Y_RAD_PER_MS);
    const norm = Math.max(1, Math.hypot(dx, dy));
    return {
      x: (dx / norm) * this.shakeMagnitude,
      y: (dy / norm) * this.shakeMagnitude,
    };
  }
}
