// Regression tests for #329: a simultaneous knockout of the last remaining
// fighters is a draw -- both finalists get placement 2 and nobody gets
// placement 1 (applies to both elimination and stocks matches).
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

describe('Double knockout at match end (#329)', () => {
  it('battleRoyale: two finalists KOed on the same tick both get placement 2 and no winner', () => {
    const sim = new Sim(1, 2, undefined, undefined, {
      winCondition: 'battleRoyale',
      introFreezeTicks: 0,
    });
    dropPastBlastLine(sim, 0);
    dropPastBlastLine(sim, 1);
    sim.advance([NEUTRAL, NEUTRAL]);

    assert.equal(sim.isMatchOver(), true);
    assert.equal(sim.getWinner(), null);
    assert.equal(sim.getFighter(0).eliminated, true);
    assert.equal(sim.getFighter(1).eliminated, true);
    assert.equal(sim.getFighter(0).placement, 2);
    assert.equal(sim.getFighter(1).placement, 2);
  });

  it('stocks: two finalists losing their last stock on the same tick both get placement 2 and no winner', () => {
    const sim = new Sim(2, 2, undefined, undefined, {
      winCondition: 'stocks',
      startingStocks: 1,
      introFreezeTicks: 0,
    });
    dropPastBlastLine(sim, 0);
    dropPastBlastLine(sim, 1);
    sim.advance([NEUTRAL, NEUTRAL]);

    assert.equal(sim.isMatchOver(), true);
    assert.equal(sim.getWinner(), null);
    assert.equal(sim.getFighter(0).eliminated, true);
    assert.equal(sim.getFighter(1).eliminated, true);
    assert.equal(sim.getFighter(0).placement, 2);
    assert.equal(sim.getFighter(1).placement, 2);
  });

  it('multi-fighter match: final two KOed on the same tick both get placement 2 after earlier placements', () => {
    const sim = new Sim(3, 4, undefined, undefined, {
      winCondition: 'battleRoyale',
      introFreezeTicks: 0,
    });
    const inputs = [NEUTRAL, NEUTRAL, NEUTRAL, NEUTRAL];

    dropPastBlastLine(sim, 3);
    sim.advance(inputs);
    assert.equal(sim.getFighter(3).placement, 4);

    dropPastBlastLine(sim, 2);
    sim.advance(inputs);
    assert.equal(sim.getFighter(2).placement, 3);

    dropPastBlastLine(sim, 0);
    dropPastBlastLine(sim, 1);
    sim.advance(inputs);

    assert.equal(sim.isMatchOver(), true);
    assert.equal(sim.getWinner(), null);
    assert.equal(sim.getFighter(0).placement, 2);
    assert.equal(sim.getFighter(1).placement, 2);
    assert.equal(sim.getFighter(2).placement, 3);
    assert.equal(sim.getFighter(3).placement, 4);
  });

  it('normal finish with one survivor is unchanged', () => {
    const sim = new Sim(4, 2, undefined, undefined, {
      winCondition: 'battleRoyale',
      introFreezeTicks: 0,
    });
    dropPastBlastLine(sim, 1);
    sim.advance([NEUTRAL, NEUTRAL]);

    assert.equal(sim.isMatchOver(), true);
    assert.equal(sim.getWinner(), 0);
    assert.equal(sim.getFighter(0).eliminated, false);
    assert.equal(sim.getFighter(1).eliminated, true);
    assert.equal(sim.getFighter(1).placement, 2);
  });
});
