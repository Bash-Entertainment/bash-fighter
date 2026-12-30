// The end screen reads its scores from NetMatch.currentSnapshots(). The local
// prediction runs a round trip ahead of the server, so after the final tick it
// can hold a fall that never happened.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FighterField, Sim } from '@bash-fighter/sim/src/sim.ts';
import { NetMatch } from '../src/net-match.ts';

function ownDeathCount(over: boolean): number {
  const server = new Sim(1, 2);
  const serverState = server.createStateBuffer();
  server.saveState(serverState);
  const predicted = new Sim(1, 2);
  (predicted as unknown as { data: Int32Array }).data[FighterField.DEATH_COUNT] = 1;
  const netMatch = {
    over,
    spectating: false,
    mySlot: 0,
    numFighters: 2,
    localSim: predicted,
    renderSim: new Sim(1, 2),
    snapshotBaseline: { currState: serverState },
  } as unknown as NetMatch;
  return NetMatch.prototype.currentSnapshots.call(netMatch)[0]!.deathCount;
}

test('during the match your own card shows the prediction', () => {
  assert.equal(ownDeathCount(false), 1);
});

test('once the match is over your score is the one the server sent', () => {
  assert.equal(ownDeathCount(true), 0);
});
