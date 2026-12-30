// The Foundry-specific geometry and crossing checks: two dividing walls split
// the floor into three pockets, and each crossing ledge must sit above its
// wall's top so a fighter can jump onto the ledge and walk across without
// being stopped at the wall face. Runs alongside the generic checks in
// arenas.test.ts and spawn-clearance.test.ts.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { THE_FOUNDRY_ARENA } from '../src/arenas/the-foundry/data.ts';
import { ALL_CHARACTERS } from '../src/characters.ts';
import { PLACEHOLDER_CHARACTER } from '../src/characters/placeholder/data.ts';
import { Sim } from '../../sim/src/sim.ts';
import { BUTTON_JUMP, makeInputFrame } from '../../sim/src/types.ts';
import * as fx from '../../sim/src/math/fixed.ts';

describe('The Foundry', () => {
  it('is registered with a stable id', async () => {
    const { ALL_ARENAS } = await import('../src/arenas.ts');
    const entry = ALL_ARENAS.find((a) => a.arena === THE_FOUNDRY_ARENA);
    assert.ok(entry, 'The Foundry is not registered in ALL_ARENAS');
    assert.equal(entry!.id, 'the-foundry');
  });

  it('places both crossing ledges strictly above their dividing walls', () => {
    const walls = THE_FOUNDRY_ARENA.walls ?? [];
    assert.equal(walls.length, 2, 'expected two chamber-dividing walls');
    const crossingLedges = THE_FOUNDRY_ARENA.platforms.slice(1, 3);
    assert.equal(crossingLedges.length, 2, 'expected two crossing ledges');
    for (const wall of walls) {
      const ledge = crossingLedges.find(
        (p) => wall.x > p.minX && wall.x < p.maxX,
      );
      assert.ok(ledge, `no crossing ledge spans wall at x=${fx.toFloat(wall.x)}`);
      assert.ok(
        ledge.y > wall.maxY,
        `crossing ledge at y=${fx.toFloat(ledge.y)} must sit above wall maxY=${fx.toFloat(wall.maxY)}`,
      );
    }
  });

  it('every roster fighter can reach the crossing ledges with jump + double jump', () => {
    for (const { id, character } of ALL_CHARACTERS) {
      const sim = new Sim(1, 2, [character, character], THE_FOUNDRY_ARENA);
      let reachedLeftLedge = false;
      for (let t = 0; t < 160; t++) {
        const f0 = makeInputFrame();
        // Hold full first jump (ticks 10..15) then double jump near apex (ticks 26..31).
        if ((t >= 10 && t < 16) || (t >= 26 && t < 32)) {
          f0.buttons = BUTTON_JUMP;
        }
        sim.advance([f0, makeInputFrame()]);
        const p0 = sim.getFighter(0);
        if (p0.grounded && fx.toFloat(p0.posY) === 175) {
          reachedLeftLedge = true;
          break;
        }
      }
      assert.ok(reachedLeftLedge, `${id} could not reach the y=175 crossing ledge via jump + double jump`);
    }
  });

  it('a fighter standing on either crossing ledge can walk past its wall without stopping', () => {
    for (const [startX, dirX, wallX] of [
      [-170, 1, -140],
      [-110, -1, -140],
      [110, 1, 140],
      [170, -1, 140],
    ] as const) {
      const arena = {
        ...THE_FOUNDRY_ARENA,
        spawnPoints: [
          { x: fx.fromInt(startX), y: fx.fromInt(175) },
          { x: fx.fromInt(startX < 0 ? 200 : -200), y: fx.fromInt(0) },
        ],
      };
      const sim = new Sim(1, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena);
      const stickX = fx.fromInt(dirX);
      for (let t = 0; t < 14; t++) {
        sim.advance([makeInputFrame(0, stickX, 0), makeInputFrame()]);
      }
      const fighter = sim.getFighter(0);
      assert.equal(fx.toFloat(fighter.posY), 175, 'fighter should remain standing on the crossing ledge');
      assert.ok(fighter.grounded, 'fighter should still be grounded on the crossing ledge');
      const x = fx.toFloat(fighter.posX);
      assert.ok(
        dirX > 0 ? x > wallX + 10 : x < wallX - 10,
        `expected fighter starting at x=${startX} (dir=${dirX}) to walk past wall x=${wallX}, got x=${x}`,
      );
    }
  });
});
