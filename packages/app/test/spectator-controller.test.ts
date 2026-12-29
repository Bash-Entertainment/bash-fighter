import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resetCameraSmoothing } from '../../render/src/camera.ts';
import { SpectatorController, type SpectatorFrameInput } from '../src/spectator/controller.ts';
import type { MatchAdapter } from '../src/spectator/types.ts';

const frame: SpectatorFrameInput = {
  positions: [{ x: -40, y: 0 }, { x: 10, y: 20 }, { x: 80, y: 30 }, { x: 120, y: 40 }],
  viewWidth: 1280,
  viewHeight: 720,
  arena: { minX: -300, maxX: 300, minY: -100, maxY: 200 },
  dtSeconds: 1 / 60,
};

function setup(initialSurvivors = [0, 1, 2, 3]) {
  let survivors = initialSurvivors;
  const adapter: MatchAdapter = {
    fighterCount: 4,
    update() {},
    status: (index) => ({ eliminated: !survivors.includes(index), eliminationTick: null, placement: null, koCount: 0 }),
    survivorIndices: () => [...survivors],
    liveArenaBounds: () => frame.arena,
    isMatchOver: () => survivors.length <= 1,
  };
  const controller = new SpectatorController(adapter, 0, { centerX: 0, centerY: 0, scale: 2 });
  return { controller, setSurvivors: (next: number[]) => { survivors = next; } };
}

test('activation starts following a survivor other than the local fighter', () => {
  const { controller } = setup();
  assert.equal(controller.isActive, false);
  assert.equal(controller.followedIndex, null);
  controller.activate();
  assert.equal(controller.isActive, true);
  assert.equal(controller.currentMode, 'follow');
  assert.equal(controller.followedIndex, 1);
  controller.cycleNext();
  controller.activate();
  assert.equal(controller.followedIndex, 2, 'repeated activation must not reset the target');
});

test('cycling visits only survivors, excludes the local fighter, and wraps', () => {
  const { controller } = setup([0, 1, 3]);
  controller.activate();
  controller.cycleNext();
  assert.equal(controller.followedIndex, 3);
  controller.cycleNext();
  assert.equal(controller.followedIndex, 1);
  controller.cycleNext();
  assert.equal(controller.followedIndex, 3);
});

test('overview toggles both ways and cycling returns to follow mode', () => {
  const { controller } = setup();
  controller.activate();
  controller.toggleOverview();
  assert.equal(controller.currentMode, 'overview');
  controller.toggleOverview();
  assert.equal(controller.currentMode, 'follow');
  assert.equal(controller.followedIndex, 1);
  controller.toggleOverview();
  controller.cycleNext();
  assert.equal(controller.currentMode, 'follow');
  assert.equal(controller.followedIndex, 2);
});

test('deactivation clears the target and reactivation selects a current survivor', () => {
  const { controller, setSurvivors } = setup();
  controller.activate();
  controller.deactivate();
  assert.equal(controller.isActive, false);
  assert.equal(controller.followedIndex, null);
  setSurvivors([3]);
  controller.activate();
  assert.equal(controller.isActive, true);
  assert.equal(controller.followedIndex, 3);
});

test('update returns finite camera coordinates in follow and overview modes', () => {
  const { controller } = setup();
  controller.activate();
  for (const mode of ['follow', 'overview']) {
    assert.equal(controller.currentMode, mode);
    const view = controller.update(frame);
    assert.ok(Object.values(view).every(Number.isFinite));
    assert.ok(view.scale > 0);
    controller.toggleOverview();
  }
});

test('an eliminated follow target is replaced by another survivor on update', () => {
  const { controller, setSurvivors } = setup();
  controller.activate();
  assert.equal(controller.followedIndex, 1);
  setSurvivors([0, 3]);
  controller.update(frame);
  assert.equal(controller.followedIndex, 3);
});

test('no other survivors leaves no follow target and a finite overview fallback', () => {
  const { controller, setSurvivors } = setup([0]);
  controller.activate();
  assert.equal(controller.followedIndex, null);
  controller.cycleNext();
  assert.equal(controller.followedIndex, null);
  setSurvivors([]);
  const view = controller.update({ ...frame, positions: [] });
  assert.ok(Object.values(view).every(Number.isFinite));
  assert.ok(view.scale > 0);
});

const CROWD = Array.from({ length: 14 }, (_, i) => i);
const crowdAt = (x: number) => CROWD.map((i) => ({ x: x + i * 5, y: 0 }));
const crowdFrame = { ...frame, viewWidth: 1080, arena: { minX: -600, maxX: 600, minY: -200, maxY: 400 } };

function watch(controller: SpectatorController, x: number, fps: number, seconds: number): number {
  let centerX = 0;
  for (let i = 0; i < fps * seconds; i++) {
    centerX = controller.update({ ...crowdFrame, positions: crowdAt(x), dtSeconds: 1 / fps }).centerX;
  }
  return centerX;
}

test('the overview pans at the same speed on a 60 Hz and a 120 Hz screen', () => {
  const pan = (fps: number): number => {
    resetCameraSmoothing();
    const { controller } = setup(CROWD);
    controller.activate();
    controller.toggleOverview();
    watch(controller, -200, fps, 3);
    return watch(controller, 150, fps, 0.25);
  };
  assert.ok(Math.abs(pan(60) - pan(120)) < 10, `60 Hz: ${pan(60)}, 120 Hz: ${pan(120)}`);
});

test('returning to the overview heads for where the fight is now', () => {
  resetCameraSmoothing();
  const { controller } = setup(CROWD);
  controller.activate();
  controller.toggleOverview();
  watch(controller, -200, 60, 3);
  controller.toggleOverview();
  watch(controller, 150, 60, 3);
  controller.toggleOverview();
  const early = watch(controller, 150, 60, 0.5);
  const settled = watch(controller, 150, 60, 5);
  assert.ok(early >= settled - 5, `went back to the old view first: ${early}, settled ${settled}`);
});
