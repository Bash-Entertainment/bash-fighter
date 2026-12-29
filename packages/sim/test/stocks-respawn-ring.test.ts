// Stocks: a life lost late in a match must not respawn outside the closed
// ring, where the next boundary check would eliminate the fighter.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FighterField, Sim } from '../src/sim.ts';
import { FighterStateId } from '../src/entities/fighter.ts';
import { computeCurrentBlastRect } from '../src/arena-shrink.ts';
import { makeInputFrame } from '../src/types.ts';
import * as fx from '../src/math/fixed.ts';
import { ALL_ARENAS } from '../../content/src/arenas.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';
import type { ArenaData } from '../src/arena/types.ts';

const N = 20;
const IDLE = Array.from({ length: N }, () => makeInputFrame());

/** Seat 0 falls with the clock and ring at `tick`; `alive` fighters remain in the match. */
function respawnAt(arena: ArenaData, tick: number, alive = 2): Sim {
  const sim = new Sim(1, N, Array(N).fill(PLACEHOLDER_CHARACTER), arena, { winCondition: 'stocks' });
  const buf = sim.createStateBuffer();
  sim.saveState(buf);
  const set = (i: number, field: number, v: number) => { buf[i * FighterField.FIELD_COUNT + field] = v; };
  for (let i = alive; i < N; i++) {
    set(i, FighterField.STATE, FighterStateId.DEAD);
    set(i, FighterField.ELIMINATED, 1);
    set(i, FighterField.STOCKS, 0);
  }
  const ring = computeCurrentBlastRect(arena, tick, alive, N, sim.getMatchSettings());
  const globals = N * FighterField.FIELD_COUNT + N * N + 4;
  buf.set([tick, N - alive, ring.minX, ring.maxX, ring.minY, ring.maxY], globals);
  set(0, FighterField.POS_Y, fx.fromInt(-2000));
  set(0, FighterField.GROUNDED, 0);
  sim.loadState(buf);
  do sim.advance(IDLE); while (sim.getFighter(0).state === FighterStateId.RESPAWN);
  return sim;
}

describe('Stocks: respawn and the closed ring', () => {
  for (const { id, arena } of ALL_ARENAS) {
    it(`${id}: a late respawn lands inside the ring, on solid ground, and survives`, () => {
      for (const seconds of [130, 150, 160, 300]) {
        const sim = respawnAt(arena, seconds * 60);
        const ring = sim.getCurrentBlastRect();
        const me = sim.getFighter(0);
        assert.ok(!me.eliminated, `eliminated on respawn at ${seconds}s`);
        assert.ok(me.posX > ring.minX && me.posX < ring.maxX && me.posY > ring.minY && me.posY < ring.maxY);
        for (let t = 0; t < 60; t++) sim.advance(IDLE);
        const later = sim.getFighter(0);
        assert.ok(!later.eliminated && later.grounded, `not standing a second later at ${seconds}s`);
      }
    });

    it(`${id}: an early respawn uses the seat's usual spawn point`, () => {
      const me = respawnAt(arena, 600, N).getFighter(0);
      assert.equal(me.posX, arena.spawnPoints[0]!.x);
      assert.equal(me.posY, arena.spawnPoints[0]!.y);
    });
  }
});
