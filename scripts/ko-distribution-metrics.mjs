
// Measures the distribution of knockout credit across seats in headless
// 20-fighter matches at production's actual default bot difficulty (EASY --
// see server/src/match-defaults.ts / PRODUCTION_DEFAULT_BOT_DIFFICULTY_NAME,
// confirmed by reading server/src/match.ts, not assumed) for both
// battleRoyale and timedKO win conditions. Added 2026-09-21 for the
// "framing-and-ko-distribution" measurement task -- MEASUREMENT ONLY, no
// balance/behavior changes.
//
// "KOs per seat" = eliminationEvents credited to that seat as attacker
// with cause 'knockout' (see packages/sim/src/sim.ts EliminationEvent).
//
// Run: node --experimental-strip-types scripts/ko-distribution-metrics.mjs
//
// --by-character (opt-in, #145): per-character KO rates in production Timed
// Brawl instead of the per-seat summary above. 60 seeds x 90 s (5400 ticks,
// server/src/mode-rotation.ts TIMED_BRAWL_TIME_LIMIT_TICKS), 20 bots, same
// production assignment/arena/item path as runMatch. Per character: seats,
// KOs/seat, deaths/seat, and which move landed the hit each KO was credited
// for. Attribution: each tick, for every fighter whose percent rose and whose
// lastHitTick changed, remember the attacker's moveId (the move it is in
// after the tick, or before it if the hit put it in hitstun); a 'knockout'
// elimination credits the victim's last remembered move. Item hits record
// their owner as attacker since #218; they are detected by wrapping the
// match sim's applyItemDamage (measurement only) and labelled "item".
// moveId -1 on a non-item hit is labelled "item/projectile".
//   node --experimental-strip-types scripts/ko-distribution-metrics.mjs --by-character [--difficulty EASY|MEDIUM|HARD]
import { BotController, BotDifficulty, deriveBotSeed } from '../packages/sim/src/ai/bot.ts';
import { MoveId } from '../packages/sim/src/moves/types.ts';
import { assignServerCharacters } from './lib/bot-character-assignment.mjs';
import { createMatchSim, pickArenaId } from '../packages/content/src/index.ts';
import { ALL_CHARACTERS } from '../packages/content/src/characters.ts';

const N = 20;
const TICKS_CAP = 10800; // 3 min @ 60hz, matches bot-brawl-metrics.mjs cap
const SEEDS = Array.from({ length: 20 }, (_, i) => 424242 + i * 1000);
const MODES = ['battleRoyale', 'timedKO'];

function runMatch(seed, winCondition) {
  const characters = assignServerCharacters(seed, N);
  // Use createMatchSim (packages/content), not the bare Sim constructor, so this
  // harness gets production's real arena geometry (via pickArenaId, same seed ->
  // same stage the server would choose) and production's item/hazard sets instead
  // of Sim's tiny 2-fighter DEFAULT_ARENA and DEFAULT_ITEM_SET/DEFAULT_HAZARD_CONFIG.
  // Found 2026-09-21: the bare-constructor version crammed 20 fighters onto a
  // 400-unit-wide, 2-spawn-point platform meant for physics unit tests, which
  // inflated timedKO knockout counts roughly 4x versus real production matches.
  const arenaId = pickArenaId(seed);
  const sim = createMatchSim(seed, N, { winCondition }, characters, arenaId);
  // No human seats in this harness, so no protectedIndices set -- matches a bot-only
  // production match; real matches with a human seat pass that seat's slot here too
  // (see server/src/match.ts), which this harness does not model.
  const bots = Array.from({ length: N }, (_, i) => new BotController(i, BotDifficulty.EASY, deriveBotSeed(seed, i)));
  const kos = new Array(N).fill(0);

  for (let t = 0; t < TICKS_CAP; t++) {
    const inputs = bots.map((b) => b.nextInput(sim));
    sim.advance(inputs);
    for (const ev of sim.eliminationEvents) {
      if (ev.cause === 'knockout' && ev.attacker >= 0) kos[ev.attacker]++;
    }
    if (sim.isMatchOver && sim.isMatchOver()) break;
  }
  return kos;
}

function mean(xs) { return xs.reduce((a, b) => a + b, 0) / xs.length; }
function percentile(sortedAsc, p) {
  const idx = Math.min(sortedAsc.length - 1, Math.floor(p * sortedAsc.length));
  return sortedAsc[idx];
}

const argv = process.argv.slice(2);
function runSeatSummary() {
  for (const mode of MODES) {
    const topSeatKOs = [];
    const top2Shares = [];
    const lowKOSeatsCounts = [];
    for (const seed of SEEDS) {
      const kos = runMatch(seed, mode);
      const sorted = [...kos].sort((a, b) => b - a);
      const total = sorted.reduce((a, b) => a + b, 0);
      topSeatKOs.push(sorted[0]);
      top2Shares.push(total > 0 ? (sorted[0] + sorted[1]) / total : 0);
      lowKOSeatsCounts.push(kos.filter((k) => k <= 1).length);
    }
    const topSeatSorted = [...topSeatKOs].sort((a, b) => a - b);
    console.log(JSON.stringify({
      mode,
      seeds: SEEDS,
      matches: SEEDS.length,
      topSeatKOs_mean: Number(mean(topSeatKOs).toFixed(2)),
      topSeatKOs_p90: percentile(topSeatSorted, 0.9),
      top2SeatShareOfKOs_mean: Number((mean(top2Shares) * 100).toFixed(1)) + '%',
      seatsWith0or1KOs_mean: Number(mean(lowKOSeatsCounts).toFixed(2)),
    }, null, 2));
  }
}

// -- --by-character (#145) ---------------------------------------------------

const BY_CHARACTER_SEEDS = Array.from({ length: 60 }, (_, i) => 424242 + i * 1000);
const TIMED_BRAWL_TICKS = 60 * 60 * 1.5; // server/src/mode-rotation.ts TIMED_BRAWL_TIME_LIMIT_TICKS
const MOVE_NAMES = new Map(Object.entries(MoveId).map(([name, id]) => [id, name]));

function moveLabel(moveId) {
  return moveId < 0 ? 'item/projectile' : (MOVE_NAMES.get(moveId) ?? `move${moveId}`);
}

function runByCharacter() {
  const flag = argv.indexOf('--difficulty');
  const difficultyName = flag >= 0 ? String(argv[flag + 1]).toUpperCase() : 'EASY';
  if (!(difficultyName in BotDifficulty)) throw new Error(`--difficulty must be one of ${Object.keys(BotDifficulty).join('|')}`);
  const difficulty = BotDifficulty[difficultyName];
  const idOf = new Map(ALL_CHARACTERS.map((c) => [c.character, c.id]));
  const stats = new Map(); // id -> { seats, kos, deaths, byMove: Map }
  const stat = (id) => {
    if (!stats.has(id)) stats.set(id, { seats: 0, kos: 0, deaths: 0, byMove: new Map() });
    return stats.get(id);
  };
  let totalKos = 0;

  for (const seed of BY_CHARACTER_SEEDS) {
    const characters = assignServerCharacters(seed, N);
    const ids = characters.map((c) => idOf.get(c) ?? 'unknown');
    for (const id of ids) stat(id).seats++;
    const sim = createMatchSim(seed, N, { winCondition: 'timedKO', timeLimitTicks: TIMED_BRAWL_TICKS }, characters, pickArenaId(seed));
    const bots = Array.from({ length: N }, (_, i) => new BotController(i, difficulty, deriveBotSeed(seed, i)));

    // Which victims took an item hit this tick (measurement hook, not a sim change).
    const itemHitThisTick = new Uint8Array(N);
    const applyItemDamage = sim.applyItemDamage;
    sim.applyItemDamage = function (attacker, defender, ...rest) {
      itemHitThisTick[defender] = 1;
      return applyItemDamage.call(this, attacker, defender, ...rest);
    };

    const lastMove = new Array(N).fill(null); // victim -> { attacker, label }
    let before = Array.from({ length: N }, (_, i) => sim.getFighter(i));
    for (let t = 0; t < TIMED_BRAWL_TICKS; t++) {
      const inputs = bots.map((b) => b.nextInput(sim));
      itemHitThisTick.fill(0);
      sim.advance(inputs);
      const after = Array.from({ length: N }, (_, i) => sim.getFighter(i));
      for (let v = 0; v < N; v++) {
        const a = after[v], b = before[v];
        if (a.percent > b.percent && a.lastHitTick !== b.lastHitTick && a.lastAttacker >= 0) {
          const atk = a.lastAttacker;
          const moveId = after[atk].moveId >= 0 ? after[atk].moveId : before[atk].moveId;
          lastMove[v] = { attacker: atk, label: itemHitThisTick[v] ? 'item' : moveLabel(moveId) };
        }
      }
      for (const ev of sim.eliminationEvents) {
        stat(ids[ev.fighterIndex]).deaths++;
        if (ev.cause !== 'knockout' || ev.attacker < 0) continue;
        const s = stat(ids[ev.attacker]);
        s.kos++;
        totalKos++;
        const m = lastMove[ev.fighterIndex];
        const label = m && m.attacker === ev.attacker ? m.label : 'unattributed';
        s.byMove.set(label, (s.byMove.get(label) ?? 0) + 1);
      }
      before = after;
      if (sim.isMatchOver && sim.isMatchOver()) break;
    }
  }

  const rows = [...stats.entries()].sort((x, y) => y[1].kos / y[1].seats - x[1].kos / x[1].seats);
  console.log(`--by-character: timedKO, ${BY_CHARACTER_SEEDS.length} seeds x ${TIMED_BRAWL_TICKS / 60} s, ${N} bots, difficulty ${difficultyName}, ${totalKos} KOs`);
  console.log(['character'.padEnd(12), 'seats'.padStart(5), 'KO/seat'.padStart(8), 'deaths/seat'.padStart(12), '  KOs by move'].join(' '));
  for (const [id, s] of rows) {
    const split = [...s.byMove.entries()]
      .sort((x, y) => y[1] - x[1])
      .map(([label, n]) => `${label} ${((100 * n) / s.kos).toFixed(0)}%`)
      .join(', ');
    console.log([
      id.padEnd(12),
      String(s.seats).padStart(5),
      (s.kos / s.seats).toFixed(2).padStart(8),
      (s.deaths / s.seats).toFixed(2).padStart(12),
      '  ' + (split || '-'),
    ].join(' '));
  }
}

if (argv.includes('--by-character')) {
  runByCharacter();
} else {
  runSeatSummary();
}
