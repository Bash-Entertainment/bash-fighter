// A fighter launched past the stage's outer edge stays out there until it
// drifts back: hitstun ending must not move it.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { FighterField, Sim } from '../src/sim.ts';
import { BUTTON_ATTACK, makeInputFrame, type InputFrame } from '../src/types.ts';
import { BotController, BotDifficulty, deriveBotSeed } from '../src/ai/bot.ts';
import { AirRecovery } from '../src/ai/air-recovery.ts';
import * as fx from '../src/math/fixed.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';
import { BATTLE_ROYALE_20_ARENA } from '../../content/src/arenas/battle-royale-20/data.ts';

const CHARACTERS = [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER];
const IDLE = makeInputFrame();
const EDGE = 480;

/** Seat 0 in the air at (x, y) on the last tick of hitstun. */
function launched(x: number, y: number): Sim {
  const sim = new Sim(1, 2, CHARACTERS, BATTLE_ROYALE_20_ARENA);
  for (let i = 0; i < 60; i++) sim.advance([IDLE, IDLE]);
  const buf = sim.createStateBuffer();
  sim.saveState(buf);
  buf[FighterField.POS_X] = fx.fromInt(x);
  buf[FighterField.POS_Y] = fx.fromInt(y);
  buf[FighterField.VEL_Y] = 0;
  buf[FighterField.GROUNDED] = 0;
  buf[FighterField.HITSTUN] = 1;
  sim.loadState(buf);
  sim.advance([IDLE, IDLE]);
  return sim;
}

function step(sim: Sim, input: InputFrame): number {
  sim.advance([input, IDLE]);
  return fx.toFloat(sim.getFighter(0).posX);
}

describe('Sim: beyond the stage outer edge', () => {
  for (const side of [-1, 1]) {
    const out = side * (EDGE + 60);
    const inward = makeInputFrame(0, -side * fx.ONE);
    const outward = makeInputFrame(0, side * fx.ONE);

    it(`side ${side}: stays where it was launched once hitstun ends`, () => {
      assert.equal(step(launched(out, 40), IDLE), out);
    });

    it(`side ${side}: cannot drift further out`, () => {
      assert.equal(step(launched(out, 40), outward), out);
    });

    it(`side ${side}: drifts back in, and cannot drift out again`, () => {
      const sim = launched(out, 40);
      const nearer = step(sim, inward);
      assert.ok(Math.abs(nearer) < Math.abs(out) && Math.abs(nearer) > EDGE);
      assert.equal(step(sim, outward), nearer);
    });

    it(`side ${side}: an air attack does not move it back either`, () => {
      const sim = launched(out, 40);
      assert.equal(step(sim, makeInputFrame(BUTTON_ATTACK)), out);
      assert.equal(step(sim, outward), out);
    });

    it(`side ${side}: a jump from inside still cannot drift off the edge`, () => {
      const sim = launched(side * (EDGE - 5), 40);
      for (let i = 0; i < 10; i++) step(sim, outward);
      assert.equal(fx.toFloat(sim.getFighter(0).posX), side * EDGE);
    });
  }
});

describe('bot recovery from beyond the outer edge', () => {
  for (const [name, difficulty] of Object.entries(BotDifficulty)) {
    it(`${name}: gets back onto the stage from beside it, above and below`, () => {
      for (const [x, y] of [[-530, 40], [530, 40], [-520, -40], [520, -40]] as const) {
        const spawns = [{ x: fx.fromInt(x), y: fx.fromInt(y) }, { x: 0, y: 0 }];
        const sim = new Sim(7, 2, CHARACTERS, { ...BATTLE_ROYALE_20_ARENA, spawnPoints: spawns });
        const bot = new BotController(0, difficulty, deriveBotSeed(7, 0));
        for (let t = 0; t < 240; t++) sim.advance([bot.nextInput(sim), IDLE]);
        const self = sim.getFighter(0);
        assert.ok(!self.eliminated && self.posY >= 0 && Math.abs(fx.toFloat(self.posX)) <= EDGE,
          `from (${x}, ${y}) ended at (${fx.toFloat(self.posX)}, ${fx.toFloat(self.posY)})`);
      }
    });
  }
});

describe('air recovery beyond the outer edge', () => {
  for (const side of [-1, 1]) {
    for (const [label, stick] of [['neutral', 0], ['outward', side]] as const) {
      it(`side ${side}: steers back when the chosen stick is ${label}`, () => {
        const self = launched(side * (EDGE + 40), 40).getFighter(0);
        const chosen = makeInputFrame(0, stick * fx.ONE);
        const frame = new AirRecovery(0).apply(self, chosen, null, BATTLE_ROYALE_20_ARENA.platforms);
        assert.equal(Math.sign(frame.stickX), -side);
      });
    }
  }
});
