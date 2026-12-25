// Damage percent legibility: the label over each fighter and the player's own
// number at the bottom left.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATTLE_ROYALE_20_ARENA } from '@bash-fighter/content';
import { fixed as fx } from '@bash-fighter/sim';
import { computeCamera, resetCameraSmoothing, worldToScreen, type CameraConfig } from '../src/camera.ts';
import { arenaDataToStageBounds } from '../src/arena-adapter.ts';
import { computePopulationAwareFramingFloor } from '../src/framing.ts';
import { BODY_WIDTH, BODY_HEIGHT, HEAD_RADIUS } from '../src/fighter-shape-placeholder.ts';
import { FighterSprite } from '../src/fighter-sprite.ts';
import { percentStyle } from '../src/badge-style.ts';
import { PALETTE } from '../src/palette.ts';
import {
  computeBadgePlacements,
  computeLocalDamageReadout,
  setLocalReadoutBottomInset,
  type BadgeCandidate,
  type BodyBox,
} from '../src/badge-layout.ts';
import { fakeMeasureText } from './fake-measure-text.ts';

const DESKTOP = { width: 1280, height: 720 };
const BODY_HALF_WIDTH_WORLD = BODY_WIDTH * 1.3;
const BODY_TOP_WORLD = BODY_HEIGHT + HEAD_RADIUS * 2;

function boxesOverlap(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number },
): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

function assertNoBadgeOverlap(placements: { box: { left: number; right: number; top: number; bottom: number } }[]): void {
  for (let i = 0; i < placements.length; i++) {
    for (let j = i + 1; j < placements.length; j++) {
      assert.ok(!boxesOverlap(placements[i]!.box, placements[j]!.box), 'two badges overlap');
    }
  }
}

function buildScene(viewWidth: number, viewHeight: number, percents: number[]) {
  resetCameraSmoothing();
  const positions = BATTLE_ROYALE_20_ARENA.spawnPoints.map((p) => ({ x: fx.toFloat(p.x), y: fx.toFloat(p.y) }));
  const stage = arenaDataToStageBounds(BATTLE_ROYALE_20_ARENA);
  const livingCount = positions.length;
  const cfg: CameraConfig = {
    viewWidth,
    viewHeight,
    minScale: 1.6,
    maxScale: 5.5,
    paddingWorld: 20,
    // Same fighterSpanXHint the game passes in production -- see
    // battle-royale-20-spawn-legibility.test.ts's comment on why omitting
    // it under-measures the real zoom.
    arena: computePopulationAwareFramingFloor(
      stage,
      viewWidth,
      viewHeight,
      livingCount,
      Math.max(...positions.map((p) => p.x)) - Math.min(...positions.map((p) => p.x)),
    ),
    clampBounds: { minX: stage.blastMinX, maxX: stage.blastMaxX, minY: stage.blastMinY, maxY: stage.blastMaxY },
  };
  const cam = computeCamera(positions, cfg);
  const halfW = BODY_HALF_WIDTH_WORLD * cam.scale;
  const topH = BODY_TOP_WORLD * cam.scale;

  const bodyBoxes: BodyBox[] = [];
  const candidates: BadgeCandidate[] = [];
  positions.forEach((p, i) => {
    const s = worldToScreen(p.x, p.y, cam, viewWidth, viewHeight);
    bodyBoxes.push({ slot: i, left: s.x - halfW, right: s.x + halfW, top: s.y - topH, bottom: s.y });
    candidates.push({
      slot: i,
      isLocalPlayer: i === 0,
      headX: s.x,
      headY: s.y - FighterSprite.HEAD_TOP_OFFSET_WORLD * cam.scale,
      percent: percents[i] ?? 0,
    });
  });
  return { candidates, bodyBoxes };
}

for (const [label, vw, vh] of [
  ['desktop 1280x720', 1280, 720],
  ['phone 390x844', 390, 844],
] as const) {
  test(`battle-royale-20 damage badges: no badge-vs-badge overlap at match start (${label})`, () => {
    const percents = Array.from({ length: 20 }, (_, i) => (i * 37) % 180);
    const { candidates, bodyBoxes } = buildScene(vw, vh, percents);
    const placements = computeBadgePlacements(candidates, bodyBoxes, undefined, { width: vw, height: vh }, fakeMeasureText);
    assertNoBadgeOverlap(placements);
  });

  test(`battle-royale-20 damage badges: no other fighter's badge sits on any body (${label})`, () => {
    const percents = Array.from({ length: 20 }, (_, i) => (i * 37) % 180);
    const { candidates, bodyBoxes } = buildScene(vw, vh, percents);
    const placements = computeBadgePlacements(candidates, bodyBoxes, undefined, { width: vw, height: vh }, fakeMeasureText);
    for (const p of placements) {
      if (p.candidate.isLocalPlayer) continue;
      assert.ok(!bodyBoxes.some((b) => boxesOverlap(p.box, b)), `slot ${p.candidate.slot}'s badge sits on a body`);
    }
  });

  test(`the fixed-corner local damage readout is shown regardless of in-world badge density (${label})`, () => {
    const readout = computeLocalDamageReadout(63, { width: vw, height: vh });
    assert.ok(readout, 'local damage readout missing');
    assert.equal(readout?.text, '63%');
    assert.ok(readout && readout.x >= 0 && readout.x < vw);
    assert.ok(readout && readout.y > 0 && readout.y <= vh);
  });
}

test('a fighter near the left edge of the canvas is clamped, not hidden off the screen', () => {
  const view = { width: 1280, height: 720 };
  const candidates: BadgeCandidate[] = [{ slot: 0, isLocalPlayer: false, headX: 5, headY: 100, percent: 42 }];
  const placements = computeBadgePlacements(candidates, [], undefined, view, fakeMeasureText);
  assert.equal(placements.length, 1);
  assert.ok(placements[0]!.box.left >= 0, 'badge box left edge sits behind x=0, i.e. off the screen');
});

test("bot names drop the world badge's redundant \"CPU \" prefix", () => {
  const candidates: BadgeCandidate[] = [{ slot: 0, isLocalPlayer: false, headX: 100, headY: 100, percent: 10 }];
  const placements = computeBadgePlacements(candidates, [], ['CPU Kestrel'], DESKTOP, fakeMeasureText);
  assert.equal(placements[0]!.name, 'Kestrel');
});

// Contrast: badges can now sit over any fighter's body colour. index.ts
// pairs a light fill with a dark stroke specifically so one of the two
// always separates from the background underneath. Measured against the
// lightest and darkest entries in PALETTE.playerColors, plus confirmed
// colour-independent (relative luminance only) so grayscale changes
// nothing.
test('badge text (light fill + dark stroke) contrasts against the lightest and darkest fighter body colours', () => {
  function luminance(hex: number): number {
    const r = (hex >> 16) & 255;
    const g = (hex >> 8) & 255;
    const b = hex & 255;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const bodyColors = [...PALETTE.playerColors].sort((a, b) => luminance(a) - luminance(b));
  const darkest = bodyColors[0]!;
  const lightest = bodyColors[bodyColors.length - 1]!;
  const strokeLum = luminance(PALETTE.fighterOutline);
  const MIN_CONTRAST = 60; // out of 255, comfortably perceptible
  const pairs = [0, 50, 100].map((pct) => percentStyle(pct).fill).concat(PALETTE.accent).flatMap((fill) => [darkest, lightest].map((body) => ({ fill, body })));
  for (const { fill, body } of pairs) {
    const fillLum = luminance(fill);
    const bodyLum = luminance(body);
    const fillContrast = Math.abs(fillLum - bodyLum);
    const strokeContrast = Math.abs(strokeLum - bodyLum);
    assert.ok(
      fillContrast >= MIN_CONTRAST || strokeContrast >= MIN_CONTRAST,
      `neither badge fill nor stroke contrasts against body colour 0x${body.toString(16)} (fill diff ${fillContrast.toFixed(1)}, stroke diff ${strokeContrast.toFixed(1)})`,
    );
  }
  // Grayscale check: luminance-only contrast is exactly what filter:
  // grayscale(1) leaves behind (it does not touch relative luminance),
  // so the assertions above already are the grayscale case.
});

// 2026-09-18 part-4: the parent reported the local player's own world
// badge duplicating the exact same percent already guaranteed by the
// fixed corner readout, and being the widest label on screen right in
// the middle of the action for no benefit. The world badge now keeps
// the local player's name (helps find yourself) but never appends a
// percent suffix -- that job belongs to the corner readout alone.
test("the local player's world badge reads YOU, with no percent (the corner readout already covers it)", () => {
  const candidates: BadgeCandidate[] = [
    { slot: 0, isLocalPlayer: true, headX: 200, headY: 200, percent: 87 },
    { slot: 1, isLocalPlayer: false, headX: 500, headY: 500, percent: 42 },
  ];
  const names = ['Sweeper', 'Cinder'];
  const placements = computeBadgePlacements(candidates, [], names, DESKTOP, fakeMeasureText);
  const local = placements.find((p) => p.candidate.isLocalPlayer)!;
  const other = placements.find((p) => !p.candidate.isLocalPlayer)!;
  assert.equal(local.label, 'YOU');
  assert.equal(other.label, '42%');
  assert.equal(other.name, 'Cinder');
});

// Live play once showed labels merged on one row: a label had been moved aside
// in the reserved box but was still drawn at its old anchor.
test('a label that dodged a neighbour is drawn where its box was reserved', () => {
  const candidates: BadgeCandidate[] = [
    { slot: 0, isLocalPlayer: false, headX: 400, headY: 300, percent: 25 },
    { slot: 1, isLocalPlayer: false, headX: 418, headY: 300, percent: 26 },
  ];
  const placements = computeBadgePlacements(candidates, [], undefined, DESKTOP, fakeMeasureText);
  assert.equal(placements.length, 2);
  assert.notEqual(placements[1]!.x, 418, 'the second label had to move');
  for (const p of placements) {
    assert.ok(Math.abs((p.box.left + p.box.right) / 2 - p.x) < 1e-9, 'box and text share a centre');
  }
  assert.equal(placements[0]!.box.bottom - placements[0]!.y, placements[1]!.box.bottom - placements[1]!.y);
});

// 2026-09-19: playing production I counted seven bare slot numerals in the
// arena with no percent sign. A naked "15" reads as a fighter ID, and it is
// no narrower than "15%", so the ladder must never spend its last rung on it
// when the damage figure is known.
test('no badge ever shows a bare slot number when its damage is known', () => {
  const candidates = Array.from({ length: 20 }, (_, i) => ({
    slot: i,
    headX: 300 + (i % 10) * 6,
    headY: 400 + Math.floor(i / 10) * 4,
    percent: 10 + i,
    isLocalPlayer: i === 0,
  }));
  const names = candidates.map((c) => `Fighter${c.slot + 1}`);
  const placements = computeBadgePlacements(
    candidates,
    [],
    names,
    { width: 1280, height: 720 },
    fakeMeasureText,
  );
  assert.ok(placements.length > 0);
  for (const p of placements) {
    if (p.candidate.isLocalPlayer) continue; // the local badge carries no percent by design
    assert.match(p.label, /%/, `badge "${p.label}" has no percent sign`);
  }
});

// 2026-09-19, measured at 256 CSS px: the local damage percent, the biggest
// number on screen, was drawn under the touch movement stick -- i.e. under
// the player's left thumb on a touch device.
test('the local damage readout clears whatever covers the bottom-left corner', () => {
  const view = { width: 390, height: 844 };
  const base = computeLocalDamageReadout(46, view);
  assert.ok(base);
  setLocalReadoutBottomInset(120);
  const lifted = computeLocalDamageReadout(46, view);
  assert.ok(lifted);
  assert.equal(lifted.y, base.y - 120);
  assert.equal(lifted.x, base.x, 'it stays in the same column');
  setLocalReadoutBottomInset(0);
  assert.equal(computeLocalDamageReadout(46, view)?.y, base.y, 'hiding the controls puts it back');
});

// 2026-10-28: on a landscape phone lifting the readout above the stick put it
// mid-arena over the fighters; there it sits beside the stick instead.
test('on a short landscape view the local damage readout moves beside the stick, not up into the arena', () => {
  const view = { width: 844, height: 400 };
  const base = computeLocalDamageReadout(46, view);
  assert.ok(base);
  setLocalReadoutBottomInset(120);
  const beside = computeLocalDamageReadout(46, view);
  setLocalReadoutBottomInset(0);
  assert.ok(beside);
  assert.equal(beside.y, base.y, 'stays on the bottom margin');
  assert.ok(beside.x >= 120, `clear of the stick, x=${beside.x}`);
});
