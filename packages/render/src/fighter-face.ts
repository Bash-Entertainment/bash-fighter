// The eyes every fighter wears, and which expression they show. One
// language for the whole cast so a player learns it once: open eyes
// looking the way the fighter faces, brows slanted down while attacking,
// squeezed shut while in hitstun. Presentation only.
import type { Graphics } from 'pixi.js';
import { FighterStateId, type FighterStateValue } from '@bash-fighter/sim';
import { PALETTE } from './palette.ts';

export type Expression = 'normal' | 'attack' | 'hurt' | 'blink';

export function expressionFor(state: FighterStateValue | undefined, hitstun: number, blinking: boolean): Expression {
  if (hitstun > 0) return 'hurt';
  if (state === FighterStateId.ATTACK) return 'attack';
  if (state === FighterStateId.IDLE && blinking) return 'blink';
  return 'normal';
}

const BLINK_TICKS = 8;

/** Whether fighter `index` has its eyes closed at `ticks` (60Hz render
 * ticks). Each fighter gets its own period and offset, so a crowd never
 * blinks together. */
export function isBlinking(ticks: number, index: number): boolean {
  const period = 190 + ((index * 37) % 120);
  return (ticks + index * 71) % period >= period - BLINK_TICKS;
}

export interface EyeStyle {
  /** Radii of one open eye. The eye on the far side of the face is drawn
   * a little narrower. */
  rx: number;
  ry: number;
  /** Half the distance between the two eyes. */
  gap: number;
  pupil: number;
  /** 0..1, how far the upper lid hangs over the open eye. */
  lid?: number;
  /** Same, for the far eye, when the two differ. */
  farLid?: number;
  /** Hollow eyes: dark sockets with a pale point instead of white eyes. */
  hollow?: boolean;
}

/** Draws both eyes around (x, y). `lidColor` fills the lids and should be
 * a tone of the skin around them. */
export function drawEyes(
  g: Graphics,
  x: number,
  y: number,
  facing: 1 | -1,
  expression: Expression,
  style: EyeStyle,
  lidColor: number,
): void {
  for (const side of [-1, 1] as const) {
    const far = side === facing;
    const eye: Eye = {
      x: x + side * style.gap,
      y,
      rx: far ? style.rx * 0.84 : style.rx,
      ry: style.ry,
      side,
    };
    if (expression === 'hurt') squeezedEye(g, eye);
    else if (expression === 'blink') closedEye(g, eye);
    else openEye(g, eye, facing, expression === 'attack', style, far ? (style.farLid ?? style.lid ?? 0) : (style.lid ?? 0), lidColor);
  }
}

interface Eye { x: number; y: number; rx: number; ry: number; side: 1 | -1 }

const LINE = 1.5;
const LID_STEPS = 16;

/** A chevron pointing at the nose: > on the left eye, < on the right. */
function squeezedEye(g: Graphics, { x, y, rx, ry, side }: Eye): void {
  const h = Math.max(ry * 0.72, 1.7);
  g.moveTo(x + side * rx * 0.9, y - h);
  g.lineTo(x - side * rx * 0.55, y);
  g.lineTo(x + side * rx * 0.9, y + h);
  g.stroke({ color: PALETTE.fighterOutline, width: LINE });
}

function closedEye(g: Graphics, { x, y, rx, ry }: Eye): void {
  g.moveTo(x - rx, y + ry * 0.1);
  g.quadraticCurveTo(x, y + ry * 0.6, x + rx, y + ry * 0.1);
  g.stroke({ color: PALETTE.fighterOutline, width: LINE });
}

function openEye(
  g: Graphics,
  { x, y, rx, ry, side }: Eye,
  facing: 1 | -1,
  attacking: boolean,
  style: EyeStyle,
  lid: number,
  lidColor: number,
): void {
  const [white, dark] = style.hollow
    ? [PALETTE.fighterOutline, PALETTE.hud]
    : [PALETTE.hud, PALETTE.fighterOutline];
  // Two fills: stroking an ellipse makes several times the geometry.
  g.ellipse(x, y, rx + 0.5, ry + 0.5);
  g.fill({ color: PALETTE.fighterOutline });
  g.ellipse(x, y, rx - 0.5, ry - 0.5);
  g.fill({ color: white });
  g.circle(x + facing * rx * 0.36, y + ry * (attacking ? 0.32 : lid * 0.45), style.pupil);
  g.fill({ color: dark });

  if (!attacking && lid === 0) return;
  // The lid is the part of the eye above a chord: level when resting,
  // slanting down to the nose when attacking.
  const outer = attacking ? -ry * 0.8 : -ry + lid * ry * 2;
  const inner = attacking ? ry * 0.1 : outer;
  const outerX = side * (rx + 0.6);
  const edgeAt = (dx: number): number => (inner + outer) / 2 + ((outer - inner) / 2) * (dx / outerX);
  const above: number[] = [];
  for (let i = 0; i < LID_STEPS; i++) {
    const angle = Math.PI / 2 + (i * Math.PI * 2) / LID_STEPS;
    const dx = Math.cos(angle) * (rx + 0.6);
    const dy = Math.sin(angle) * (ry + 0.6);
    if (dy < edgeAt(dx)) above.push(x + dx, y + dy);
  }
  if (above.length >= 6) {
    g.poly(above);
    g.fill({ color: lidColor });
  }
  g.moveTo(x + outerX, y + outer);
  g.lineTo(x - outerX, y + inner);
  g.stroke({ color: PALETTE.fighterOutline, width: attacking ? LINE : 1.1 });
}
