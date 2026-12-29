// A grounded attack keeps some of the fighter's speed instead of stopping it
// dead, but never slides through an opponent or off the platform.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.ts';
import { BUTTON_ATTACK, BUTTON_SHIELD, makeInputFrame, type InputFrame } from '../src/types.ts';
import { FighterStateId } from '../src/entities/fighter.ts';
import * as fx from '../src/math/fixed.ts';
import type { ArenaData } from '../src/arena/types.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';

const IDLE = makeInputFrame();
const RIGHT = makeInputFrame(0, fx.ONE);
const EDGE = 200;

/** Fighter 0 at x = 0; fighter 1 stands idle at `opponentX`. */
function setup(opponentX = -150): Sim {
  const arena: ArenaData = {
    name: 'Slide Floor',
    platforms: [
      { minX: fx.fromInt(-EDGE), maxX: fx.fromInt(EDGE), y: 0 },
      { minX: fx.fromInt(EDGE + 100), maxX: fx.fromInt(EDGE + 200), y: 0 },
    ],
    blastMinX: fx.fromInt(-900),
    blastMaxX: fx.fromInt(900),
    blastMinY: fx.fromInt(-300),
    blastMaxY: fx.fromInt(600),
    spawnPoints: [{ x: 0, y: 0 }, { x: fx.fromInt(opponentX), y: 0 }],
  };
  const sim = new Sim(1, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], arena, { winCondition: 'timedKO' });
  for (let i = 0; i < 30; i++) sim.advance([IDLE, IDLE]);
  return sim;
}

const x = (sim: Sim, i = 0) => fx.toFloat(sim.getFighter(i).posX);

function hold(sim: Sim, input: InputFrame, ticks: number): void {
  for (let i = 0; i < ticks; i++) sim.advance([input, IDLE]);
}

describe('Sim: moving during a grounded attack', () => {
  it('attacking from a run slides on and comes to rest', () => {
    const sim = setup();
    hold(sim, RIGHT, 10);
    const start = x(sim);
    sim.advance([makeInputFrame(BUTTON_ATTACK), IDLE]);
    hold(sim, IDLE, 60);
    const slid = x(sim) - start;
    assert.ok(slid > 8 && slid < 30, `slid ${slid}`);
    const rest = x(sim);
    hold(sim, IDLE, 10);
    assert.equal(x(sim), rest);
  });

  it('attacking from a standstill without a direction stays put', () => {
    const sim = setup();
    sim.advance([makeInputFrame(BUTTON_ATTACK), IDLE]);
    hold(sim, IDLE, 10);
    assert.equal(sim.getFighter(0).posX, 0);
  });

  it('holding a direction and attack advances, slower than running', () => {
    const attacking = setup();
    const running = setup();
    hold(attacking, makeInputFrame(BUTTON_ATTACK, fx.ONE), 30);
    hold(running, RIGHT, 30);
    assert.ok(x(attacking) > 20, `advanced ${x(attacking)}`);
    assert.ok(x(attacking) < x(running) / 2);
  });

  it('stops in front of an opponent instead of passing through', () => {
    const sim = setup(40);
    // The opponent shields, so the hits do not clear it out of the way.
    let blocked = false;
    for (let i = 0; i < 40; i++) {
      sim.advance([makeInputFrame(BUTTON_ATTACK, fx.ONE), makeInputFrame(BUTTON_SHIELD)]);
      assert.ok(x(sim) < x(sim, 1), `passed through at tick ${i}`);
      if (sim.getFighter(1).shieldHealth < fx.fromInt(100)) blocked = true;
    }
    assert.ok(blocked, 'the attack reaches the opponent');
    assert.ok(x(sim) > 20, 'and it did advance');
  });

  it('two fighters running at each other are stopped alike, whatever their slots', () => {
    for (let gap = 16; gap <= 90; gap += 2) {
      const sim = setup(gap);
      const start = x(sim) + x(sim, 1);
      const towards = (buttons: number) => [makeInputFrame(buttons, fx.ONE), makeInputFrame(buttons, fx.neg(fx.ONE))];
      sim.advance(towards(0));
      for (let i = 0; i < 25; i++) sim.advance(towards(BUTTON_ATTACK));
      assert.ok(Math.abs(x(sim) + x(sim, 1) - start) < 0.01, `gap ${gap}: ${x(sim)} and ${x(sim, 1)}`);
    }
  });

  it('never slides off the edge of its platform', () => {
    const sim = setup();
    for (let i = 0; i < 200 && x(sim) < EDGE - 6; i++) sim.advance([RIGHT, IDLE]);
    hold(sim, makeInputFrame(BUTTON_ATTACK, fx.ONE), 12);
    assert.equal(sim.getFighter(0).state, FighterStateId.ATTACK);
    assert.equal(sim.getFighter(0).grounded, true);
    assert.ok(x(sim) <= EDGE);
  });
});
