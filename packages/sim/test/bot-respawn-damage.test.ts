// First-match experiment: bots start and respawn with botRespawnPercent damage,
// humans always at 0. Fighter 0 pummels fighter 1 until fighter 1 loses a stock.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim.ts';
import { FIRST_MATCH_BOT_RESPAWN_DAMAGE_PERCENT, type MatchSettings } from '../src/match-settings.ts';
import { makeInputFrame, BUTTON_ATTACK } from '../src/types.ts';
import * as fx from '../src/math/fixed.ts';
import { PLACEHOLDER_CHARACTER } from '../../content/src/characters/placeholder/data.ts';

const NEUTRAL = makeInputFrame(0, 0, 0);
const FIRST_MATCH_BOT_DAMAGE = fx.fromInt(FIRST_MATCH_BOT_RESPAWN_DAMAGE_PERCENT);

function newSim(settings: Partial<MatchSettings>): Sim {
  return new Sim(5, 2, [PLACEHOLDER_CHARACTER, PLACEHOLDER_CHARACTER], undefined, {
    winCondition: 'stocks', startingStocks: 3, ...settings,
  });
}

/** Fighter 1's percent on the tick it loses its first stock and respawns. */
function percentAfterFirstStockLoss(settings: Partial<MatchSettings>): number {
  const sim = newSim(settings);
  for (let tick = 0; tick < 20000; tick++) {
    const dx = fx.sub(sim.getFighter(1).posX, sim.getFighter(0).posX);
    const facing = dx >= 0 ? 1 : -1;
    const towards = facing > 0 ? fx.ONE : fx.fromInt(-1);
    const attack = fx.abs(dx) <= fx.fromFloat(22);
    sim.advance([makeInputFrame(attack ? BUTTON_ATTACK : 0, towards, 0), NEUTRAL]);
    const victim = sim.getFighter(1);
    if (victim.stocks < 3) return victim.percent;
  }
  throw new Error('fighter 1 never lost a stock');
}

describe('Bot respawn damage (first-match experiment)', () => {
  it('constant is 40%, in fixed point on the sim side', () => {
    assert.equal(FIRST_MATCH_BOT_RESPAWN_DAMAGE_PERCENT, 40);
    assert.equal(fx.toFloat(FIRST_MATCH_BOT_DAMAGE), 40);
  });

  it('a bot starts and respawns at the configured damage', () => {
    const settings = { botSlots: [1], botRespawnPercent: FIRST_MATCH_BOT_DAMAGE };
    assert.equal(newSim(settings).getFighter(1).percent, FIRST_MATCH_BOT_DAMAGE);
    assert.equal(percentAfterFirstStockLoss(settings), FIRST_MATCH_BOT_DAMAGE);
  });

  it('a human starts and respawns at 0 even when bots carry damage', () => {
    const settings = { botSlots: [0], botRespawnPercent: FIRST_MATCH_BOT_DAMAGE };
    assert.equal(newSim(settings).getFighter(1).percent, 0);
    assert.equal(percentAfterFirstStockLoss(settings), 0);
  });

  it('a bot respawns at 0 when the setting is left at its default (non-first match)', () => {
    assert.equal(percentAfterFirstStockLoss({ botSlots: [1] }), 0);
  });

  it('setting botRespawnPercent to 0 disables the feature', () => {
    assert.equal(percentAfterFirstStockLoss({ botSlots: [1], botRespawnPercent: 0 }), 0);
  });
});
