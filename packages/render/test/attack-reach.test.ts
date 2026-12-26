// A forward attack must look like it reaches as far as it hits. "Gap" is the
// distance at which the drawn attacker touches a rival's drawn body minus the
// distance at which the hit connects, in world units.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Graphics } from 'pixi.js';
import { ALL_CHARACTERS, ANIMATION_BY_CHARACTER_NAME } from '@bash-fighter/content';
import { FighterStateId, MoveId, findMove, fixed as fx, type CharacterData, type MoveIdValue } from '@bash-fighter/sim';
import { computePose, NEUTRAL_POSE, type Pose } from '../src/fighter-pose.ts';
import { drawSilhouetteForCharacter } from '../src/silhouette-dispatch.ts';

// Lancer's spear is drawn to its own measure.
const FIGHTERS = ALL_CHARACTERS.map((e) => e.character).filter((c) => c.name !== 'Lancer');

/** World x of every point a fighter's silhouette passes through. */
function drawnXs(name: string, facing: 1 | -1, pose: Pose): number[] {
  const points: [number, number][] = [];
  const oval = (x: number, y: number, rx: number, ry = rx) => {
    for (let a = 0; a < 2 * Math.PI; a += 0.1) points.push([x + rx * Math.cos(a), y + ry * Math.sin(a)]);
  };
  const point = (x: number, y: number) => void points.push([x, y]);
  const box = (x: number, y: number, w: number, h: number) => {
    point(x, y);
    point(x + w, y + h);
    point(x + w, y);
    point(x, y + h);
  };
  const calls: Record<string, (...args: never[]) => void> = {
    circle: oval,
    ellipse: oval,
    moveTo: point,
    lineTo: point,
    rect: box,
    roundRect: box,
    poly: (p: number[]) => {
      for (let i = 0; i < p.length; i += 2) point(p[i]!, p[i + 1]!);
    },
    quadraticCurveTo: (_cx: number, _cy: number, x: number, y: number) => point(x, y),
    fill: () => {},
    stroke: () => {},
    closePath: () => {},
  };
  const g: object = new Proxy(calls, {
    get: (target, key: string) => (...args: never[]) => {
      assert.ok(target[key], `the recorder does not measure Graphics.${key}`);
      target[key](...args);
      return g;
    },
  });
  drawSilhouetteForCharacter(g as Graphics, 0x4fc3f7, facing, pose, name);
  const { bodyScaleX, bodyScaleY, bodyLean } = pose;
  return points.map(([x, y]) => x * bodyScaleX * Math.cos(bodyLean) - y * bodyScaleY * Math.sin(bodyLean));
}

function activeFrames(character: CharacterData, moveId: MoveIdValue): number[] {
  const frames: number[] = [];
  let frame = 0;
  for (const w of findMove(character, moveId)!.windows) {
    for (let i = 0; i < w.duration; i++, frame++) if (w.kind === 'active') frames.push(frame);
  }
  return frames;
}

const average = (xs: number[]) => xs.reduce((a, b) => a + b) / xs.length;

test('jab, tilt and special are drawn about as far as they hit, on every active frame', () => {
  // The average rival, seen from behind: how far its drawing and its hurtbox
  // stick out towards the attacker.
  const drawnHalf = average(FIGHTERS.map((c) => -Math.min(...drawnXs(c.name, 1, NEUTRAL_POSE))));
  const hurtHalf = average(FIGHTERS.map((c) => fx.toFloat(c.hurtboxWidth) / 2));

  for (const character of FIGHTERS) {
    for (const moveId of [MoveId.JAB, MoveId.FTILT, MoveId.SPECIAL]) {
      const hit = Math.max(
        ...findMove(character, moveId)!.windows.flatMap((w) => w.hitboxes.map((h) => fx.toFloat(h.offsetX) + fx.toFloat(h.width) / 2)),
      );
      for (const moveFrame of activeFrames(character, moveId)) {
        for (const facing of [1, -1] as const) {
          const pose = computePose({
            state: FighterStateId.ATTACK,
            stateTicks: 0,
            moveId,
            moveFrame,
            hitstun: 0,
            facing,
            character,
            anim: ANIMATION_BY_CHARACTER_NAME[character.name]!,
          });
          const drawn = Math.max(...drawnXs(character.name, facing, pose).map((x) => x * facing));
          const gap = drawn + drawnHalf - (hit + hurtHalf);
          assert.ok(
            gap >= -2 && gap <= 5,
            `${character.name} move ${moveId} frame ${moveFrame} facing ${facing}: gap ${gap.toFixed(1)}`,
          );
        }
      }
    }
  }
});
