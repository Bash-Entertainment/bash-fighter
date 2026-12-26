// Anchor's silhouette: a hulking, blocky mass with one huge slab-like
// arm -- the largest body of any character, reading as pure crushing
// weight rather than Ballast's smooth riveted ball. Additive, new file,
// same signature as the other fighter-shape-* files.
import type { Graphics } from 'pixi.js';
import { drawEyes, type Expression, type EyeStyle } from './fighter-face.ts';
import { aerialTip, limbBasis, limbQuad, strikeTipX, type Pose } from './fighter-pose.ts';
import { PALETTE } from './palette.ts';
import { tonesOf } from './fighter-shading.ts';

// Bigger than Ballast's RADIUS=15 circle in every dimension -- the
// largest, heaviest-reading body in the cast.
const HALF_W = 17;
const HEIGHT = 30;

// A sleepy fortress: wide-set eyes, barely open.
const EYES: EyeStyle = { rx: 4.2, ry: 4, gap: 6, pupil: 1.9, lid: 0.52 };

export function drawAnchorSilhouette(
  g: Graphics,
  tint: number,
  facing: 1 | -1,
  pose: Pose,
  expression: Expression = 'normal',
): void {
  const tones = tonesOf(tint);
  // Body: a slab -- flat-topped, flat-bottomed rectangle with only
  // slightly rounded corners -- reads as an immovable block rather than
  // any curved/angular shape used elsewhere.
  const topY = -HEIGHT;
  g.roundRect(-HALF_W, topY, HALF_W * 2, HEIGHT, 4);
  g.fill({ color: tint });
  g.stroke({ color: PALETTE.fighterOutline, width: 3.5 });
  const right = HALF_W - 1.75;
  g.poly([right, topY + 2, right, -1.75, -right, -1.75, -right + 5, -6.5, right - 5, -6.5, right - 5, topY + 7]);
  g.fill({ color: tones.shade });
  g.rect(-right + 1.5, topY + 3.2, 9, 2);
  g.fill({ color: tones.light });

  // A dark plated seam partway down: armoured mass.
  g.rect(-HALF_W + 1, topY + HEIGHT * 0.58, HALF_W * 2 - 2, HEIGHT * 0.06);
  g.fill({ color: PALETTE.fighterOutline, alpha: 0.5 });

  // One massive slab arm on the facing side -- much thicker than any
  // other character's limb, standing in for a crushing grapple-style
  // hold rather than a strike.
  const len = HALF_W * 0.45 + pose.limbExtend * HALF_W * 1.2;
  const rootX = facing * HALF_W * 0.95;
  const rootY = topY + HEIGHT * 0.45;
  const vy = pose.limbVerticalScale ?? 0.6;
  const [swingX, tipY] = aerialTip(
    pose,
    rootX,
    rootY,
    rootX + facing * Math.cos(pose.limbAngle) * len,
    rootY + Math.sin(pose.limbAngle) * len * vy,
  );
  // The slab is cut square, so its corner leads the tip a little.
  const tipX = strikeTipX(pose, facing, swingX, tipY - 6, 1.5);
  g.poly(limbQuad(rootX, rootY, tipX, tipY, 6));
  g.fill({ color: tones.limb });
  g.stroke({ color: PALETTE.fighterOutline, width: 2.5 });

  // Blunt claw-like tip texture: two short notches, reading as a
  // clamping grip rather than a fist or blade.
  const { ux, uy, px, py } = limbBasis(rootX, rootY, tipX, tipY);
  const nx = tipX - ux * 2;
  const ny = tipY - uy * 2;
  g.circle(nx - px * 3.5, ny - py * 3.5, 1.5);
  g.circle(nx + px * 3.5, ny + py * 3.5, 1.5);
  g.fill({ color: PALETTE.fighterOutline, alpha: 0.6 });

  drawEyes(g, facing * 3, topY + HEIGHT * 0.32, facing, expression, EYES, tones.shade);
}
