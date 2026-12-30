// How bots deal with walls (packages/sim/src/ai/wall-climb.ts): over one that
// stands between them and their target, also when a single jump is too low.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.ts';
import { makeInputFrame } from '../src/types.ts';
import { BotController, BotDifficulty, deriveBotSeed } from '../src/ai/bot.ts';
import type { ArenaData } from '../src/arena/types.ts';
import * as fx from '../src/math/fixed.ts';
import { THE_FOUNDRY_ARENA } from '../../content/src/arenas/the-foundry/data.ts';

/** Flat ground with one wall at x = 0, higher than one jump (108) but not two (185). */
const ONE_WALL: ArenaData = {
  ...THE_FOUNDRY_ARENA,
  platforms: [{ minX: fx.fromInt(-400), maxX: fx.fromInt(400), y: 0 }],
  walls: [{ x: 0, minY: 0, maxY: fx.fromInt(150) }],
};

/** True when the bot (seat 0) gets past x = 0 to an opponent who stands still. */
function crosses(arena: ArenaData, botX: number, opponentX: number, difficulty: 0 | 1 | 2): boolean {
  const spawnPoints = [botX, opponentX].map((x) => ({ x: fx.fromInt(x), y: 0 }));
  const sim = new Sim(7, 2, undefined, { ...arena, spawnPoints });
  const bot = new BotController(0, difficulty, deriveBotSeed(7, 0));
  for (let t = 0; t < 600; t++) {
    sim.advance([bot.nextInput(sim), makeInputFrame()]);
    if (sim.getFighter(0).posX * Math.sign(opponentX) > 0) return true;
  }
  return false;
}

describe('bot wall climb', () => {
  for (const [name, difficulty] of Object.entries(BotDifficulty)) {
    it(`${name}: gets over a wall to its target, from either side`, () => {
      assert.ok(crosses(ONE_WALL, -150, 150, difficulty), 'left to right');
      assert.ok(crosses(ONE_WALL, 150, -150, difficulty), 'right to left');
    });
  }
});
