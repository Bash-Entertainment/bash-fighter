// Zephyr's silhouette: a small, low, swept-back body with a curved tail
// fin -- reads as coiled/airborne rather than any grounded stance used
// elsewhere. Additive, new file, same signature as the other
// fighter-shape-* files.
import type { Graphics } from 'pixi.js';
import { drawEyes, type Expression, type EyeStyle } from './fighter-face.ts';
import { strikeTipX, type Pose } from './fighter-pose.ts';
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
  const swing = Math.sin(pose.limbAngle) * len * 0.4;
  const rootX = trail * HALF_W * 0.5;
  const rootY = -HEIGHT * 0.15;
  const tipX = rootX + trail * Math.cos(pose.limbAngle) * len;
  const tipY = rootY + swing - len * 0.2;
  g.moveTo(rootX, rootY);
  g.quadraticCurveTo(rootX + trail * len * 0.4, rootY - len * 0.1, tipX, tipY);
  g.lineTo(tipX + trail * 2, tipY + 3);
  g.quadraticCurveTo(rootX + trail * len * 0.3, rootY + 4, rootX, rootY + 3);
  g.closePath();
  g.fill({ color: tones.shade });
  g.stroke({ color: PALETTE.fighterOutline, width: 1.5 });

  // Forward limb: a short quick jab-ready arm on the facing side so
  // attacks still read as coming from the front.
  const armLen = HALF_W * (0.6 + pose.limbExtend * 1.2);
  const armX = facing * HALF_W * 0.7;
  const armY = topY + HEIGHT * 0.5;
  const armTipY = armY + Math.sin(pose.limbAngle) * armLen * 0.5;
  const armTipX = strikeTipX(pose, facing, armX + facing * Math.cos(pose.limbAngle) * armLen, armTipY - 2);
  g.poly([armX, armY - 2, armTipX, armTipY - 2, armTipX, armTipY + 2, armX, armY + 2]);
  g.fill({ color: tones.limb });
  g.stroke({ color: PALETTE.fighterOutline, width: 1.5 });

  drawEyes(g, facing * 1, topY + HEIGHT * 0.44, facing, expression, EYES, tones.base);
}
