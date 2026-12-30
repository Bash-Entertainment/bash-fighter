// Wisp's silhouette: a small floating orb -- round on every side, no
// taper, no point -- rather than the thin vertical sliver this used to
// be. Additive, new file, same signature as the other fighter-shape-*
// files.
//
// 2026-09-11 silhouette-differentiation pass: at true 20-fighter zoom in
// grayscale, the old lens shape (a tall pointed sliver, HALF_W=4,
// HEIGHT=18) and Reed's tall tapered stalk (HALF_W=4, HEIGHT=34) both
// collapsed into the same family -- "thin vertical shape with a pointed
// top and a small round node" -- and were confirmed confusable live (see
// "Local Crowd Testing Tool 2026-09-11", fighters #5/#20 in a real
// crowd). Height alone (18 vs 34) is not a strong enough cue once a
// fighter is 10-15px tall on screen and partly occluded.
//
// Fix: change Wisp's shape *family*, not just its size. Wisp is now
// round where Reed is a straight taper, and wide-relative-to-height
// (HALF_W=7, HEIGHT=13 -- roughly the aspect ratio of Ballast's circle,
// just much smaller) where Reed is the narrowest, tallest shape in the
// cast. The float gap is kept (unique to Wisp) as a second, independent
// cue. This also keeps Wisp clear of Zephyr's teardrop-plus-fin: a
// symmetric round orb with no fin reads differently from a leaning
// asymmetric teardrop even with all colour and the fin's curve detail
// gone.
import type { Graphics } from 'pixi.js';
import { drawEyes, type Expression, type EyeStyle } from './fighter-face.ts';
import { aerialTip, limbQuad, strikeTipX, type Pose } from './fighter-pose.ts';
import { PALETTE } from './palette.ts';
import { shadeEllipse, tonesOf } from './fighter-shading.ts';

const HALF_W = 7;
const HEIGHT = 13;
const FLOAT_GAP = 6;

// Eerie: hollow sockets with a pale point adrift in each.
const EYES: EyeStyle = { rx: 2.1, ry: 3.3, gap: 2.7, pupil: 1.05, hollow: true };

export function drawWispSilhouette(
  g: Graphics,
  tint: number,
  facing: 1 | -1,
  pose: Pose,
  expression: Expression = 'normal',
): void {
  const tones = tonesOf(tint);
  // Body: a simple rounded orb, round on every side -- no taper, no point,
  // so it can't be mistaken for Reed's stalk, Voltling's bolt, or Zephyr's
  // teardrop even as a flat grey blob.
  const midY = -HEIGHT / 2 - FLOAT_GAP;
  g.ellipse(0, midY, HALF_W, HEIGHT / 2);
  g.fill({ color: tint });
  g.stroke({ color: PALETTE.fighterOutline, width: 1.5 });
  shadeEllipse(g, tones, 0, midY, HALF_W - 0.7, HEIGHT / 2 - 0.7, 0.3);

  // Droplets trailing behind the body reinforce "drifting" and are unique
  // to this character.
  g.circle(-facing * HALF_W * 1.4, midY + 3, 1.8);
  g.circle(-facing * HALF_W * 2.0, midY + 7, 1.2);
  g.fill({ color: tones.shade });

  // Long thin thread-like limb -- the longest, thinnest limb in the
  // cast, matching its longest-reach moveset.
  const len = HALF_W * 1.6 + pose.limbExtend * HALF_W * 5.1;
  const rootX = facing * HALF_W * 0.9;
  const rootY = midY;
  const vy = pose.limbVerticalScale ?? 0.35;
  const [swingX, tipY] = aerialTip(
    pose,
    rootX,
    rootY,
    rootX + facing * Math.cos(pose.limbAngle) * len,
    rootY + Math.sin(pose.limbAngle) * len * vy,
  );
  const tipX = strikeTipX(pose, facing, swingX, tipY, 1.8);
  g.poly(limbQuad(rootX, rootY, tipX, tipY, 1));
  g.fill({ color: tones.limb });
  g.stroke({ color: PALETTE.fighterOutline, width: 1 });
  // A bright spark at the very tip -- the strike point of a long poke.
  g.circle(tipX, tipY, 1.8);
  g.fill({ color: PALETTE.hud });

  drawEyes(g, facing * 0.5, midY - 0.3, facing, expression, EYES, tones.base);
}
