// Lancer's upright duelist silhouette carries a long, narrow spear,
// distinct from the body-attached reach of the roster's zoners.
import { Graphics } from 'pixi.js';
import { PALETTE } from './palette.ts';
import { aerialTip, limbBasis, limbQuad, type Pose } from './fighter-pose.ts';

const HALF_W = 6;
const HEIGHT = 29;

export function drawLancerSilhouette(g: Graphics, tint: number, facing: 1 | -1, pose: Pose): void {
  const topY = -HEIGHT;
  const waistY = -HEIGHT * 0.48;

  // Upright, shouldered body with angular shoulders rather than Reed's
  // thin stalk or Wisp's round, floating shape.
  g.poly([
    0, topY,
    HALF_W, topY + 5,
    HALF_W * 0.75, waistY,
    HALF_W, 0,
    -HALF_W, 0,
    -HALF_W * 0.75, waistY,
    -HALF_W, topY + 5,
  ]);
  g.fill({ color: tint });
  g.stroke({ color: PALETTE.fighterOutline, width: 2 });
  g.circle(0, topY - 2, 3.2);
  g.fill({ color: PALETTE.hud, alpha: 0.85 });
  g.stroke({ color: PALETTE.fighterOutline, width: 1.2 });

  // The spear's long shaft and forked point stay visually separate from
  // the torso, matching Lancer's signature long forward tilt.
  const rootX = facing * HALF_W * 0.65;
  const rootY = waistY;
  const reach = 25 + pose.limbExtend * 10;
  const vy = pose.limbVerticalScale ?? 0.3;
  const [tipX, tipY] = aerialTip(
    pose,
    rootX,
    rootY,
    rootX + facing * Math.cos(pose.limbAngle) * reach,
    rootY + Math.sin(pose.limbAngle) * reach * vy,
  );
  const { ux, uy, px, py } = limbBasis(rootX, rootY, tipX, tipY);
  const shaftEndX = tipX - ux * 7;
  const shaftEndY = tipY - uy * 7;
  g.poly(limbQuad(rootX, rootY, shaftEndX, shaftEndY, 1.3));
  g.fill({ color: tint });
  g.stroke({ color: PALETTE.fighterOutline, width: 1.3 });

  g.poly([
    tipX, tipY,
    tipX - ux * 8 - px * 4, tipY - uy * 8 - py * 4,
    tipX - ux * 5, tipY - uy * 5,
    tipX - ux * 8 + px * 4, tipY - uy * 8 + py * 4,
  ]);
  g.fill({ color: tint });
  g.stroke({ color: PALETTE.fighterOutline, width: 1.5 });

  const guardX = rootX + facing * 5;
  g.moveTo(guardX, rootY - 4);
  g.lineTo(guardX + facing * 2, rootY);
  g.lineTo(guardX, rootY + 4);
  g.stroke({ color: PALETTE.fighterOutline, width: 2 });
}
