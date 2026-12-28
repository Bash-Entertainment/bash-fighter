// Scrapper's silhouette: a low, wide, stocky brawler -- squat shoulders
// and a wide stance instead of the placeholder's tall capsule, Ballast's
// round weight, Voltling's diamond, or Reed's tall stalk. Additive, new
// file, same drawing-function signature as the other fighter-shape-*
// files so FighterSprite can call it inline for CharacterData.name ===
// 'Scrapper'.
import type { Graphics } from 'pixi.js';
import { drawEyes, type Expression, type EyeStyle } from './fighter-face.ts';
import { aerialTip, limbBasis, limbQuad, strikeTipX, type Pose } from './fighter-pose.ts';
import { PALETTE } from './palette.ts';
import { shadeEllipse, tonesOf } from './fighter-shading.ts';

// Wider and shorter than the placeholder's BODY_WIDTH=14/BODY_HEIGHT=26 --
// a low centre of gravity that reads as "always closing distance". Pushed
// wider and flatter still (was 18x22) so the bounding box itself reads as
// a squashed-wide slab, clear of Zephyr's smaller rounded squat shape and
// Ballast's round one -- Scrapper is the only silhouette in the cast
// distinctly wider than it is tall by this much.
const HALF_W = 13;
const HEIGHT = 15;
const HEAD_RADIUS = 6.4;
const HEAD_Y = -HEIGHT - 3.2;

// Scrappy: one eye swollen half shut from the last fight.
const EYES: EyeStyle = { rx: 2.2, ry: 2.8, gap: 2.7, pupil: 1.15, lid: 0.45, farLid: 0 };

export function drawScrapperSilhouette(
  g: Graphics,
  tint: number,
  facing: 1 | -1,
  pose: Pose,
  expression: Expression = 'normal',
): void {
  const tones = tonesOf(tint);
  // Body: a wide flat-topped trapezoid -- broad shoulders tapering to a
  // narrower stance, the opposite proportions of every existing shape.
  const topY = -HEIGHT;
  const outline = [-HALF_W * 0.65, topY, HALF_W * 0.65, topY, HALF_W, 0, -HALF_W, 0];
  g.poly(outline);
  g.fill({ color: tint });
  g.poly([HALF_W * 0.35, topY, HALF_W * 0.65, topY, HALF_W, 0, -HALF_W, 0, -HALF_W * 0.7, -3.8, HALF_W * 0.55, -3.8]);
  g.fill({ color: tones.shade });
  g.poly(outline);
  g.stroke({ color: PALETTE.fighterOutline, width: 2.5 });

  // Compact head tucked low into the shoulders (no visible neck) --
  // reinforces the squat, guarded brawler stance.
  g.circle(0, HEAD_Y, HEAD_RADIUS);
  g.fill({ color: tint });
  g.stroke({ color: PALETTE.fighterOutline, width: 2 });
  shadeEllipse(g, tones, 0, HEAD_Y, HEAD_RADIUS - 1, HEAD_RADIUS - 1);

  // Short, blunt forward fist on the facing side -- the shortest limb
  // reach of any character, matching its shortest-range moveset.
  const len = HALF_W * 0.3 + pose.limbExtend * HALF_W * 0.8;
  const rootX = facing * HALF_W * 0.8;
  const rootY = topY + HEIGHT * 0.55;
  const vy = pose.limbVerticalScale ?? 0.6;
  const [swingX, tipY] = aerialTip(
    pose,
    rootX,
    rootY,
    rootX + facing * Math.cos(pose.limbAngle) * len,
    rootY + Math.sin(pose.limbAngle) * len * vy,
  );
  const tipX = strikeTipX(pose, facing, swingX, tipY - 2.5);
  g.poly(limbQuad(rootX, rootY, tipX, tipY, 2.5));
  g.fill({ color: tones.limb });
  g.stroke({ color: PALETTE.fighterOutline, width: 2 });
  // Fist knuckle -- a small square cap reinforcing "brawler fist" over
  // "limb/nose", distinct from every other character's limb tip shape.
  const { ux, uy } = limbBasis(rootX, rootY, tipX, tipY);
  g.rect(tipX - ux * 2 - 2, tipY - uy * 2 - 2, 4, 4);
  g.fill({ color: PALETTE.fighterOutline, alpha: 0.5 });

  drawEyes(g, facing * 1.1, HEAD_Y, facing, expression, EYES, tones.shade);
}
