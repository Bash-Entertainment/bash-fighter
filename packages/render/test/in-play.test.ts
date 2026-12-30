import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FighterStateId, Sim, BotController, BotDifficulty, deriveBotSeed, fixed as fx } from '@bash-fighter/sim';
import { ALL_ARENAS } from '@bash-fighter/content';
import { LocalFollow } from '../src/in-play.ts';
import { assignServerCharacters } from '../../../scripts/lib/bot-character-assignment.mjs';

test('through a real knockout and respawn the camera target never leaves the arena', () => {
  const N = 8;
  const arena = ALL_ARENAS[0]!.arena;
  const sim = new Sim(1, N, assignServerCharacters(1, N), arena, { winCondition: 'timedKO', timeLimitTicks: 3600 });
  const bots = Array.from({ length: N }, (_, i) => new BotController(i, BotDifficulty.EASY, deriveBotSeed(1, i)));
  const follows = bots.map(() => new LocalFollow());
  let waitingTicks = 0;
  for (let t = 0; t < 3000; t++) {
    sim.advance(bots.map((b) => b.nextInput(sim)));
    for (let i = 0; i < N; i++) {
      const f = sim.getFighter(i);
      const target = follows[i]!.target({
        x: fx.toFloat(f.posX),
        y: fx.toFloat(f.posY),
        eliminated: f.eliminated,
        state: f.state,
      });
      if (f.state === FighterStateId.RESPAWN) waitingTicks++;
      assert.ok(target && Math.abs(target.y) < 2000, `tick ${t}, fighter ${i}: ${JSON.stringify(target)}`);
    }
  }
  assert.ok(waitingTicks > 0, 'nobody was knocked out, so this proved nothing');
});

test('an eliminated fighter gives the camera nothing to follow', () => {
  const follow = new LocalFollow();
  follow.target({ x: 1, y: 2, eliminated: false, state: FighterStateId.IDLE });
  assert.equal(follow.target({ x: 0, y: 0, eliminated: true, state: FighterStateId.DEAD }), null);
});

test('after a fall the camera waits for the respawn at floor level, not in the pit', () => {
  const stage = { minY: 0 };
  const follow = new LocalFollow();
  const falling = { x: 420, y: -350, eliminated: false, state: FighterStateId.HITSTUN };
  assert.deepEqual(follow.target(falling, stage), { x: 420, y: -350 });
  const waiting = { x: 0, y: -99999, eliminated: false, state: FighterStateId.RESPAWN };
  assert.deepEqual(follow.target(waiting, stage), { x: 420, y: 0 });
});
