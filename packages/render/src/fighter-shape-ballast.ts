// Ballast's silhouette: a heavy round riveted weight instead of the
// placeholder's capsule-plus-head. Additive, new file -- see the file
// ownership note in fighter-sprite.ts. Kept as a plain drawing function
// (no class/state of its own) so FighterSprite can call it inline for a
// fighter whose CharacterData.name is 'Ballast', without this file ever
// needing to import or duplicate FighterSprite's flash/tint logic.
import type { Graphics } from 'pixi.js';
import { drawEyes, type Expression, type EyeStyle } from './fighter-face.ts';
import { aerialTip, limbQuad, strikeTipX, type Pose } from './fighter-pose.ts';
import { PALETTE } from './palette.ts';
import { shadeEllipse, tonesOf } from './fighter-shading.ts';

// Bigger and rounder than the placeholder's BODY_WIDTH=14/BODY_HEIGHT=26 --
// a heavier fighter should read as physically larger at a glance.
const RADIUS = 15;
const CENTER_Y = -RADIUS - 2; // feet at y=0, same convention as FighterSprite

// Heavy and stubborn: wide eyes under a lid that never fully lifts.
const EYES: EyeStyle = { rx: 3.7, ry: 3.9, gap: 4.6, pupil: 1.8, lid: 0.34 };

export function drawBallastSilhouette(
  g: Graphics,
  tint: number,
  facing: 1 | -1,
  pose: Pose,
  expression: Expression = 'normal',
): void {
  const tones = tonesOf(tint);
  // Body: one big circle -- the "weight" -- rather than torso+head.
  g.circle(0, CENTER_Y, RADIUS);
  g.fill({ color: tint });
  g.stroke({ color: PALETTE.fighterOutline, width: 3 });
  shadeEllipse(g, tones, 0, CENTER_Y, RADIUS - 1.4, RADIUS - 1.4);

  // Two rivets on the brow: riveted iron, not a plain ball.
  g.circle(-RADIUS * 0.35, CENTER_Y - RADIUS * 0.66, 1.5);
  g.circle(RADIUS * 0.35, CENTER_Y - RADIUS * 0.66, 1.5);
  g.fill({ color: PALETTE.fighterOutline, alpha: 0.6 });

  // Single stubby limb on the facing side. It swings with the pose the
  // same way the placeholder's does, just shorter and blunter.
  const len = RADIUS * 0.35 + pose.limbExtend * RADIUS * 0.9;
  const rootX = facing * RADIUS * 0.9;
  const vy = pose.limbVerticalScale ?? 0.7;
  const [swingX, tipY] = aerialTip(
    pose,
    rootX,
    CENTER_Y,
    rootX + facing * Math.cos(pose.limbAngle) * len,
    CENTER_Y + Math.sin(pose.limbAngle) * len * vy,
  );
  const tipX = strikeTipX(pose, facing, swingX, tipY - 3.5);
  g.poly(limbQuad(rootX - facing * 3, CENTER_Y, tipX, tipY, 3.5));
  g.fill({ color: tones.limb });
  g.stroke({ color: PALETTE.fighterOutline, width: 2 });

  drawEyes(g, facing * 1.4, CENTER_Y - 2.5, facing, expression, EYES, tones.shade);
}
