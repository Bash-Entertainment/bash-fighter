import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Graphics } from 'pixi.js';
import { ALL_CHARACTERS, PLACEHOLDER_ANIMATION, PLACEHOLDER_CHARACTER } from '@bash-fighter/content';
import { FighterStateId } from '@bash-fighter/sim';
import { setReducedMotion } from '../src/effects.ts';
import { drawEyes, expressionFor, isBlinking, type Expression } from '../src/fighter-face.ts';
import { NEUTRAL_POSE } from '../src/fighter-pose.ts';
import { FighterSprite, type FighterVisualState } from '../src/fighter-sprite.ts';
import { PALETTE } from '../src/palette.ts';
import { drawSilhouetteForCharacter } from '../src/silhouette-dispatch.ts';

const PLAYERS = 20;
const TEN_SECONDS = 600;

test('hitstun outranks attacking, and attacking outranks a blink', () => {
  assert.equal(expressionFor(FighterStateId.ATTACK, 5, true), 'hurt');
  assert.equal(expressionFor(FighterStateId.ATTACK, 0, true), 'attack');
  assert.equal(expressionFor(FighterStateId.IDLE, 0, true), 'blink');
  assert.equal(expressionFor(FighterStateId.IDLE, 0, false), 'normal');
  assert.equal(expressionFor(FighterStateId.RUN, 0, true), 'normal');
});

test('every fighter blinks, but the crowd never blinks together', () => {
  const blinked = new Set<number>();
  let mostAtOnce = 0;
  for (let tick = 0; tick < TEN_SECONDS; tick++) {
    const closed = Array.from({ length: PLAYERS }, (_, i) => i).filter((i) => isBlinking(tick, i));
    closed.forEach((i) => blinked.add(i));
    mostAtOnce = Math.max(mostAtOnce, closed.length);
  }
  assert.equal(blinked.size, PLAYERS);
  assert.ok(mostAtOnce <= PLAYERS / 4, `${mostAtOnce} of ${PLAYERS} blinked at once`);
});

/** A stand-in Graphics that records each call as [method, ...args]. */
function recordCalls(draw: (g: Graphics) => void): unknown[][] {
  const calls: unknown[][] = [];
  const fake: Graphics = new Proxy({} as Graphics, {
    get: (_target, key) => (...args: unknown[]) => {
      calls.push([String(key), ...args]);
      return fake;
    },
  });
  draw(fake);
  return calls;
}

test('pupils sit on the side of the eye the fighter faces', () => {
  const style = { rx: 3, ry: 3, gap: 4, pupil: 1 };
  for (const facing of [1, -1] as const) {
    const calls = recordCalls((g) => drawEyes(g, 0, 0, facing, 'normal', style, 0));
    const eyes = [...new Set(calls.filter(([method]) => method === 'ellipse').map(([, x]) => x as number))];
    const pupils = calls.filter(([method]) => method === 'circle').map(([, x]) => x as number);
    assert.equal(pupils.length, 2);
    pupils.forEach((x, i) => assert.equal(Math.sign(x - (eyes[i] as number)), facing));
  }
});

test('every roster fighter shows a different face for each expression', () => {
  const expressions: Expression[] = ['normal', 'attack', 'hurt', 'blink'];
  for (const { id, character } of ALL_CHARACTERS) {
    const drawings = expressions.map((expression) =>
      JSON.stringify(recordCalls((g) => drawSilhouetteForCharacter(g, 0x4fc3f7, 1, NEUTRAL_POSE, character.name, expression))),
    );
    assert.equal(new Set(drawings).size, expressions.length, `'${id}' reuses a face`);
  }
});

const IDLE: FighterVisualState = {
  facing: 1,
  hitstun: 0,
  shieldActive: false,
  shieldHealthFrac: 1,
  isDead: false,
  state: FighterStateId.IDLE,
  moveId: -1,
  moveFrame: 0,
  character: PLACEHOLDER_CHARACTER,
  anim: PLACEHOLDER_ANIMATION,
};

/** How often an idle fighter's geometry is rebuilt over ten seconds. */
function idleRebuilds(): number {
  const sprite = new FighterSprite(0);
  const figure = sprite.root.children[1];
  const body = figure?.children.at(-1) as Graphics;
  let rebuilds = 0;
  const clear = body.clear.bind(body);
  body.clear = () => {
    rebuilds++;
    return clear();
  };
  for (let tick = 0; tick < TEN_SECONDS; tick++) sprite.draw(IDLE);
  return rebuilds;
}

test('an idle fighter is only redrawn to blink, and not at all under reduced motion', () => {
  const animated = idleRebuilds();
  assert.ok(animated > 1 && animated < 20, `redrawn ${animated} times`);
  setReducedMotion(true);
  try {
    assert.equal(idleRebuilds(), 1);
  } finally {
    setReducedMotion(false);
  }
});

test('a hit changes the drawn colour straight away', () => {
  const sprite = new FighterSprite(0);
  const figure = sprite.root.children[1];
  const body = figure?.children.at(-1) as Graphics;
  const fills = (): number[] =>
    body.context.instructions.flatMap((i) => (i.action === 'fill' ? [i.data.style.color] : []));
  sprite.draw(IDLE);
  assert.ok(!fills().includes(PALETTE.danger));
  sprite.draw({ ...IDLE, hitstun: 10 });
  assert.ok(fills().includes(PALETTE.danger));
});
