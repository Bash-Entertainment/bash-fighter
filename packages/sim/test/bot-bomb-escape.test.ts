// Bots walk away from their own armed bomb before it goes off (#316), without
// walking into a pit to do it. Uses the real Bash Bomb and its real blast.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.ts';
import { makeInputFrame, type InputFrame } from '../src/types.ts';
import { BotController, BotDifficulty, deriveBotSeed, type BotDifficultyValue } from '../src/ai/bot.ts';
import type { ArenaData } from '../src/arena/types.ts';
import { ItemTypeId, findItemType } from '../src/items/types.ts';
import * as fx from '../src/math/fixed.ts';
import { BASH_FIGHTER_ITEM_SET } from '../../content/src/items/data.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';

const NEUTRAL = makeInputFrame(0, 0, 0);
const BOMB = findItemType(BASH_FIGHTER_ITEM_SET, ItemTypeId.BOMB)!;
/** Center distance at which the blast box and a fighter's hurtbox just touch. */
const BLAST_REACH = (fx.toFloat(BOMB.hitWidth) + fx.toFloat(PLACEHOLDER_CHARACTER.hurtboxWidth)) / 2;
const HELD = 1;
const ARMED = 3;
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

interface Setup {
  difficulty: BotDifficultyValue;
  seed?: number;
  botX?: number;
  opponentX?: number;
  /** Solid ground as [minX, maxX] pairs, all at y = 0. */
  ground?: [number, number][];
  bomb?: { x: number; fuse: number; state?: number; owner?: number } | null;
}

/** One bot (seat 0) against an opponent (seat 1) who stands still. */
function setup({ difficulty, seed = 1, botX = 0, opponentX = 12, ground = [[-300, 300]], bomb = null }: Setup) {
  const arena: ArenaData = {
    name: 'Bomb Yard',
    platforms: ground.map(([a, b]) => ({ minX: fx.fromInt(a), maxX: fx.fromInt(b), y: 0 })),
    blastMinX: fx.fromInt(-500),
    blastMaxX: fx.fromInt(500),
    blastMinY: fx.fromInt(-200),
    blastMaxY: fx.fromInt(400),
    spawnPoints: [{ x: fx.fromInt(botX), y: 0 }, { x: fx.fromInt(opponentX), y: 0 }],
  };
  const sim = new Sim(seed, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, { winCondition: 'timedKO', itemSpawnIntervalTicks: 1_000_000 }, BASH_FIGHTER_ITEM_SET);
  const bot = new BotController(0, difficulty, deriveBotSeed(seed, 0));
  if (bomb) {
    // Slot 0 of the private item buffer, in sim.ts's ItemField order.
    const { x, fuse, state = ARMED, owner = 0 } = bomb;
    const fields = [1, ItemTypeId.BOMB, fx.fromInt(x), 0, 0, 0, state, state === HELD ? owner : -1, owner, BOMB.despawnTicks, state === ARMED ? fuse : -1];
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    ((sim as any).itemsData as Int32Array).set(fields, 0);
  }
  return { sim, bot };
}

/** Plays until the bomb goes off (or was never there). */
function playUntilBlast(s: Setup) {
  const { sim, bot } = setup(s);
  let lowestY = 0;
  let lastGap = 0;
  for (let t = 0; t < 120 && sim.getItem(0).active; t++) {
    lastGap = Math.abs(fx.toFloat(fx.sub(sim.getFighter(0).posX, sim.getItem(0).posX)));
    sim.advance([bot.nextInput(sim), NEUTRAL]);
    lowestY = Math.min(lowestY, fx.toFloat(sim.getFighter(0).posY));
  }
  assert.equal(sim.getItem(0).active, false, 'test setup: the bomb should have gone off');
  // The opponent never attacks, so the blast is the only thing that can hurt the bot.
  return { hit: sim.getFighter(0).percent > 0, lastGap, lowestY, x: fx.toFloat(sim.getFighter(0).posX) };
}

function framesFor(s: Setup, ticks: number): InputFrame[] {
  const { sim, bot } = setup(s);
  const frames: InputFrame[] = [];
  for (let t = 0; t < ticks; t++) {
    const frame = bot.nextInput(sim);
    frames.push(frame);
    sim.advance([frame, NEUTRAL]);
  }
  return frames;
}

describe('bots walk away from their own armed bomb (#316)', () => {
  it('HARD: gets clear of its own bomb before the fuse ends, with a target still standing on it', () => {
    const runs = SEEDS.map((seed) => playUntilBlast({ difficulty: BotDifficulty.HARD, seed, bomb: { x: 0, fuse: BOMB.fuseTicks } }));
    const clear = runs.filter((r) => !r.hit && r.lastGap >= BLAST_REACH);
    assert.ok(clear.length >= SEEDS.length * 0.9, `only ${clear.length}/${SEEDS.length} got clear of the blast`);
  });

  it('EASY: sometimes gets clear and sometimes does not, the same way every run', () => {
    const play = () => SEEDS.map((seed) => playUntilBlast({ difficulty: BotDifficulty.EASY, seed, bomb: { x: 0, fuse: BOMB.fuseTicks } }).hit);
    const hits = play();
    const hitCount = hits.filter(Boolean).length;
    assert.ok(hitCount >= SEEDS.length * 0.1, `EASY should still get caught sometimes, got ${hitCount}/${SEEDS.length}`);
    assert.ok(hitCount <= SEEDS.length * 0.7, `EASY should often get away, got caught ${hitCount}/${SEEDS.length}`);
    assert.deepEqual(play(), hits);
  });

  for (const [name, difficulty] of Object.entries(BotDifficulty)) {
    it(`${name}: does not fall into a pit when the bomb is on its safe side`, () => {
      for (const ground of [[[-300, 0]], [[-300, 0], [400, 600]]] as [number, number][][]) {
        for (const seed of SEEDS) {
          for (const fuse of [BOMB.fuseTicks, 30, 6]) {
            const r = playUntilBlast({ difficulty, seed, ground, botX: -22, opponentX: -60, bomb: { x: -32, fuse } });
            assert.ok(r.lowestY >= 0 && r.x <= 0, `seed ${seed}, fuse ${fuse}: ended at x=${r.x}, lowest y=${r.lowestY}`);
          }
        }
      }
    });
  }

  it('HARD: with a pit behind it and time left, escapes past the bomb instead of waiting at the ledge', () => {
    const runs = SEEDS.map((seed) => playUntilBlast({ difficulty: BotDifficulty.HARD, seed, ground: [[-300, 0]], botX: -22, opponentX: -30, bomb: { x: -32, fuse: BOMB.fuseTicks } }));
    assert.ok(runs.filter((r) => !r.hit).length >= SEEDS.length * 0.9);
  });

  for (const [name, difficulty] of Object.entries(BotDifficulty)) {
    it(`${name}: ignores a bomb that is unarmed, far away, someone else\'s, or has a long fuse left`, () => {
      const cases: [string, Setup['bomb']][] = [
        ['held by the opponent', { x: 0, fuse: 0, state: HELD, owner: 1 }],
        // Out of walking range for the whole comparison (50 ticks x 4.5 units).
        ['armed far away', { x: 295, fuse: 60 }],
        ['armed by the opponent', { x: 0, fuse: 60, owner: 1 }],
        ['long fuse', { x: 0, fuse: 1000 }],
      ];
      for (const seed of SEEDS.slice(0, 10)) {
        const without = framesFor({ difficulty, seed }, 50);
        for (const [label, bomb] of cases) assert.deepEqual(framesFor({ difficulty, seed, bomb }, 50), without, `${label}, seed ${seed}`);
      }
    });
  }
});
