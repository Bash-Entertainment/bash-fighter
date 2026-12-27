import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ARENA,
  FighterStateId,
  fixed as fx,
  type FighterSnapshot,
  type StateBuffer,
} from '@bash-fighter/sim';
import { PLACEHOLDER_CHARACTER } from '@bash-fighter/content';
import type { RenderFrame } from '@bash-fighter/render';
import { Match } from '../src/match.ts';
import { NetMatch } from '../src/net-match.ts';

function makeFighter(overrides: Partial<FighterSnapshot> = {}): FighterSnapshot {
  return {
    posX: fx.fromFloat(0),
    posY: fx.fromFloat(0),
    facing: 1,
    state: FighterStateId.IDLE,
    moveId: 0,
    moveFrame: 0,
    percent: fx.fromFloat(0),
    stocks: 3,
    shieldHealth: fx.fromFloat(100),
    hitstun: 0,
    eliminated: false,
    inRingDanger: false,
    ...overrides,
  } as FighterSnapshot;
}

function makeFakeSim(snapshotsByState: Map<object, FighterSnapshot[]>) {
  let active = [...snapshotsByState.values()][0] ?? [];
  return {
    loadState(state: object) {
      active = snapshotsByState.get(state) ?? active;
    },
    saveState() {
      return new ArrayBuffer(0);
    },
    getFighter(i: number) {
      return active[i];
    },
    getItem() {
      return { active: false, typeId: 0, posX: 0, posY: 0, state: 0, holder: -1, fuse: 0 };
    },
    getHazard() {
      return { active: false, posX: 0, posY: 0 };
    },
    getTick() {
      return 120;
    },
    getCrownHolder() {
      return -1;
    },
    getCurrentBlastRect() {
      return { minX: -500, maxX: 500, minY: -500, maxY: 500 };
    },
    getArena() {
      return DEFAULT_ARENA;
    },
    getMatchSettings() {
      return {};
    },
  };
}

function withFakeBrowserGlobals<T>(fn: () => T): T {
  const keys = ['window', 'document', 'location', 'sessionStorage', 'localStorage'] as const;
  const saved = new Map<string, PropertyDescriptor | undefined>();
  for (const k of keys) saved.set(k, Object.getOwnPropertyDescriptor(globalThis, k));

  const noop = (): void => {};
  const storage = {
    getItem: () => null,
    setItem: noop,
    removeItem: noop,
    clear: noop,
    key: () => null,
    length: 0,
  };
  const overrides: Record<string, unknown> = {
    window: { addEventListener: noop, removeEventListener: noop, devicePixelRatio: 1 },
    document: { hidden: false, addEventListener: noop, removeEventListener: noop },
    location: { search: '', hostname: 'localhost' },
    sessionStorage: storage,
    localStorage: storage,
  };
  for (const [k, value] of Object.entries(overrides)) {
    Object.defineProperty(globalThis, k, { configurable: true, writable: true, value });
  }
  try {
    return fn();
  } finally {
    for (const k of keys) {
      const desc = saved.get(k);
      if (desc) Object.defineProperty(globalThis, k, desc);
      else delete (globalThis as Record<string, unknown>)[k];
    }
  }
}

test('Match.renderFrame never interpolates a fighter coming out of RESPAWN or DEAD, while still blending active movement', () => {
  withFakeBrowserGlobals(() => {
    for (const priorState of [FighterStateId.RESPAWN, FighterStateId.DEAD] as const) {
      let rendered: RenderFrame | null = null;
      const prevF0 = makeFighter({ state: FighterStateId.IDLE, posX: fx.fromFloat(10), posY: fx.fromFloat(-20) });
      const currF0 = makeFighter({ state: FighterStateId.RUN, posX: fx.fromFloat(30), posY: fx.fromFloat(-40) });
      const prevF1 = makeFighter({ state: priorState, posX: fx.fromFloat(-5000), posY: fx.fromFloat(-5000) });
      const currF1 = makeFighter({ state: FighterStateId.AIRBORNE, posX: fx.fromFloat(120), posY: fx.fromFloat(-60) });

      const match = new Match(
        {} as HTMLElement,
        [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER],
        1,
        {
          transformFrame: (f) => {
            rendered = f;
            return f;
          },
        },
      );

      const m = match as unknown as {
        renderer: { render(f: RenderFrame): void };
        prevSnapshots: FighterSnapshot[];
        currSnapshots: FighterSnapshot[];
        renderFrame(alpha: number): void;
      };
      m.renderer = { render() {} };
      m.prevSnapshots = [prevF0, prevF1];
      m.currSnapshots = [currF0, currF1];
      m.renderFrame(0.5);

      assert.ok(rendered !== null);
      const frame = rendered as RenderFrame;
      assert.ok(frame.fighters[0]!.x > 10 && frame.fighters[0]!.x < 30, `expected blended x in (10, 30), got ${frame.fighters[0]!.x}`);
      assert.ok(frame.fighters[0]!.y > -40 && frame.fighters[0]!.y < -20, `expected blended y in (-40, -20), got ${frame.fighters[0]!.y}`);
      assert.equal(frame.fighters[1]?.x, 120);
      assert.equal(frame.fighters[1]?.y, -60);
    }
  });
});

test('NetMatch.render never interpolates a remote fighter coming out of RESPAWN or DEAD, while still blending active movement', () => {
  withFakeBrowserGlobals(() => {
    for (const priorState of [FighterStateId.RESPAWN, FighterStateId.DEAD] as const) {
      let rendered: RenderFrame | null = null;
      const prevState = {} as StateBuffer;
      const currState = {} as StateBuffer;
      const prevF0 = makeFighter({ state: FighterStateId.IDLE, posX: fx.fromFloat(10), posY: fx.fromFloat(-20) });
      const currF0 = makeFighter({ state: FighterStateId.RUN, posX: fx.fromFloat(30), posY: fx.fromFloat(-40) });
      const prevF1 = makeFighter({ state: priorState, posX: fx.fromFloat(-5000), posY: fx.fromFloat(-5000) });
      const currF1 = makeFighter({ state: FighterStateId.AIRBORNE, posX: fx.fromFloat(120), posY: fx.fromFloat(-60) });

      const fakeSim = makeFakeSim(
        new Map([
          [prevState, [prevF0, prevF1]],
          [currState, [currF0, currF1]],
        ]),
      );

      const netMatch = new NetMatch('ws://localhost:9999', {});
      const nm = netMatch as unknown as {
        localSim: unknown;
        renderSim: unknown;
        numFighters: number;
        spectating: boolean;
        mySlot: number;
        over: boolean;
        snapIntervalMs: number;
        snapshotBaseline: { prevState: StateBuffer | null; currState: StateBuffer | null; atMs: number; tick: number };
        renderer: { render(f: RenderFrame): void };
        render(): void;
      };
      nm.localSim = fakeSim;
      nm.renderSim = fakeSim;
      nm.numFighters = 2;
      nm.spectating = true;
      nm.mySlot = -1;
      nm.over = true;
      nm.snapIntervalMs = 50;
      nm.snapshotBaseline = {
        prevState,
        currState,
        atMs: performance.now() - 25,
        tick: 120,
      };
      nm.renderer = {
        render(f: RenderFrame) {
          rendered = f;
        },
      };
      nm.render();

      assert.ok(rendered !== null);
      const frame = rendered as RenderFrame;
      assert.ok(frame.fighters[0]!.x > 10 && frame.fighters[0]!.x < 30, `expected blended x in (10, 30), got ${frame.fighters[0]!.x}`);
      assert.ok(frame.fighters[0]!.y > -40 && frame.fighters[0]!.y < -20, `expected blended y in (-40, -20), got ${frame.fighters[0]!.y}`);
      assert.equal(frame.fighters[1]?.x, 120);
      assert.equal(frame.fighters[1]?.y, -60);
    }
  });
});
