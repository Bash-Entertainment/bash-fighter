// The local player's cosmetic trail: small fading motes dropped behind their
// fighter while it moves fast. Discrete dots on purpose, so it never reads as
// the continuous launch streak in effects.ts. Presentation only, and pooled:
// nothing is allocated after construction.
import { Container, Graphics } from 'pixi.js';
import { worldToScreen, type CameraView } from './camera.ts';
import { isReducedMotion } from './effects.ts';

const POOL_SIZE = 12;
const LIFE_MS = 330;
const SPACING_MS = 30;
const ALPHA = 0.85;
// World units per ms. Running is 0.27 (MOVE_SPEED), so standing and drifting
// slowly leave nothing.
const MIN_SPEED = 0.2;
// Faster than any movement, or too far for one frame: a respawn or a
// resync, which must not leave motes on both sides of the arena.
const TELEPORT_SPEED = 3;
const TELEPORT_DISTANCE = 150;

interface Mote {
  g: Graphics;
  x: number;
  y: number;
  ageMs: number;
}

export class PlayerTrail {
  readonly root = new Container();
  private readonly motes: Mote[] = [];
  private readonly screen = { x: 0, y: 0 };
  private enabled = false;
  private next = 0;
  private hasLast = false;
  private lastX = 0;
  private lastY = 0;
  private sinceDropMs = 0;

  constructor() {
    for (let i = 0; i < POOL_SIZE; i++) {
      const g = new Graphics().poly([0, -1, 1, 0, 0, 1, -1, 0]).fill(0xffffff);
      g.visible = false;
      this.root.addChild(g);
      this.motes.push({ g, x: 0, y: 0, ageMs: LIFE_MS });
    }
  }

  setColour(colour: number | null): void {
    this.enabled = colour !== null;
    if (colour !== null) for (const m of this.motes) m.g.tint = colour;
    this.clear();
  }

  get liveCount(): number {
    return this.motes.filter((m) => m.g.visible).length;
  }

  clear(): void {
    this.hasLast = false;
    for (const m of this.motes) {
      m.ageMs = LIFE_MS;
      m.g.visible = false;
    }
  }

  /** Call once per drawn frame with the fighter's world position (y up). */
  update(x: number, y: number, dtMs: number, cam: CameraView, viewWidth: number, viewHeight: number): void {
    if (!this.enabled || isReducedMotion()) {
      if (this.hasLast) this.clear();
      return;
    }
    const distance = this.hasLast ? Math.hypot(x - this.lastX, y - this.lastY) : 0;
    if (distance > TELEPORT_DISTANCE || distance > TELEPORT_SPEED * dtMs) this.clear();
    this.sinceDropMs += dtMs;
    if (this.hasLast && distance >= MIN_SPEED * dtMs && this.sinceDropMs >= SPACING_MS) {
      const m = this.motes[this.next] as Mote;
      this.next = (this.next + 1) % POOL_SIZE;
      m.x = this.lastX;
      m.y = this.lastY;
      m.ageMs = 0;
      this.sinceDropMs = 0;
    }
    this.hasLast = true;
    this.lastX = x;
    this.lastY = y;

    const radius = Math.min(9, Math.max(5, cam.scale * 4));
    for (const m of this.motes) {
      m.ageMs += dtMs;
      m.g.visible = m.ageMs < LIFE_MS;
      if (!m.g.visible) continue;
      const left = 1 - m.ageMs / LIFE_MS;
      const at = worldToScreen(m.x, m.y, cam, viewWidth, viewHeight, this.screen);
      m.g.position.set(at.x, at.y);
      m.g.scale.set(radius * (0.4 + 0.6 * left));
      m.g.alpha = ALPHA * left;
    }
  }
}
