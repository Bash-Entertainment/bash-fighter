// Flat shading shared by every fighter: three tones of the player's tint
// and one light, from the top left. The light stays put when a fighter
// turns round, so nothing here takes a facing.
import type { Graphics } from 'pixi.js';

export interface Tones {
  base: number;
  /** Lower and right-hand planes, facing away from the light. */
  shade: number;
  /** The small plane facing the light. */
  light: number;
  /** Arms and weapons: pale enough to stand apart from the body behind. */
  limb: number;
}

export function mixColor(a: number, b: number, t: number): number {
  const channel = (shift: number): number => {
    const from = (a >> shift) & 0xff;
    return Math.round(from + (((b >> shift) & 0xff) - from) * t) << shift;
  };
  return channel(16) | channel(8) | channel(0);
}

export function tonesOf(tint: number): Tones {
  return {
    base: tint,
    shade: mixColor(tint, 0x0b0d10, 0.36),
    light: mixColor(tint, 0xffffff, 0.34),
    limb: mixColor(tint, 0xffffff, 0.5),
  };
}

const ARC_STEPS = 8;

function arc(cx: number, cy: number, rx: number, ry: number, from: number, to: number): number[] {
  const points: number[] = [];
  for (let i = 0; i <= ARC_STEPS; i++) {
    const angle = from + ((to - from) * i) / ARC_STEPS;
    points.push(cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry);
  }
  return points;
}

/** Shades a round body: a dark crescent along its lower right, `depth`
 * (0..1) of the radius thick, and a lit sliver on its upper left. */
export function shadeEllipse(g: Graphics, tones: Tones, cx: number, cy: number, rx: number, ry: number, depth = 0.36): void {
  const shift = depth / Math.SQRT2;
  g.poly([
    ...arc(cx, cy, rx, ry, -Math.PI * 0.3, Math.PI * 0.8),
    ...arc(cx - rx * shift, cy - ry * shift, rx, ry, Math.PI * 0.68, -Math.PI * 0.18),
  ]);
  g.fill({ color: tones.shade });
  g.poly([
    ...arc(cx, cy, rx * 0.84, ry * 0.84, -Math.PI * 0.93, -Math.PI * 0.55),
    ...arc(cx, cy, rx * 0.62, ry * 0.62, -Math.PI * 0.6, -Math.PI * 0.88),
  ]);
  g.fill({ color: tones.light });
}
