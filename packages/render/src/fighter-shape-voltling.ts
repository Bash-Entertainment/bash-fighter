// Voltling's silhouette: a small angular diamond body with a jagged
// lightning-bolt limb, instead of the placeholder's capsule-plus-head or
// Ballast's big rounded weight. Additive, new file -- see the file
// ownership note in fighter-sprite.ts. A plain drawing function, same
// pattern/signature as drawBallastSilhouette, so FighterSprite can call
// it inline for a fighter whose CharacterData.name is 'Voltling'.
import type { Graphics } from 'pixi.js';
import { drawEyes, type Expression, type EyeStyle } from './fighter-face.ts';
import { aerialTip, limbBasis, strikeTipX, type Pose } from './fighter-pose.ts';
import { PALETTE } from './palette.ts';
import { shadeEllipse, tonesOf } from './fighter-shading.ts';

// Smaller and narrower than the placeholder's BODY_WIDTH=14/BODY_HEIGHT=26
// and much smaller than Ballast's RADIUS=15 circle -- a light, fast
// fighter should read as physically small at a glance. Pulled in further
// (was 12x20) so the overall bounding box is unambiguously the smallest
// pointed shape in the cast, clear of Zephyr's squat-but-wider silhouette
// even with all colour and internal detail removed.
const HALF_W = 6;
const HEIGHT = 18;
const FACE_RADIUS = 5.2;

// Jumpy: eyes too big for the body, with pinprick pupils.
const EYES: EyeStyle = { rx: 2.2, ry: 2.8, gap: 2.4, pupil: 0.95 };

// 2026-09-09 spike pass: with colour stripped, Voltling's smooth convex
// diamond read too close to Wisp's smooth convex lens. Fixed by making
// the body itself jagged -- concave notches down each side -- instead of
// a plain diamond, so Voltling reads as a spiky bolt and Wisp stays a
// smooth floating lens; the two shape families no longer overlap.
export function drawVoltlingSilhouette(
  g: Graphics,
  tint: number,
  facing: 1 | -1,
  pose: Pose,
  expression: Expression = 'normal',
): void {
  const tones = tonesOf(tint);
  const topY = -HEIGHT;
  const midY = topY + HEIGHT * 0.55;
  const outline = [
    0, topY,
    HALF_W * 0.55, topY + HEIGHT * 0.22,
    HALF_W * 0.35, topY + HEIGHT * 0.3,
    HALF_W, midY,
    HALF_W * 0.35, topY + HEIGHT * 0.7,
    HALF_W * 0.8, 0,
    0, topY + HEIGHT * 0.82,
    -HALF_W * 0.8, 0,
    -HALF_W * 0.35, topY + HEIGHT * 0.7,
    -HALF_W, midY,
    -HALF_W * 0.35, topY + HEIGHT * 0.3,
    -HALF_W * 0.55, topY + HEIGHT * 0.22,
  ];
  g.poly(outline);
  g.fill({ color: tint });
  // Everything right of the ridge falls away from the light.
  g.poly([0.6, topY, ...outline.slice(2, 14), 0.6, midY]);
  g.fill({ color: tones.shade });
  g.poly(outline);
  g.stroke({ color: PALETTE.fighterOutline, width: 1.2 });

  // A round face over the spikes: features on the notched body itself break
  // up into noise at match zoom.
  const faceY = midY - 1.2;
  g.circle(0, faceY, FACE_RADIUS);
  g.fill({ color: tint });
  g.stroke({ color: PALETTE.fighterOutline, width: 1.2 });
  shadeEllipse(g, tones, 0, faceY, FACE_RADIUS - 0.6, FACE_RADIUS - 0.6);

  // Jagged lightning-bolt limb on the facing side: a zig-zag rather than a
  // smooth wedge or stub, so it breaks the outline unlike any other limb.
  const rootX = facing * HALF_W * 0.9;
  const len = HALF_W * (1.4 + pose.limbExtend * 2.2);
  const vy = pose.limbVerticalScale ?? 0.5;
  const [swingX, tipY] = aerialTip(
    pose,
    rootX,
    midY,
    rootX + facing * Math.cos(pose.limbAngle) * len,
    midY + Math.sin(pose.limbAngle) * len * vy,
  );
  const tipX = strikeTipX(pose, facing, swingX, tipY);
  const midX = (rootX + tipX) * 0.5;
  const midBoltY = pose.aerial ? (midY + tipY) * 0.5 : midY;
  const { px, py } = limbBasis(rootX, midY, tipX, tipY);
  g.poly([
    rootX - px * 2, midY - py * 2,
    midX - px * 4, midBoltY - py * 4,
    tipX, tipY,
    midX + px * 3, midBoltY + py * 3,
    rootX + px * 2, midY + py * 2,
  ]);
  g.fill({ color: tones.limb });
  g.stroke({ color: PALETTE.fighterOutline, width: 1.5 });

  drawEyes(g, facing * 0.7, faceY, facing, expression, EYES, tones.base);
}
