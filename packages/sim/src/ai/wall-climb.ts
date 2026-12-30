// How a bot gets over a wall that stands between it and its target. Walls can
// be taller than one jump, and a slow bot decides too rarely to press the
// second jump at the top of the first, so this runs on every tick.
import * as fx from '../math/fixed.ts';
import type { Fixed } from '../math/fixed.ts';
import type { Wall } from '../arena/types.ts';
import type { FighterSnapshot } from '../sim.ts';
import { GRAVITY, MAX_JUMPS } from '../sim.ts';
import { BUTTON_JUMP, type InputFrame } from '../types.ts';

/** How close to a wall a bot starts its jump over it. */
const CLIMB_RANGE: Fixed = fx.fromInt(30);
/** Hits pass through walls, so a target this near is fought, not chased. */
const FIGHTING_RANGE: Fixed = fx.fromInt(20);

/** Side (-1/1) of the wall that blocks the way to the target, or 0. */
function blockedSide(self: FighterSnapshot, target: FighterSnapshot, walls: readonly Wall[]): number {
  if (fx.abs(fx.sub(target.posX, self.posX)) <= FIGHTING_RANGE) return 0;
  for (const w of walls) {
    if (self.posY < w.minY || self.posY > w.maxY || fx.abs(fx.sub(w.x, self.posX)) > CLIMB_RANGE) continue;
    if (self.posX < w.x && target.posX > w.x) return 1;
    if (self.posX > w.x && target.posX < w.x) return -1;
  }
  return 0;
}

/** One bot's sense for walls, applied to every frame it is about to send. */
export class WallClimb {
  /** Side the bot is climbing toward (-1/1), 0 when not climbing. */
  private climbing = 0;
  private jumpHeld = false;

  /** @param target the fighter the bot is after, or null. */
  apply(self: FighterSnapshot, chosen: InputFrame, target: FighterSnapshot | null, walls: readonly Wall[]): InputFrame {
    const frame = this.adjust(self, chosen, target, walls);
    this.jumpHeld = (frame.buttons & BUTTON_JUMP) !== 0;
    return frame;
  }

  private adjust(self: FighterSnapshot, frame: InputFrame, target: FighterSnapshot | null, walls: readonly Wall[]): InputFrame {
    const side = target === null || target.eliminated || self.hitstun > 0 ? 0 : blockedSide(self, target, walls);
    // Only a bot already walking at the wall starts a climb, so a passive one stays put.
    const starts = self.grounded && frame.stickX * side > 0;
    if (side === 0 || (this.climbing !== side && !starts)) {
      this.climbing = 0;
      return frame;
    }
    this.climbing = side;
    return { buttons: this.jumpButton(self), stickX: fx.ONE * side, stickY: 0 };
  }

  /** Holds each jump for its full height, letting go just before the top so
   * the next press counts as a new one. */
  private jumpButton(self: FighterSnapshot): number {
    if (!self.grounded && self.velY > 0) return this.jumpHeld && self.velY > -GRAVITY ? BUTTON_JUMP : 0;
    return !this.jumpHeld && (self.grounded || self.jumpsUsed < MAX_JUMPS) ? BUTTON_JUMP : 0;
  }
}
