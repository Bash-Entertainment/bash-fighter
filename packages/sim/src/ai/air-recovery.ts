// How a bot deals with pits. In the air it gets back to ground with sideways
// drift and its remaining jumps, the only recovery tools the sim gives a
// fighter. On a ledge it leaps gaps it can clear and turns back from the rest.
// It adjusts the frame the bot already chose only when that would not land.
// Hitstun is left alone and a deep fall is not reachable, so hits still kill.
import * as fx from '../math/fixed.ts';
import type { Fixed } from '../math/fixed.ts';
import type { Platform } from '../arena/types.ts';
import type { FighterSnapshot } from '../sim.ts';
import { DOUBLE_JUMP_VELOCITY, FAST_FALL_VELOCITY, GRAVITY, JUMP_VELOCITY, MAX_JUMPS, MOVE_SPEED, TERMINAL_VELOCITY } from '../sim.ts';
import { BUTTON_ATTACK, BUTTON_JUMP, BUTTON_SPECIAL, makeInputFrame, type InputFrame } from '../types.ts';

/** How far inside a platform's edge a recovering bot aims. */
const LANDING_INSET: Fixed = fx.fromInt(10);
/** Distance from a platform's edge at which walking outward is checked. */
const LEDGE_LOOKAHEAD: Fixed = fx.fromInt(18);

interface Fall {
  x: Fixed;
  y: Fixed;
  velY: Fixed;
  /** Ticks of sideways drift already available when this fall starts. */
  ticks: number;
}

function nextFallVelocity(velY: Fixed): Fixed {
  return velY === FAST_FALL_VELOCITY ? velY : fx.max(fx.add(velY, GRAVITY), TERMINAL_VELOCITY);
}

/** Height and duration of the rise of one aerial jump. */
function measureJumpRise(): { height: Fixed; ticks: number } {
  let height = 0;
  let ticks = 0;
  for (let v = nextFallVelocity(DOUBLE_JUMP_VELOCITY); v > 0; v = nextFallVelocity(v)) {
    height = fx.add(height, v);
    ticks++;
  }
  return { height, ticks };
}
const JUMP_RISE = measureJumpRise();

/** Walks a fall tick by tick, calling `visit` for each platform whose height
 * it drops through, until `visit` returns true or no platform is left below. */
function walkFall(fall: Fall, platforms: readonly Platform[], visit: (p: Platform, ticks: number) => boolean): boolean {
  let lowest = platforms[0]!.y;
  for (const p of platforms) lowest = fx.min(lowest, p.y);
  let { y, velY, ticks } = fall;
  while (y >= lowest || velY > 0) {
    const prevY = y;
    velY = nextFallVelocity(velY);
    y = fx.add(y, velY);
    ticks++;
    if (velY > 0) continue;
    for (const p of platforms) {
      if (prevY >= p.y && y <= p.y && visit(p, ticks)) return true;
    }
  }
  return false;
}

/** Whether keeping this sideways speed without jumping ends on a platform. */
function landsHolding(fall: Fall, velX: Fixed, stickY: Fixed, platforms: readonly Platform[]): boolean {
  let minX = platforms[0]!.minX;
  let maxX = platforms[0]!.maxX;
  for (const p of platforms) {
    minX = fx.min(minX, p.minX);
    maxX = fx.max(maxX, p.maxX);
  }
  const start = stickY < 0 && fall.velY <= 0 ? { ...fall, velY: FAST_FALL_VELOCITY } : fall;
  return walkFall(start, platforms, (p, ticks) => {
    // The sim stops drift at the stage's outer extent, or where the fall
    // started if that is already beyond it.
    const x = fx.clamp(fx.add(fall.x, velX * ticks), fx.min(minX, fall.x), fx.max(maxX, fall.x));
    return x >= p.minX && x <= p.maxX;
  });
}

/** Signed sideways distance from x to safely inside the platform. */
function offsetTo(p: Platform, x: Fixed): Fixed {
  if (x < fx.add(p.minX, LANDING_INSET)) return fx.sub(fx.add(p.minX, LANDING_INSET), x);
  if (x > fx.sub(p.maxX, LANDING_INSET)) return fx.sub(fx.sub(p.maxX, LANDING_INSET), x);
  return 0;
}

/** Offset to the nearest platform this fall can drift onto, or null. */
function nearestReachable(fall: Fall, platforms: readonly Platform[]): Fixed | null {
  let best: Fixed | null = null;
  walkFall(fall, platforms, (p, ticks) => {
    const offset = offsetTo(p, fall.x);
    if (fx.abs(offset) <= MOVE_SPEED * ticks && (best === null || fx.abs(offset) < fx.abs(best))) best = offset;
    return best === 0;
  });
  return best;
}

/** Offset to the platform this fall reaches with the most drift to spare,
 * which prefers low ground beside the bot over a roof it can barely top.
 * Null when none is in reach. */
function safestReachable(fall: Fall, platforms: readonly Platform[]): Fixed | null {
  let best: Fixed | null = null;
  let bestSpare = -1;
  walkFall(fall, platforms, (p, ticks) => {
    const offset = offsetTo(p, fall.x);
    const spare = MOVE_SPEED * ticks - fx.abs(offset);
    if (spare > bestSpare) {
      best = offset;
      bestSpare = spare;
    }
    return false;
  });
  return best;
}

/** Offset to the nearest of the lowest platforms: where a bot out of reach of
 * everything still tries to go. */
function nearestLowGround(x: Fixed, platforms: readonly Platform[]): Fixed {
  let ground = platforms[0]!;
  for (const p of platforms) {
    if (p.y < ground.y || (p.y === ground.y && fx.abs(offsetTo(p, x)) < fx.abs(offsetTo(ground, x)))) ground = p;
  }
  return offsetTo(ground, x);
}

/** Stick that covers `offset`: full tilt, easing off for the last tick. */
function stickToward(offset: Fixed): Fixed {
  return fx.clamp(fx.div(offset, MOVE_SPEED), fx.neg(fx.ONE), fx.ONE);
}

/** One bot's sense for pits, applied to every frame it is about to send. */
export class AirRecovery {
  private readonly reactionTicks: number;
  /** Reaction time still to run: only a hit takes a bot by surprise. */
  private reactionLeft = 0;
  /** Set once the bot starts back, until it lands or is hit again. */
  private recovering = false;
  /** Side a leap across a gap is heading for (-1/1), 0 when not leaping. */
  private leaping = 0;
  private jumpHeld = false;

  /** @param reactionTicks how long after a hit the bot takes to start back. */
  constructor(reactionTicks: number) {
    this.reactionTicks = reactionTicks;
  }

  /** @param target the fighter the bot is after, or null. */
  apply(self: FighterSnapshot, chosen: InputFrame, target: FighterSnapshot | null, platforms: readonly Platform[]): InputFrame {
    const frame = this.adjust(self, chosen, target, platforms);
    this.jumpHeld = (frame.buttons & BUTTON_JUMP) !== 0;
    return frame;
  }

  private adjust(self: FighterSnapshot, frame: InputFrame, target: FighterSnapshot | null, platforms: readonly Platform[]): InputFrame {
    const fall: Fall = { x: self.posX, y: self.posY, velY: self.velY, ticks: 0 };
    if (self.hitstun > 0) {
      this.recovering = false;
      this.leaping = 0;
      this.reactionLeft = this.reactionTicks;
      return landsHolding(fall, self.velX, 0, platforms) ? frame : withoutPlunge(frame);
    }
    if (self.grounded) {
      this.recovering = false;
      this.reactionLeft = 0;
      return this.mindTheGap(self, frame, target, platforms);
    }
    if (this.leaping !== 0 && landsHolding(fall, MOVE_SPEED * this.leaping, 0, platforms)) {
      return { buttons: this.keepHeld(fall), stickX: fx.ONE * this.leaping, stickY: 0 };
    }
    this.leaping = 0;
    if (!this.recovering && landsHolding(fall, fx.mul(frame.stickX, MOVE_SPEED), frame.stickY, platforms)) return frame;
    if (this.reactionLeft > 0) {
      this.reactionLeft--;
      return makeInputFrame();
    }
    this.recovering = true;
    return this.recover(fall, MAX_JUMPS - self.jumpsUsed, platforms);
  }

  private recover(fall: Fall, jumpsLeft: number, platforms: readonly Platform[]): InputFrame {
    const byDrift = nearestReachable(fall, platforms);
    if (byDrift !== null) return { buttons: this.keepHeld(fall), stickX: stickToward(byDrift), stickY: 0 };

    let offset: Fixed | null = null;
    for (let jump = 0; jump < jumpsLeft && offset === null; jump++) {
      const start = {
        x: fall.x,
        y: fx.add(fall.y, JUMP_RISE.height * jump),
        velY: DOUBLE_JUMP_VELOCITY,
        ticks: JUMP_RISE.ticks * jump,
      };
      offset = safestReachable(start, platforms);
    }
    // Only a fresh press counts, so a button still held is let go first.
    const press = fall.velY <= 0 && jumpsLeft > 0 && !this.jumpHeld ? BUTTON_JUMP : this.keepHeld(fall);
    return { buttons: press, stickX: stickToward(offset ?? nearestLowGround(fall.x, platforms)), stickY: 0 };
  }

  /** Letting go of the button early would cut a jump off the ground short. */
  private keepHeld(fall: Fall): number {
    return fall.velY > 0 && this.jumpHeld ? BUTTON_JUMP : 0;
  }

  /** At a platform's edge with a pit beyond: leaps across when the bot wants
   * to go that way and one jump makes it, otherwise turns back. Stepping off
   * is fine where there is ground to land on. */
  private mindTheGap(self: FighterSnapshot, frame: InputFrame, target: FighterSnapshot | null, platforms: readonly Platform[]): InputFrame {
    this.leaping = 0;
    const standing = platforms.find((p) => p.y === self.posY && self.posX >= p.minX && self.posX <= p.maxX);
    if (!standing) return frame;
    const side = fx.sub(standing.maxX, self.posX) <= LEDGE_LOOKAHEAD ? 1 : fx.sub(self.posX, standing.minX) <= LEDGE_LOOKAHEAD ? -1 : 0;
    if (side === 0) return frame;
    const edge = side > 0 ? standing.maxX : standing.minX;
    const walkingOff = frame.stickX * side > 0;
    const targetAcross = target !== null && target.grounded && (target.posX - edge) * side > 0;
    if (!walkingOff && !targetAcross) return frame;
    if (landsHolding({ x: edge, y: self.posY, velY: 0, ticks: 0 }, MOVE_SPEED * side, 0, platforms)) return frame;

    const leap: Fall = { x: self.posX, y: self.posY, velY: JUMP_VELOCITY, ticks: 0 };
    if (landsHolding(leap, MOVE_SPEED * side, 0, platforms.filter((p) => p !== standing))) {
      this.leaping = side;
      return { buttons: this.jumpHeld ? 0 : BUTTON_JUMP, stickX: 0, stickY: 0 };
    }
    return walkingOff ? { buttons: frame.buttons, stickX: fx.ONE * -side, stickY: frame.stickY } : frame;
  }
}

/** Over a pit a fast-fall is fatal and an attack holds back the next jump. */
function withoutPlunge(frame: InputFrame): InputFrame {
  return {
    buttons: frame.buttons & ~(BUTTON_ATTACK | BUTTON_SPECIAL),
    stickX: frame.stickX,
    stickY: fx.max(frame.stickY, 0),
  };
}
