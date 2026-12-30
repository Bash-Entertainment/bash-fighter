// Placeholder's silhouette: the original capsule-plus-head shape, kept as
// the fallback for any character without its own drawFooSilhouette entry.
// Pulled out of fighter-sprite.ts into its own file, matching every other
// fighter-shape-* file, so silhouette-dispatch.ts can share it with
// FighterSprite without those two files importing each other.
import type { Graphics } from 'pixi.js';
import { drawEyes, type Expression, type EyeStyle } from './fighter-face.ts';
import { aerialTip, limbQuad, strikeTipX, type Pose } from './fighter-pose.ts';
import { PALETTE } from './palette.ts';
import { shadeEllipse, tonesOf } from './fighter-shading.ts';

// World units, not pixels -- also re-exported for anything (e.g. the
// local-player marker) that needs to know the baseline body size.
export const BODY_WIDTH = 14;
export const BODY_HEIGHT = 26;
export const HEAD_RADIUS = 6;

// The drawn head is a little larger than HEAD_RADIUS, which the arm's reach
// and the labels above the fighter are measured in, so the face has room.
const FACE_RADIUS = 7;
const FIST_RADIUS = 3;
const FACE_Y = -BODY_HEIGHT + 3.4;

// Slate, the all-rounder: plain, upright, wide-open eyes.
const EYES: EyeStyle = { rx: 2.2, ry: 3.1, gap: 2.7, pupil: 1.3 };

export function drawPlaceholderSilhouette(
  g: Graphics,
  tint: number,
  facing: 1 | -1,
  pose: Pose,
  expression: Expression = 'normal',
): void {
  const tones = tonesOf(tint);
  // Shoes, then the torso (capsule) standing in them, feet at y=0.
  g.roundRect(-6.2, -5, 5.6, 5, 2);
  g.roundRect(0.6, -5, 5.6, 5, 2);
  g.fill({ color: tones.shade });
  g.stroke({ color: PALETTE.fighterOutline, width: 1.5 });
  g.roundRect(-BODY_WIDTH / 2, -BODY_HEIGHT, BODY_WIDTH, BODY_HEIGHT - HEAD_RADIUS * 0.6, 10);
  g.fill({ color: tint });
  g.stroke({ color: PALETTE.fighterOutline, width: 2 });
  g.poly([6, -17, 6, -9.5, 4, -6, 0, -4.6, -4, -6, 0, -8, 2, -17]);
  g.fill({ color: tones.shade });

  const headCy = -BODY_HEIGHT + HEAD_RADIUS * 0.4;
  g.circle(0, FACE_Y, FACE_RADIUS);
  g.fill({ color: tint });
  g.stroke({ color: PALETTE.fighterOutline, width: 2 });
  shadeEllipse(g, tones, 0, FACE_Y, FACE_RADIUS - 1, FACE_RADIUS - 1);

  // The arm rises from the shoulder to a fist held at face height, a
  // guard at rest and a straight punch when the pose extends it.
  const len = HEAD_RADIUS * 1.5 + pose.limbExtend * HEAD_RADIUS * 2.5;
  const shoulderX = facing * 4;
  const shoulderY = headCy + 9;
  const [tipX, tipY] = aerialTip(
    pose,
    shoulderX,
    shoulderY,
    facing * HEAD_RADIUS * 0.6 + facing * Math.cos(pose.limbAngle) * len,
    headCy + Math.sin(pose.limbAngle) * len * (pose.limbVerticalScale ?? 0.6),
  );
  let fistY = tipY + 1.5;
  let fistX = strikeTipX(pose, facing, tipX - facing * 2.4, fistY, FIST_RADIUS);
  if (pose.aerial) {
    // Up air passes beside the head, not over the face.
    fistX = pose.aerial.dir < 0 ? tipX + (facing * 7.5 - tipX) * pose.aerial.hold : tipX;
    fistY = tipY - pose.aerial.dir * FIST_RADIUS * 0.5;
  }
  g.poly(limbQuad(shoulderX, shoulderY, fistX, fistY, 2.4, 1.6));
  g.fill({ color: tones.limb });
  g.stroke({ color: PALETTE.fighterOutline, width: 1.5 });
  g.circle(fistX, fistY, FIST_RADIUS);
  g.fill({ color: tones.limb });
  g.stroke({ color: PALETTE.fighterOutline, width: 1.5 });

  drawEyes(g, facing * 0.5, FACE_Y, facing, expression, EYES, tones.base);
}
