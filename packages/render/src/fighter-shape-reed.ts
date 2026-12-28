// Reed's silhouette: a tall, slim reed/stalk body with one long jointed
// limb, distinct from the placeholder's capsule+head, Ballast's round
// riveted weight, and Voltling's small angular diamond. Additive, new
// file -- same pattern/signature as the other drawFooSilhouette
// functions so FighterSprite can call it inline for a fighter whose
// CharacterData.name is 'Reed'.
import type { Graphics } from 'pixi.js';
import { drawEyes, type Expression, type EyeStyle } from './fighter-face.ts';
import { aerialTip, limbBasis, strikeTipX, type Pose } from './fighter-pose.ts';
import { PALETTE } from './palette.ts';
import { shadeEllipse, tonesOf } from './fighter-shading.ts';

// Narrower than every existing silhouette (HALF_W below placeholder's
// BODY_WIDTH/2=7 and Voltling's HALF_W=6) but taller than all of them
// (HEIGHT above placeholder's BODY_HEIGHT=26 and Ballast's RADIUS*2=30)
// -- reads as a slim upright stalk, matching the data's narrow-but-tall
// hurtbox (width 10 / height 36).
// Bumped closer to the sim's actual 36-unit-tall hurtbox (was 30) so
// Reed stays unambiguously the tallest, thinnest body in the cast now
// that Wisp has been shortened -- the two no longer share a height band.
const HALF_W = 4;
const HEIGHT = 34;
const HEAD_RADIUS = 5.3;
const HEAD_Y = -HEIGHT + 1.2;

// Cool: level half-closed eyes that never look hurried.
const EYES: EyeStyle = { rx: 2, ry: 2.8, gap: 2.3, pupil: 1.1, lid: 0.4 };

export function drawReedSilhouette(
  g: Graphics,
  tint: number,
  facing: 1 | -1,
  pose: Pose,
  expression: Expression = 'normal',
): void {
  const tones = tonesOf(tint);
  // Body: a long thin tapered stalk (narrow hexagon) -- the tallest,
  // thinnest shape in the roster, unmistakable at FFA distance.
  const topY = -HEIGHT;
  const waistY = -HEIGHT * 0.4;
  const outline = [
    0, topY,
    HALF_W, topY + HEIGHT * 0.18,
    HALF_W * 0.7, waistY,
    HALF_W, 0,
    -HALF_W, 0,
    -HALF_W * 0.7, waistY,
    -HALF_W, topY + HEIGHT * 0.18,
  ];
  g.poly(outline);
  g.fill({ color: tint });
  g.poly([0.5, topY, ...outline.slice(2, 8), 0.8, 0, 0.3, waistY]);
  g.fill({ color: tones.shade });
  g.poly(outline);
  g.stroke({ color: PALETTE.fighterOutline, width: 2 });

  g.circle(0, HEAD_Y, HEAD_RADIUS);
  g.fill({ color: tint });
  g.stroke({ color: PALETTE.fighterOutline, width: 1.8 });
  shadeEllipse(g, tones, 0, HEAD_Y, HEAD_RADIUS - 0.9, HEAD_RADIUS - 0.9);

  // One long jointed limb on the facing side -- reaches much farther
  // from the body than any other character's limb, visually promising
  // the long disjointed reach the moveset actually has.
  const rootX = facing * HALF_W * 0.8;
  const reach = HALF_W * (3.6 + pose.limbExtend * 4.9);
  const vy = pose.limbVerticalScale ?? 0.35;
  const [swingX, tipY] = aerialTip(
    pose,
    rootX,
    waistY,
    rootX + facing * Math.cos(pose.limbAngle) * reach,
    waistY + Math.sin(pose.limbAngle) * reach * vy,
  );
  const tipX = strikeTipX(pose, facing, swingX, tipY);
  const kinkX = rootX + (tipX - rootX) * 0.55;
  const kinkY = pose.aerial
    ? waistY + (tipY - waistY) * 0.55
    : waistY + Math.sin(pose.limbAngle) * reach * (vy * (0.2 / 0.35));
  const { px, py } = limbBasis(rootX, waistY, tipX, tipY);
  g.poly([
    rootX - px * 1.5, waistY - py * 1.5,
    kinkX - px * 1.5, kinkY - py * 1.5,
    tipX, tipY,
    kinkX + px * 1.5, kinkY + py * 1.5,
    rootX + px * 1.5, waistY + py * 1.5,
  ]);
  g.fill({ color: tones.limb });
  g.stroke({ color: PALETTE.fighterOutline, width: 1.5 });

  drawEyes(g, facing * 0.7, HEAD_Y, facing, expression, EYES, tones.base);
}
