// Measures how much the in-match camera moves during a real 20-bot Timed
// Brawl on every stage: pan speed (screen px/s), zoom rate (|d ln scale|/s)
// and "jerks" (frames panning faster than 1000 px/s). Uses the real
// computeCamera + population-aware framing floor the renderer uses, at the
// desktop canvas size production draws (1080x720). Deterministic.
//
// Run: node --experimental-strip-types scripts/camera-motion-metrics.mjs [seconds]
import { Sim } from '../packages/sim/src/sim.ts';
import { BotController, BotDifficulty, deriveBotSeed } from '../packages/sim/src/ai/bot.ts';
import * as fx from '../packages/sim/src/math/fixed.ts';
import { ALL_ARENAS } from '../packages/content/src/arenas.ts';
import { arenaDataToStageBounds } from '../packages/render/src/arena-adapter.ts';
import { computeCamera, resetCameraSmoothing } from '../packages/render/src/camera.ts';
import { computePopulationAwareFramingFloor } from '../packages/render/src/framing.ts';
import { assignServerCharacters } from './lib/bot-character-assignment.mjs';

const SECONDS = parseInt(process.argv[2] || '60', 10);
const N = 20;
const VW = 1080;
const VH = 720;
const DT = 1000 / 60;
const JERK_PX_S = 1000;

function cameraConfig(stage, livingCount, spanHint) {
  return {
    viewWidth: VW, viewHeight: VH, minScale: 1.6, maxScale: 5.5, paddingWorld: 20,
    arena: computePopulationAwareFramingFloor(stage, VW, VH, livingCount, spanHint),
    clampBounds: { minX: stage.blastMinX, maxX: stage.blastMaxX, minY: stage.blastMinY, maxY: stage.blastMaxY },
  };
}

function pct(sorted, p) { return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]; }

function runStage(entry, seed) {
  const characters = assignServerCharacters(seed, N);
  const sim = new Sim(seed, N, characters, entry.arena, { winCondition: 'timedKO', timeLimitTicks: SECONDS * 60 });
  const bots = Array.from({ length: N }, (_, i) => new BotController(i, BotDifficulty.EASY, deriveBotSeed(seed, i)));
  const stage = arenaDataToStageBounds(entry.arena);
  resetCameraSmoothing();
  let prev = null;
  const pans = [], zooms = [];
  let jerks = 0, frames = 0, groundedOff = 0, localOff = 0;
  for (let t = 0; t < SECONDS * 60; t++) {
    sim.advance(bots.map((b) => b.nextInput(sim)));
    const pos = [];
    for (let i = 0; i < N; i++) {
      const f = sim.getFighter(i);
      const y = fx.toFloat(f.posY);
      if (f.eliminated || y < -10000) continue;
      pos.push({ x: fx.toFloat(f.posX), y, grounded: f.grounded });
    }
    if (pos.length === 0) continue;
    const span = Math.max(...pos.map((p) => p.x)) - Math.min(...pos.map((p) => p.x)) + 40;
    const cfg = cameraConfig(stage, pos.length, span);
    const cam = computeCamera(pos, cfg, DT, pos[0]);
    const off = (p) => Math.abs(p.x - cam.centerX) * cam.scale > VW / 2 || Math.abs(p.y - cam.centerY) * cam.scale > VH / 2;
    frames++;
    if (pos.some((p) => p.grounded && off(p))) groundedOff++;
    const me = sim.getFighter(0);
    if (!me.eliminated && fx.toFloat(me.posY) > -10000 && off({ x: fx.toFloat(me.posX), y: fx.toFloat(me.posY) })) localOff++;
    if (prev) {
      const pan = Math.hypot(cam.centerX - prev.centerX, cam.centerY - prev.centerY) * cam.scale * 60;
      pans.push(pan);
      zooms.push(Math.abs(Math.log(cam.scale / prev.scale)) * 60);
      if (pan > JERK_PX_S) jerks++;
    }
    prev = cam;
  }
  pans.sort((a, b) => a - b); zooms.sort((a, b) => a - b);
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  return { stage: entry.id, panMean: mean(pans), panP95: pct(pans, 0.95), panMax: pans[pans.length - 1], zoomMean: mean(zooms), zoomP95: pct(zooms, 0.95), jerksPerMin: jerks / (SECONDS / 60), groundedOffPct: 100 * groundedOff / frames, localOffPct: 100 * localOff / frames };
}

const rows = ALL_ARENAS.map((e, i) => runStage(e, 9100 + i));
console.log('stage              panMean panP95 panMax zoomMean zoomP95 jerks/min groundedOff% localOff%');
for (const r of rows) console.log(`${r.stage.padEnd(18)} ${r.panMean.toFixed(0).padStart(7)} ${r.panP95.toFixed(0).padStart(6)} ${r.panMax.toFixed(0).padStart(6)} ${r.zoomMean.toFixed(3).padStart(8)} ${r.zoomP95.toFixed(3).padStart(7)} ${r.jerksPerMin.toFixed(1).padStart(9)} ${r.groundedOffPct.toFixed(2).padStart(11)} ${r.localOffPct.toFixed(2).padStart(9)}`);
const avg = (k) => rows.reduce((s, r) => s + r[k], 0) / rows.length;
console.log(`${'ALL'.padEnd(18)} ${avg('panMean').toFixed(0).padStart(7)} ${avg('panP95').toFixed(0).padStart(6)} ${avg('panMax').toFixed(0).padStart(6)} ${avg('zoomMean').toFixed(3).padStart(8)} ${avg('zoomP95').toFixed(3).padStart(7)} ${avg('jerksPerMin').toFixed(1).padStart(9)} ${avg('groundedOffPct').toFixed(2).padStart(11)} ${avg('localOffPct').toFixed(2).padStart(9)}`);
