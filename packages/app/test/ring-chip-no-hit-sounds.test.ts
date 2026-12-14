// Reproduction against the real Sim for the 2026-12-14 playtester report (20-fighter Timed
// Brawl: "when a player was knocked off the map, a very loud and repetitive sound would play
// continuously"). A fighter launched off the top of the blast rect takes ring chip damage on every tick
// it spends between the soft and hard boundaries. Nobody attacks in this run, so none of that
// percent rise is a hit, and detectFighterEvents must report none at either the local per-tick
// cadence or the online snapshot cadence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim, FighterField, type FighterSnapshot } from '../../sim/src/sim.ts';
import { makeInputFrame } from '../../sim/src/types.ts';
import { fixed as fx } from '@bash-fighter/sim';
import { detectFighterEvents } from '../src/effects-events.ts';

function launchOffTheTop(ticksPerSample: number): { hits: number; ringTicks: number; kos: number } {
  const sim = new Sim(1, 2, undefined, undefined, { winCondition: 'timedKO', timeLimitTicks: 6000 });
  const buf = sim.createStateBuffer();
  sim.saveState(buf);
  const victim = 1 * FighterField.FIELD_COUNT;
  buf[victim + FighterField.POS_Y] = fx.add(sim.getCurrentBlastRect().maxY, fx.fromInt(1)) as number;
  buf[victim + FighterField.VEL_Y] = fx.fromInt(6) as number;
  buf[victim + FighterField.GROUNDED] = 0;
  buf[victim + FighterField.LAST_ATTACKER] = 0;
  sim.loadState(buf);

  const idle = makeInputFrame(0, 0, 0);
  const snap = (): FighterSnapshot[] => [sim.getFighter(0), sim.getFighter(1)];
  let prev = snap();
  let hits = 0;
  let ringTicks = 0;
  let kos = 0;
  for (let t = 1; t <= 300; t++) {
    sim.advance([idle, idle]);
    if (sim.getFighter(1).inRingDanger) ringTicks++;
    if (t % ticksPerSample !== 0) continue;
    const curr = snap();
    const events = detectFighterEvents(prev, curr, 2);
    hits += events.filter((e) => e.type === 'hit').length;
    kos += events.filter((e) => e.type === 'knockout').length;
    prev = curr;
  }
  return { hits, ringTicks, kos };
}

for (const [label, ticksPerSample] of [['local, every tick', 1], ['online, every 3rd tick', 3]] as const) {
  test(`a fighter flying out through the ring zone produces no hit events (${label})`, () => {
    const { hits, ringTicks } = launchOffTheTop(ticksPerSample);
    assert.ok(ringTicks >= 5, `sanity: the flight must spend real time in ring danger (got ${ringTicks} ticks)`);
    assert.equal(hits, 0);
  });
}
