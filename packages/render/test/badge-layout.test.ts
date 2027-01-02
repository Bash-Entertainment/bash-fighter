// Who gets a label in the world, and where. A label sits above its own
// fighter, never on any body or another label, and gives way when it cannot.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeMeasureText } from './fake-measure-text.ts';
import { percentStyle } from '../src/badge-style.ts';
import {
  badgePriority,
  computeBadgePlacements,
  computeLocalPointer,
  settleFollowedBadges,
  LOCAL_POINTER_GAP_PX,
  type FollowedBadge,
  type BadgeCandidate,
  type BodyBox,
} from '../src/badge-layout.ts';

// Readability pass 2026-11-27: a CrazyGames review saw labels cut off at
// the screen edges and sitting on top of each other.
const VIEW = { width: 907, height: 510 };

function assertInsideView(box: { left: number; right: number; top: number; bottom: number }, label: string) {
  assert.ok(
    box.left >= 0 && box.top >= 0 && box.right <= VIEW.width && box.bottom <= VIEW.height,
    `"${label}" box ${JSON.stringify(box)} leaves the ${VIEW.width}x${VIEW.height} view`,
  );
}

function boxesOverlap(
  a: { left: number; right: number; top: number; bottom: number },
  b: { left: number; right: number; top: number; bottom: number },
): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

const BODY_HALF_WIDTH_PX = 26;
const BODY_TOP_HEIGHT_PX = 70;

/** A generous body box for fighter `slot` centred at (x, y), matching
 * the shape (roughly 1.3x body width, ~2 head-radii tall) the real
 * renderer builds in render() just before calling layoutBadges. */
function makeBodyBox(slot: number, x: number, y: number): BodyBox {
  return {
    slot,
    left: x - BODY_HALF_WIDTH_PX,
    right: x + BODY_HALF_WIDTH_PX,
    top: y - BODY_TOP_HEIGHT_PX,
    bottom: y,
  };
}

function makeCandidate(slot: number, x: number, y: number, isLocalPlayer = false, percent = 20): BadgeCandidate {
  return { slot, isLocalPlayer, headX: x, headY: y - BODY_TOP_HEIGHT_PX - 3, percent };
}

function assertNoOverlaps(placements: ReturnType<typeof computeBadgePlacements>, bodyBoxes: readonly BodyBox[]) {
  placements.forEach((a, i) => {
    for (const b of placements.slice(i + 1)) {
      assert.equal(boxesOverlap(a.box, b.box), false, `labels of slots ${a.candidate.slot} and ${b.candidate.slot} overlap`);
    }
    // Yours is always drawn; every other label stays off every body.
    if (a.candidate.isLocalPlayer) return;
    for (const body of bodyBoxes) {
      assert.equal(boxesOverlap(a.box, body), false, `slot ${a.candidate.slot}'s label is on slot ${body.slot}'s body`);
    }
  });
}

test('20 fighters spread in a uniform ring: no badge overlaps any body box or badge', () => {
  const n = 20;
  const bodyBoxes: BodyBox[] = [];
  const candidates: BadgeCandidate[] = [];
  const names: string[] = [];
  for (let i = 0; i < n; i++) {
    const angle = (i / n) * Math.PI * 2;
    const x = 640 + Math.cos(angle) * 300;
    const y = 360 + Math.sin(angle) * 200;
    bodyBoxes.push(makeBodyBox(i, x, y));
    candidates.push(makeCandidate(i, x, y));
    names.push(`Fighter${i}`);
  }
  const placements = computeBadgePlacements(candidates, bodyBoxes, names, VIEW, fakeMeasureText);
  assertNoOverlaps(placements, bodyBoxes);
});

test('a tight 20-fighter cluster forces most badges to drop rather than overlap', () => {
  // 20 fighters packed into a tiny area -- realistic for a scrum around
  // a single item drop or a shrinking arena's final safe patch. Body
  // boxes here necessarily overlap each other (bodies really do stand
  // that close in-game); the invariant under test is narrower and still
  // holds: whichever badges DO get placed never overlap a body box or
  // each other.
  const n = 20;
  const bodyBoxes: BodyBox[] = [];
  const candidates: BadgeCandidate[] = [];
  const names: string[] = [];
  for (let i = 0; i < n; i++) {
    const col = i % 5;
    const row = Math.floor(i / 5);
    const x = 600 + col * 15;
    const y = 400 + row * 15;
    bodyBoxes.push(makeBodyBox(i, x, y));
    candidates.push(makeCandidate(i, x, y));
    names.push(`LongFighterName${i}`);
  }
  const placements = computeBadgePlacements(candidates, bodyBoxes, names, VIEW, fakeMeasureText);
  assertNoOverlaps(placements, bodyBoxes);
  // A packed cluster this dense cannot fit 20 labels clear of 20
  // overlapping body boxes -- most must be dropped rather than drawn
  // over someone else. This is the whole point of the greedy algorithm;
  // assert it's actually exercised, not vacuously trivial.
  assert.ok(
    placements.length < n,
    `expected the tight cluster to drop some badges, but all ${placements.length} were placed`,
  );
});

test('fighters pinned along a screen edge: no badge overlaps a body box', () => {
  // Simulates fighters bunched along the left edge of the viewport (a
  // camera-framing edge case), a shape uniform-ring / grid layouts don't
  // cover: badges here can only expand rightward, never left off-screen.
  const n = 12;
  const bodyBoxes: BodyBox[] = [];
  const candidates: BadgeCandidate[] = [];
  const names: string[] = [];
  for (let i = 0; i < n; i++) {
    const x = 20 + (i % 3) * 18;
    const y = 60 + Math.floor(i / 3) * 40;
    bodyBoxes.push(makeBodyBox(i, x, y));
    candidates.push(makeCandidate(i, x, y));
    names.push(`Edge${i}`);
  }
  const placements = computeBadgePlacements(candidates, bodyBoxes, names, VIEW, fakeMeasureText);
  assertNoOverlaps(placements, bodyBoxes);
});

test('the local player badge reads YOU however long their name and however close a neighbour', () => {
  const bodyBoxes: BodyBox[] = [makeBodyBox(0, 400, 300), makeBodyBox(1, 415, 300)];
  const candidates: BadgeCandidate[] = [makeCandidate(0, 400, 300, true), makeCandidate(1, 415, 300, false)];
  const names = ['LocalPlayerVeryLongName', 'B'];
  const placements = computeBadgePlacements(candidates, bodyBoxes, names, VIEW, fakeMeasureText);
  const local = placements.find((p) => p.candidate.isLocalPlayer);
  assert.equal(local?.label, 'YOU');
  assertNoOverlaps(placements, bodyBoxes);
});

// Regression coverage for the local-player pointer (the "which one is
// me" fix): a single constant-pixel-size marker drawn in screen space,
// anchored off the local player's own already-placed badge box rather
// than recomputed independently in world space. Pinned here at the
// source level (computeLocalPointer is pure, no Pixi/DOM) per this
// project's no-jsdom convention -- see fighter-sprite.test.ts and
// index.ts's Renderer.drawLocalPointer for the Pixi-side consumer.
test('computeLocalPointer: sits a fixed gap above the local player\'s own badge box, following its x', () => {
  const bodyBoxes: BodyBox[] = [makeBodyBox(0, 400, 300), makeBodyBox(1, 500, 300)];
  const candidates: BadgeCandidate[] = [makeCandidate(0, 400, 300, true), makeCandidate(1, 500, 300, false)];
  const names = ['Rook', 'Fizz'];
  const placements = computeBadgePlacements(candidates, bodyBoxes, names, VIEW, fakeMeasureText);
  const local = placements.find((p) => p.candidate.isLocalPlayer);
  assert.ok(local);
  const pointer = computeLocalPointer(placements);
  assert.ok(pointer, 'a local-player placement must produce a pointer position');
  assert.equal(pointer!.x, local!.candidate.headX, 'pointer stays horizontally centred on the local player\'s own head');
  assert.equal(
    pointer!.y,
    local!.box.top - LOCAL_POINTER_GAP_PX,
    'pointer sits a fixed gap above the top of the local player\'s own badge box, never inside or touching it',
  );
});

test('computeLocalPointer: returns null when there is no local player (e.g. the attract-mode background match)', () => {
  const bodyBoxes: BodyBox[] = [makeBodyBox(0, 400, 300), makeBodyBox(1, 500, 300)];
  const candidates: BadgeCandidate[] = [makeCandidate(0, 400, 300, false), makeCandidate(1, 500, 300, false)];
  const names = ['Rook', 'Fizz'];
  const placements = computeBadgePlacements(candidates, bodyBoxes, names, VIEW, fakeMeasureText);
  assert.equal(computeLocalPointer(placements), null);
});

// 2026-09-14: measured on production, at least one living fighter was outside
// the frame on 208 of 442 sampled frames -- launched toward a blast zone, or
// briefly beyond the edge while the follow damping caught up. The "this is
// you" pointer went with them and vanished, at precisely the moment a player
// needs it most.
/** Turns the pointer's resting downward tip direction (0, 1) by `angle` the
 *  way index.ts's drawLocalPointer rotates it, and compares it with the
 *  direction from the clamped pointer to the unclamped target point (the
 *  local player's badge top, which tracks their head off-screen). Asserting
 *  the drawn direction, not an expected angle, catches a sign/mirror mistake
 *  in the rotation convention itself. */
function assertPointsAtTarget(targetX: number, targetY: number, p: NonNullable<ReturnType<typeof computeLocalPointer>>) {
  const sin = Math.sin(p.angle);
  const cos = Math.cos(p.angle);
  // Same rotation as drawLocalPointer's rot(0, 1).
  const tipX = -sin;
  const tipY = cos;
  const dx = targetX - p.x;
  const dy = targetY - p.y;
  const len = Math.hypot(dx, dy);
  const dot = (tipX * dx + tipY * dy) / len;
  assert.ok(dot > 0.99, `tip (${tipX.toFixed(2)}, ${tipY.toFixed(2)}) does not point at target offset (${dx}, ${dy})`);
}

test('the local pointer clamps to the view edge and points off-screen', () => {
  const view = { width: 1280, height: 720 };
  const placements = [
    {
      candidate: { headX: 1400, headY: 300, isLocalPlayer: true, digits: 2 },
      box: { top: 280, bottom: 296, left: 1380, right: 1420 },
    },
  ] as unknown as Parameters<typeof computeLocalPointer>[0];
  const p = computeLocalPointer(placements, view);
  assert.ok(p);
  assert.equal(p.offScreen, true);
  assert.ok(p.x <= view.width - 1, 'clamped inside the right edge');
  assert.ok(p.x > view.width - 40, 'clamped to the edge it left by');
  assertPointsAtTarget(1400, 280 - LOCAL_POINTER_GAP_PX, p);
});

test('an off-screen pointer points at the fighter past each edge and corner', () => {
  const view = { width: 1280, height: 720 };
  const cases: { name: string; headX: number; headY: number }[] = [
    { name: 'right edge', headX: 1400, headY: 300 },
    { name: 'left edge', headX: -120, headY: 300 },
    { name: 'top edge', headX: 600, headY: -100 },
    { name: 'bottom edge', headX: 600, headY: 900 },
    { name: 'top-right corner', headX: 1400, headY: -100 },
    { name: 'bottom-left corner', headX: -120, headY: 900 },
  ];
  for (const c of cases) {
    const boxTop = c.headY - 20;
    const placements = [
      {
        candidate: { headX: c.headX, headY: c.headY, isLocalPlayer: true, digits: 2 },
        box: { top: boxTop, bottom: c.headY - 4, left: c.headX - 20, right: c.headX + 20 },
      },
    ] as unknown as Parameters<typeof computeLocalPointer>[0];
    const p = computeLocalPointer(placements, view);
    assert.ok(p, `${c.name}: expected a pointer`);
    assert.equal(p.offScreen, true, `${c.name}: should be flagged off-screen`);
    assertPointsAtTarget(c.headX, boxTop - LOCAL_POINTER_GAP_PX, p);
  }
});

test('an on-screen local pointer is unrotated and not flagged off-screen', () => {
  const placements = [
    {
      candidate: { headX: 600, headY: 300, isLocalPlayer: true, digits: 2 },
      box: { top: 280, bottom: 296, left: 580, right: 620 },
    },
  ] as unknown as Parameters<typeof computeLocalPointer>[0];
  const p = computeLocalPointer(placements, { width: 1280, height: 720 });
  assert.ok(p);
  assert.equal(p.offScreen, false);
  assert.equal(p.angle, 0);
  assert.equal(p.x, 600);
});

test('a name gives way before the percent does', () => {
  const candidates = [makeCandidate(0, 480, 300, false, 60), makeCandidate(1, 520, 300, false, 70)];
  const placements = computeBadgePlacements(candidates, [], ['LongName', 'LongName'], VIEW, fakeMeasureText);
  assertNoOverlaps(placements, []);
  assert.deepEqual(placements.map((p) => p.label), ['60%', '70%']);
  assert.ok(placements.some((p) => p.name === null), 'at least one name should have been left out');
});

test('in a big crowd only humans are named', () => {
  const candidates = Array.from({ length: 12 }, (_, i) => makeCandidate(i, 40 + i * 70, 300));
  const names = candidates.map((c) => (c.slot === 3 ? 'Ann' : 'CPU Rook'));
  const placements = computeBadgePlacements(candidates, [], names, VIEW, fakeMeasureText);
  assert.deepEqual(placements.filter((p) => p.name).map((p) => p.name), ['Ann']);
});

test('label space goes to you, then the fighters beside you, then the crowned leader, then by distance', () => {
  const at = (slot: number, x: number): BadgeCandidate => makeCandidate(slot, x, 300, slot === 0);
  const candidates = [at(5, 900), at(4, 440), at(3, 430), at(2, 420), at(1, 410), at(0, 400)];
  const order = badgePriority(candidates, { crownSlot: 5, shown: new Set() }).map((c) => c.slot);
  assert.deepEqual(order, [0, 1, 2, 3, 5, 4]);
});

test('in a pile-up your label and your nearest rivals survive, and the far side of the pile loses its labels', () => {
  const xs = [400, 440, 480, 484, 488, 492];
  const candidates = xs.map((x, slot) => makeCandidate(slot, x, 300, slot === 0));
  const placed = computeBadgePlacements(candidates, [], undefined, VIEW, fakeMeasureText).map((p) => p.candidate.slot);
  assert.deepEqual(placed.slice(0, 3), [0, 1, 2]);
  assert.ok(placed.length < xs.length, 'something had to give way');
});

test('a label already on screen survives a graze that would keep a new one away', () => {
  const candidates = [makeCandidate(0, 400, 300)];
  const { box } = computeBadgePlacements(candidates, [], undefined, VIEW, fakeMeasureText)[0]!;
  const grazing: BodyBox[] = [{ slot: 1, left: box.right - 5, right: box.right + 60, top: box.top - 60, bottom: box.bottom + 40 }];
  const solve = (shown: Set<number>) =>
    computeBadgePlacements(candidates, grazing, undefined, VIEW, fakeMeasureText, { crownSlot: null, shown }).filter((p) => p.x === 400);
  assert.equal(solve(new Set()).length, 0);
  assert.equal(solve(new Set([0])).length, 1);
});

test('the higher the damage, the bigger and heavier its number', () => {
  const [low, mid, high] = [10, 60, 120].map(percentStyle);
  assert.ok(low!.fontSize < mid!.fontSize && mid!.fontSize < high!.fontSize);
  assert.ok(Number(low!.fontWeight) < Number(mid!.fontWeight) && Number(mid!.fontWeight) < Number(high!.fontWeight));
});

test('a named fighter never shows the "slot number + percent" label; it drops from name+% straight to %', () => {
  // "9 60%" reads as a garbled fragment to a player who has never seen
  // slot numbers. Only a nameless fighter may use number+%.
  let sawPercentOnly = false;
  for (let spacing = 4; spacing <= 120; spacing += 2) {
    const candidates: BadgeCandidate[] = [];
    const names: string[] = [];
    for (let i = 0; i < 20; i++) {
      candidates.push({ ...makeCandidate(i, 100 + i * spacing, 400, false), percent: 30 + i });
      names.push(`Fighter${i}`);
    }
    const placements = computeBadgePlacements(candidates, [], names, VIEW, fakeMeasureText);
    assertNoOverlaps(placements, []);
    for (const p of placements) {
      assert.doesNotMatch(p.label, /^\d+ \d+%$/, `spacing ${spacing}px: slot-number label "${p.label}"`);
      if (/^\d+%$/.test(p.label)) sawPercentOnly = true;
    }
  }
  assert.ok(sawPercentOnly, 'expected crowded badges to fall back to percent-only');
});

test('a packed crowd along every edge of the view: every badge stays inside it and none overlap', () => {
  const candidates: BadgeCandidate[] = [];
  const names: string[] = [];
  for (let i = 0; i < 20; i++) {
    // Five per edge, heads right at the edge, so the name, the stagger
    // rows and the clamp all get pushed against it.
    const edge = i % 4;
    const t = 30 + Math.floor(i / 4) * 12;
    const x = edge === 0 ? 2 : edge === 1 ? VIEW.width - 2 : t * 4;
    const y = edge === 2 ? 2 : edge === 3 ? VIEW.height - 2 : t * 3;
    candidates.push({ slot: i, isLocalPlayer: i === 0, headX: x, headY: y, percent: i * 7 });
    names.push(`FocusPractice${i}`);
  }
  const placements = computeBadgePlacements(candidates, [], names, VIEW, fakeMeasureText);
  assert.ok(placements.length >= 10, `expected most fighters to keep a badge, got ${placements.length}`);
  for (const p of placements) assertInsideView(p.box, p.label);
  assertNoOverlaps(placements, []);
});

test('a fighter whose head is off the view gets no badge', () => {
  const candidates: BadgeCandidate[] = [
    { slot: 0, isLocalPlayer: false, headX: -40, headY: 200, percent: 10 },
    { slot: 1, isLocalPlayer: false, headX: 300, headY: 200, percent: 10 },
  ];
  const placements = computeBadgePlacements(candidates, [], undefined, VIEW, fakeMeasureText);
  assert.deepEqual(
    placements.map((p) => p.candidate.slot),
    [1],
  );
});

test('a long name is shortened with an ellipsis on the world badge', () => {
  const candidates: BadgeCandidate[] = [{ slot: 0, isLocalPlayer: false, headX: 300, headY: 200, percent: 12 }];
  const placements = computeBadgePlacements(candidates, [], ['FocusPractice'], VIEW, fakeMeasureText);
  assert.equal(placements[0]?.name, 'FocusPr…');
  assert.equal(placements[0]?.label, '12%');
});

function followed(left: number, top: number, width = 60): FollowedBadge {
  return { x: left + width / 2, y: top + 16, box: { left, right: left + width, top, bottom: top + 16 }, visible: true };
}

test('settleFollowedBadges pulls badges that drifted past an edge back inside the view', () => {
  const badges = [followed(-12, 100), followed(VIEW.width - 30, 200), followed(400, -5), followed(400, VIEW.height - 4)];
  settleFollowedBadges(badges, VIEW);
  for (const b of badges) {
    assert.equal(b.visible, true);
    assertInsideView(b.box, 'badge');
    assert.equal(b.x, (b.box.left + b.box.right) / 2, 'the draw anchor moves with its box');
  }
});

test('settleFollowedBadges hides a badge that drifted onto an earlier one, and keeps the earlier one', () => {
  const badges = [followed(300, 100), followed(330, 108), followed(500, 100)];
  settleFollowedBadges(badges, VIEW);
  assert.deepEqual(
    badges.map((b) => b.visible),
    [true, false, true],
  );
});

test('settleFollowedBadges: a badge clamped off the edge onto a neighbour is hidden, not drawn over it', () => {
  const badges = [followed(VIEW.width - 60, 100), followed(VIEW.width - 20, 102)];
  settleFollowedBadges(badges, VIEW);
  assert.equal(badges[1]!.visible, false);
  const visible = badges.filter((b) => b.visible);
  for (let i = 0; i < visible.length; i++) {
    for (let j = i + 1; j < visible.length; j++) assert.equal(boxesOverlap(visible[i]!.box, visible[j]!.box), false);
  }
});

test('two local players with explicit localLabel render P1 and P2 and stagger if overlapping', () => {
  const bodyBoxes: BodyBox[] = [makeBodyBox(0, 400, 300), makeBodyBox(1, 410, 300)];
  const candidates: BadgeCandidate[] = [
    { ...makeCandidate(0, 400, 300, true), localLabel: 'P1' },
    { ...makeCandidate(1, 410, 300, true), localLabel: 'P2' },
  ];
  const placements = computeBadgePlacements(candidates, bodyBoxes, ['', ''], VIEW, fakeMeasureText);
  const p1 = placements.find((p) => p.candidate.slot === 0);
  const p2 = placements.find((p) => p.candidate.slot === 1);
  assert.equal(p1?.label, 'P1');
  assert.equal(p2?.label, 'P2');
  assert.equal(boxesOverlap(p1!.box, p2!.box), false);
});

test('a local player without localLabel still renders YOU', () => {
  const bodyBoxes: BodyBox[] = [makeBodyBox(0, 400, 300)];
  const candidates: BadgeCandidate[] = [makeCandidate(0, 400, 300, true)];
  const placements = computeBadgePlacements(candidates, bodyBoxes, ['Alice'], VIEW, fakeMeasureText);
  assert.equal(placements[0]?.label, 'YOU');
});
