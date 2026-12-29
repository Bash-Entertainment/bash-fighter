// How bots deal with pits (packages/sim/src/ai/air-recovery.ts): back to
// ground when it is in reach, over a gap they can jump, never into one.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.ts';
import { makeInputFrame } from '../src/types.ts';
import { BotController, BotDifficulty, deriveBotSeed } from '../src/ai/bot.ts';
import type { ArenaData } from '../src/arena/types.ts';
import * as fx from '../src/math/fixed.ts';
import { THE_ROOFTOPS_ARENA } from '../../content/src/arenas/the-rooftops/data.ts';

const DIFFICULTIES = Object.entries(BotDifficulty);
const at = (x: number, y: number) => ({ x: fx.fromInt(x), y: fx.fromInt(y) });

/** Plays one bot (seat 0) against an opponent who stands still. */
function playBot(arena: ArenaData, bot: ReturnType<typeof at>, opponent: ReturnType<typeof at>, difficulty: 0 | 1 | 2, ticks: number) {
  const seed = 7;
  const sim = new Sim(seed, 2, undefined, { ...arena, spawnPoints: [bot, opponent] });
  const controller = new BotController(0, difficulty, deriveBotSeed(seed, 0));
  for (let t = 0; t < ticks; t++) sim.advance([controller.nextInput(sim), makeInputFrame()]);
  return sim.getFighter(0);
}

/** Two flat roofs with a gap of the given width around x = 0. */
function twoRoofs(gap: number): ArenaData {
  return {
    ...THE_ROOFTOPS_ARENA,
    platforms: [
      { minX: fx.fromInt(-gap / 2 - 200), maxX: fx.fromInt(-gap / 2), y: 0 },
      { minX: fx.fromInt(gap / 2), maxX: fx.fromInt(gap / 2 + 200), y: 0 },
    ],
  };
}

describe('bot air recovery', () => {
  for (const [name, difficulty] of DIFFICULTIES) {
    it(`${name}: lands when dropped over a gap on The Rooftops`, () => {
      for (const x of [-165, -135, -105, 105, 135, 165]) {
        const bot = playBot(THE_ROOFTOPS_ARENA, at(x, 20), at(0, 0), difficulty, 240);
        assert.ok(!bot.eliminated && bot.posY >= 0, `dropped at x=${x}, ended at y=${fx.toFloat(bot.posY)}`);
      }
    });

    it(`${name}: still dies when launched too deep to get back`, () => {
      assert.ok(playBot(THE_ROOFTOPS_ARENA, at(135, -240), at(0, 0), difficulty, 240).eliminated);
    });

    it(`${name}: stays on its roof when the target is across a gap too wide to jump`, () => {
      const bot = playBot(twoRoofs(500), at(-260, 0), at(260, 0), difficulty, 900);
      assert.ok(!bot.eliminated && bot.posX < 0 && bot.posY >= 0);
    });

    it(`${name}: jumps a gap it can clear to reach its target`, () => {
      const bot = playBot(twoRoofs(90), at(-100, 0), at(150, 0), difficulty, 600);
      assert.ok(!bot.eliminated && bot.posX > 0 && bot.posY >= 0);
    });
  }
});
