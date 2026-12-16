// Attack reach outline (reach-outline.ts): the outline must be the sim's
// real collision box in world units -- the "100x hitbox scale bug" wiki
// post-mortem is what happens when a drawn box and the collided box drift
// apart -- and it must only ever outline the local slot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  Sim,
  fixed as fx,
  makeBoxCentered,
  makeInputFrame,
  findMove,
  windowAtFrame,
  BUTTON_ATTACK,
  FighterStateId,
  MoveId,
  type FighterSnapshot,
} from '@bash-fighter/sim';
import { PLACEHOLDER_CHARACTER } from '@bash-fighter/content';
import {
  activeHitboxRects,
  localSwing,
  rectToScreen,
  ReachOutline,
  REACH_FADE_MS,
  REACH_HIT_FLASH_MS,
  type LocalSwing,
} from '../src/reach-outline.ts';
import type { RenderFighterState } from '../src/types.ts';

const character = PLACEHOLDER_CHARACTER;

function toRender(f: FighterSnapshot): RenderFighterState {
  return {
    x: fx.toFloat(f.posX),
    y: fx.toFloat(f.posY),
    facing: f.facing,
    state: f.state,
    moveId: f.moveId,
    moveFrame: f.moveFrame,
    percent: f.percent,
    stocks: f.stocks,
    shieldHealth: f.shieldHealth,
    hitstun: f.hitstun,
  };
}

/** Presses attack for fighter 0 and advances until the sim reports its
 * jab hitbox live (the tick Sim.resolveHitsFor collides it). */
function simAtLiveJab(): FighterSnapshot {
  const sim = new Sim(7, 2, [character, character]);
  const neutral = makeInputFrame(0, 0, 0);
  const attack = makeInputFrame(BUTTON_ATTACK, 0, 0);
  for (let tick = 0; tick < 600; tick++) {
    sim.advance([tick % 2 === 0 ? attack : neutral, neutral]);
    const f = sim.getFighter(0);
    if (f.state !== FighterStateId.ATTACK) continue;
    const move = findMove(character, f.moveId as never);
    if (move && windowAtFrame(move, f.moveFrame - 1)?.window.kind === 'active') return f;
  }
  throw new Error('jab never reached its active window');
}

test('outline equals the sim collision box for a live jab frame, in world units', () => {
  const f = simAtLiveJab();
  assert.equal(f.moveId, MoveId.JAB);
  const rects = activeHitboxRects(toRender(f), character);
  assert.equal(rects.length, 1);

  // The box Sim.resolveHitsFor builds for this frame, in fixed point.
  const hb = findMove(character, MoveId.JAB)!.windows[1]!.hitboxes[0]!;
  const offX = f.facing < 0 ? fx.neg(hb.offsetX) : hb.offsetX;
  const simBox = makeBoxCentered(fx.add(f.posX, offX), fx.add(f.posY, hb.offsetY), hb.width, hb.height);
  const r = rects[0]!;
  const eps = 1 / 65536;
  assert.ok(Math.abs(r.minX - fx.toFloat(simBox.minX)) <= eps);
  assert.ok(Math.abs(r.maxX - fx.toFloat(simBox.maxX)) <= eps);
  assert.ok(Math.abs(r.minY - fx.toFloat(simBox.minY)) <= eps);
  assert.ok(Math.abs(r.maxY - fx.toFloat(simBox.maxY)) <= eps);

  // And in plain numbers: Placeholder's jab is a 10x10 box centred 10
  // units ahead and 3 up -- not 0.1 or 1000 units.
  const x = fx.toFloat(f.posX);
  const y = fx.toFloat(f.posY);
  assert.ok(Math.abs(r.maxX - r.minX - 10) <= eps);
  assert.ok(Math.abs(r.maxY - r.minY - 10) <= eps);
  assert.ok(Math.abs((r.minX + r.maxX) / 2 - (x + 10 * f.facing)) <= eps);
  assert.ok(Math.abs((r.minY + r.maxY) / 2 - (y + 3)) <= eps);
});

test('outline mirrors with facing and is empty outside the active window', () => {
  const base = { x: 100, y: 50, state: FighterStateId.ATTACK, moveId: MoveId.JAB } as const;
  const [left] = activeHitboxRects({ ...base, facing: -1, moveFrame: 4 }, character);
  assert.deepEqual(left, { minX: 85, minY: 48, maxX: 95, maxY: 58 });
  // moveFrame 3 resolved frame 2 (startup); 6 resolved frame 5 (endlag).
  assert.deepEqual(activeHitboxRects({ ...base, facing: 1, moveFrame: 3 }, character), []);
  assert.deepEqual(activeHitboxRects({ ...base, facing: 1, moveFrame: 6 }, character), []);
});

test('screen rect is the world box under the camera, so it scales with zoom', () => {
  const rect = { minX: 105, minY: 48, maxX: 115, maxY: 58 };
  for (const scale of [2, 6]) {
    const cam = { centerX: 100, centerY: 50, scale };
    const s = rectToScreen(rect, cam, 800, 600);
    assert.deepEqual(s, { x: 400 + 5 * scale, y: 300 - 8 * scale, width: 10 * scale, height: 10 * scale });
  }
});

function liveJabFighter(x: number): RenderFighterState {
  return {
    x, y: 0, facing: 1, state: FighterStateId.ATTACK, moveId: MoveId.JAB, moveFrame: 4,
    percent: 0, stocks: 3, shieldHealth: 0, hitstun: 0,
  };
}

test('only the local slot is outlined, never other attacking fighters', () => {
  const fighters = [liveJabFighter(0), liveJabFighter(100), liveJabFighter(200)];
  const characters = [character, character, character];
  const swing = localSwing({ fighters, characters, localPlayerIndex: 1 });
  assert.equal(swing?.rects.length, 1);
  assert.equal((swing!.rects[0]!.minX + swing!.rects[0]!.maxX) / 2, 110);

  assert.equal(localSwing({ fighters, characters, localPlayerIndex: undefined }), null, 'spectating');
  const out = [liveJabFighter(0), { ...liveJabFighter(100), eliminated: true }];
  assert.equal(localSwing({ fighters: out, characters, localPlayerIndex: 1 }), null, 'eliminated');
});

const RECTS = [{ minX: 0, minY: 0, maxX: 10, maxY: 10 }];
const live = (moveFrame: number): LocalSwing => ({ moveId: MoveId.JAB, moveFrame, rects: RECTS });
const endlag = (moveFrame: number): LocalSwing => ({ moveId: MoveId.JAB, moveFrame, rects: [] });

test('a whiff shows the outline while live, then fades out within REACH_FADE_MS', () => {
  const o = new ReachOutline();
  o.observe(0, live(4), false);
  assert.deepEqual(o.current(0), { rects: RECTS, hit: false, alpha: 1 });
  o.observe(17, endlag(6), false);
  const fading = o.current(17 + REACH_FADE_MS / 2);
  assert.equal(fading?.hit, false);
  assert.ok(fading && fading.alpha > 0 && fading.alpha < 1);
  assert.equal(o.current(17 + REACH_FADE_MS), null);
});

test('a landed hit flashes instead of fading, timed from when it is first drawn', () => {
  const o = new ReachOutline();
  o.observe(0, live(4), true);
  o.observe(17, endlag(6), false);
  // Hit-pause holds the picture for a while before current() is next called.
  const first = o.current(100);
  assert.deepEqual(first, { rects: RECTS, hit: true, alpha: 1 });
  assert.equal(o.current(100 + REACH_HIT_FLASH_MS - 1)?.hit, true);
  assert.equal(o.current(100 + REACH_HIT_FLASH_MS), null);
});

test('a late-confirmed hit (online) still credits the swing that just ended', () => {
  const o = new ReachOutline();
  o.observe(0, live(4), false);
  o.observe(17, endlag(6), false);
  o.observe(250, endlag(18), true);
  assert.equal(o.current(250)?.hit, true);
});

test('a hit with no recent live swing (e.g. an item) draws nothing', () => {
  const o = new ReachOutline();
  o.observe(0, null, true);
  assert.equal(o.current(0), null);
  o.observe(10, live(4), false);
  o.observe(27, null, false);
  o.observe(2000, null, true);
  assert.equal(o.current(2000), null);
});

test('the next swing starts clean: a hit on the previous swing does not carry over', () => {
  const o = new ReachOutline();
  o.observe(0, live(4), true);
  assert.equal(o.current(0)?.hit, true);
  o.observe(300, null, false);
  o.observe(400, endlag(2), false);
  o.observe(417, live(4), false);
  assert.deepEqual(o.current(417), { rects: RECTS, hit: false, alpha: 1 });
});
