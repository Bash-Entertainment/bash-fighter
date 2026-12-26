// Zephyr's silhouette: a small, low, swept-back body with a curved tail
// fin -- reads as coiled/airborne rather than any grounded stance used
// elsewhere. Additive, new file, same signature as the other
// fighter-shape-* files.
import type { Graphics } from 'pixi.js';
import { drawEyes, type Expression, type EyeStyle } from './fighter-face.ts';
import { aerialTip, limbBasis, limbQuad, strikeTipX, type Pose } from './fighter-pose.ts';
import { PALETTE } from './palette.ts';
import { tonesOf } from './fighter-shading.ts';

// Shorter than every other character (matches its 13x24 hurtbox, the
// shortest in the cast) and, unlike Voltling's narrow pointed diamond,
// pushed wider than it is tall -- a squat, rounded, low-slung shape so
// the two small/light characters don't converge on the same silhouette
// once colour and internal detail are stripped away. Still much smaller
// overall than Ballast's big circle or Scrapper's wide trapezoid.
const HALF_W = 8;
const HEIGHT = 15;

// Eager: big eyes set right at the front, mostly pupil.
const EYES: EyeStyle = { rx: 2.4, ry: 3.1, gap: 2.4, pupil: 1.6 };

export function drawZephyrSilhouette(
  g: Graphics,
  tint: number,
  facing: 1 | -1,
  pose: Pose,
  expression: Expression = 'normal',
): void {
  const tones = tonesOf(tint);
  // Body: a rounded teardrop leaning into the direction of travel,
  // distinct from Voltling's bolt and every other shape's straight sides.
  const topY = -HEIGHT;
  const outline = [
    -facing * HALF_W * 0.1, topY,
    facing * HALF_W * 0.6, topY + HEIGHT * 0.1,
    facing * HALF_W, topY + HEIGHT * 0.4,
    facing * HALF_W, 0,
    -facing * HALF_W * 0.45, -0.5,
    -facing * HALF_W * 0.65, topY + HEIGHT * 0.45,
  ];
  g.poly(outline);
  g.fill({ color: tint });
  // The lower edge and whichever side is on the right face away from the light.
  const rightX = facing === 1 ? HALF_W : HALF_W * 0.6;
  g.poly([rightX, topY + HEIGHT * 0.5, rightX, 0, -rightX * 0.6, -1, rightX * 0.45, -3.4]);
  g.fill({ color: tones.shade });
  g.poly(outline);
  g.stroke({ color: PALETTE.fighterOutline, width: 1.8 });

  // Swept tail fin trailing opposite the facing direction, reinforcing
  // "always mid-motion". It flicks with limbAngle the same way other
  // characters' limbs swing, just on the trailing side.
  const trail = -facing;
  const len = HALF_W * (1.6 + pose.limbExtend * 1.1);
  const tailVy = pose.limbVerticalScale ?? 0.4;
  const swing = Math.sin(pose.limbAngle) * len * tailVy;
  const rootX = trail * HALF_W * 0.5;
  const rootY = -HEIGHT * 0.15;
  const [tipX, tipY] = aerialTip(
    pose,
    rootX,
    rootY,
    rootX + trail * Math.cos(pose.limbAngle) * len,
    rootY + swing - len * 0.2,
  );
  const { px: tpx, py: tpy } = limbBasis(rootX, rootY, tipX, tipY);
  g.moveTo(rootX - tpx * 1.5, rootY - tpy * 1.5);
  g.quadraticCurveTo(rootX + (tipX - rootX) * 0.4, rootY + (tipY - rootY) * 0.3, tipX - tpx * 1.5, tipY - tpy * 1.5);
  g.lineTo(tipX + tpx * 1.5, tipY + tpy * 1.5);
  g.quadraticCurveTo(rootX + (tipX - rootX) * 0.3 + tpx * 3, rootY + (tipY - rootY) * 0.3 + tpy * 3, rootX + tpx * 1.5, rootY + tpy * 1.5);
  g.closePath();
  g.fill({ color: tones.shade });
  g.stroke({ color: PALETTE.fighterOutline, width: 1.5 });

  // Forward limb: a short quick jab-ready arm on the facing side so
  // attacks still read as coming from the front.
  const flen = HALF_W * (0.6 + pose.limbExtend * 1.2);
  const fx2 = facing * HALF_W * 0.7;
  const fRootY = topY + HEIGHT * 0.5;
  const vy = pose.limbVerticalScale ?? 0.5;
  const [swingX, ftipY] = aerialTip(
    pose,
    fx2,
    fRootY,
    fx2 + facing * Math.cos(pose.limbAngle) * flen,
    fRootY + Math.sin(pose.limbAngle) * flen * vy,
  );
  const ftipX = strikeTipX(pose, facing, swingX, ftipY - 2);
  g.poly(limbQuad(fx2, fRootY, ftipX, ftipY, 2));
  g.fill({ color: tones.limb });
  g.stroke({ color: PALETTE.fighterOutline, width: 1.5 });

  drawEyes(g, facing * 1, topY + HEIGHT * 0.44, facing, expression, EYES, tones.base);
}
