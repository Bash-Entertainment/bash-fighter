// Regression tests for #468: fighters knocked out on the same tick share the
// best place still free among them (slot order must not matter), and the
// sole survivor gets place 1 and comes first in getLeaderboard().
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, FighterField } from '../src/sim.ts';
import { makeInputFrame } from '../src/types.ts';
import * as fx from '../src/math/fixed.ts';

const NEUTRAL = makeInputFrame(0, 0, 0);
const BELOW_BLAST_ZONE_Y = fx.fromInt(-1000);

function dropPastBlastLine(sim: Sim, fighterIndex: number): void {
  const data = (sim as unknown as { data: Int32Array }).data;
  const base = fighterIndex * FighterField.FIELD_COUNT;
  data[base + FighterField.POS_Y] = BELOW_BLAST_ZONE_Y as number;
  data[base + FighterField.GROUNDED] = 0;
}

describe('Same-tick knockout placement (#468)', () => {
  it('battleRoyale: two of the four remaining KOed on the same tick both get placement 3, nobody gets 4', () => {
    const sim = new Sim(10, 5, undefined, undefined, {
      winCondition: 'battleRoyale',
      introFreezeTicks: 0,
    });
    const inputs = Array.from({ length: 5 }, () => NEUTRAL);

    dropPastBlastLine(sim, 0);
    sim.advance(inputs);
    assert.equal(sim.getFighter(0).placement, 5);

    dropPastBlastLine(sim, 1);
    dropPastBlastLine(sim, 2);
    sim.advance(inputs);
    assert.equal(sim.getFighter(1).placement, 3);
    assert.equal(sim.getFighter(2).placement, 3);
    assert.equal(sim.getFighter(3).placement, 0);
    assert.equal(sim.getFighter(4).placement, 0);

    dropPastBlastLine(sim, 3);
    sim.advance(inputs);
    assert.equal(sim.getFighter(3).placement, 2);
    assert.equal(sim.getFighter(4).placement, 1);
  });

  it('swapping the slots of two same-tick knockouts does not change their places', () => {
    function placesFor(lowerSlot: number, higherSlot: number): number[] {
      const sim = new Sim(11, 4, undefined, undefined, {
        winCondition: 'battleRoyale',
        introFreezeTicks: 0,
      });
      const inputs = [NEUTRAL, NEUTRAL, NEUTRAL, NEUTRAL];
      dropPastBlastLine(sim, lowerSlot);
      dropPastBlastLine(sim, higherSlot);
      sim.advance(inputs);
      return [sim.getFighter(lowerSlot).placement, sim.getFighter(higherSlot).placement];
    }
    assert.deepEqual(placesFor(0, 1), [3, 3]);
    assert.deepEqual(placesFor(2, 3), [3, 3]);
    assert.deepEqual(placesFor(0, 3), [3, 3]);
  });

  it('winner gets placement 1 and comes first in getLeaderboard()', () => {
    const sim = new Sim(12, 3, undefined, undefined, {
      winCondition: 'battleRoyale',
      introFreezeTicks: 0,
    });
    const inputs = [NEUTRAL, NEUTRAL, NEUTRAL];
    dropPastBlastLine(sim, 2);
    sim.advance(inputs);
    dropPastBlastLine(sim, 0);
    sim.advance(inputs);

    assert.equal(sim.getWinner(), 1);
    assert.equal(sim.getFighter(1).placement, 1);
    assert.equal(sim.getFighter(0).placement, 2);
    assert.equal(sim.getFighter(2).placement, 3);
    const board = sim.getLeaderboard();
    assert.equal(board[0], 1);
    assert.deepEqual(board.slice(1).sort((a, b) => a - b), [0, 2]);
  });

  it('stocks: two of four losing their last stock on the same tick share placement 3', () => {
    const sim = new Sim(13, 4, undefined, undefined, {
      winCondition: 'stocks',
      startingStocks: 1,
      introFreezeTicks: 0,
    });
    const inputs = [NEUTRAL, NEUTRAL, NEUTRAL, NEUTRAL];
    dropPastBlastLine(sim, 0);
    dropPastBlastLine(sim, 3);
    sim.advance(inputs);
    assert.equal(sim.getFighter(0).placement, 3);
    assert.equal(sim.getFighter(3).placement, 3);
    assert.equal(sim.getFighter(1).placement, 0);
    assert.equal(sim.getFighter(2).placement, 0);
  });
});
