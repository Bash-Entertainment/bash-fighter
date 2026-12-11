// Local-fighter prediction-correction harness (2026-12-10).
//
// A player reported "Very glitchy back and forth!" in online play. The client
// predicts only its own fighter and, on every 20Hz snapshot, rebuilds that
// prediction from authoritative state (packages/app/src/prediction-replay.ts).
// Any difference between the old and new prediction used to be drawn as an
// instant jump. This harness measures how big and how frequent those jumps
// are in a real 20-fighter match, and what the render-side smoothing
// (packages/app/src/prediction-smoothing.ts) leaves visible.
//
// It spawns a real match server, connects ONE scripted human-like client
// (19 server bots fill the rest), and pushes every message both ways through
// a simulated link with fixed one-way latency plus uniform jitter (order
// preserved, like TCP). The client mirrors net-match.ts exactly where it
// matters: the same createMatchSim, the same 60Hz fixed-timestep accumulator
// driven by a ~60Hz "rAF", the same SnapshotStreamDecoder,
// resyncLocalTickAfterSnapshot and reconcilePrediction.
//
// Per snapshot it records the correction = |predicted pos just before
// reconcile - predicted pos just after|. Per rendered frame it records the
// non-physical motion of the drawn fighter: how far it moved minus how far
// the sim's own ticks moved it that frame. Unsmoothed, that is exactly the
// correction(s) applied that frame; smoothed, it is the per-frame decay
// step of the visual offset. Both are computed from the same run, so the
// before/after comparison is on identical data.
//
// Usage:
//   node scripts/prediction-correction-metrics.mjs --latency=50 --jitter=15 --seconds=90 --port=8311 [--seed=1] [--json=out.json]
// --latency is one-way ms (RTT = 2x), --jitter is extra uniform 0..N ms per
// message, --seconds is how long the local fighter must be alive and
// recorded in total (it requeues into new matches after elimination).
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import { createMatchSim, resolveCharacterId } from '../packages/content/src/index.ts';
import { BUTTON_ATTACK, BUTTON_JUMP, makeInputFrame, resolveMatchSettings, fixed as fx } from '../packages/sim/src/index.ts';
import { PROTOCOL_VERSION, SnapshotStreamDecoder, encodeInput } from '../packages/net/src/protocol.ts';
import { reconcilePrediction } from '../packages/app/src/prediction-replay.ts';
import { resyncLocalTickAfterSnapshot } from '../packages/app/src/reconnect-resync.ts';
import { CORRECTION_DECAY_TAU_MS, PredictionSmoother, lifeChanged } from '../packages/app/src/prediction-smoothing.ts';
import { SIM_DT_MS } from '../packages/app/src/loop.ts';
import { mulberry32 } from './lib/human-analog-controller.mjs';

const flags = Object.fromEntries(
  process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => {
    const [k, v] = a.slice(2).split('=');
    return [k, v ?? 'true'];
  }),
);
const LATENCY_MS = Number(flags.latency ?? 50);
const JITTER_MS = Number(flags.jitter ?? 0);
const SECONDS = Number(flags.seconds ?? 90);
const PORT = Number(flags.port ?? 8311);
const SEED = Number(flags.seed ?? 1);
/** Decay time constants to compare on the same frames (--taus=33,66,100). */
const TAUS_MS = (flags.taus ?? String(CORRECTION_DECAY_TAU_MS)).split(',').map(Number);
const FRAME_MS = 1000 / 60;
/** Typical desktop camera scale: 1280x720 draws a 36-unit fighter 41-58px
 * tall (fighter-scale.ts), i.e. ~1.1-1.6 px per world unit. */
const PX_PER_UNIT = 1.4;
const THRESHOLDS = { small: 1, medium: 5, large: 20 }; // world units

const rand = mulberry32(SEED);

function startServer() {
  const proc = spawn(process.execPath, [new URL('../server/src/index.ts', import.meta.url).pathname], {
    env: {
      ...process.env,
      PORT: String(PORT),
      MATCH_CAPACITY: '20',
      MATCH_MINIMUM: '1',
      MATCH_BOT_FILL_SECONDS: '0',
      MATCH_COUNTDOWN_SECONDS: '1',
      MATCH_MODE_ROTATION_DISABLED: '1',
      STATS_LOG_PATH: `/tmp/prediction-harness-stats-${PORT}.jsonl`,
      FEEDBACK_LOG_PATH: `/tmp/prediction-harness-feedback-${PORT}.jsonl`,
    },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  proc.stderr.on('data', (d) => process.stderr.write(`[server] ${d}`));
  return proc;
}

async function waitForHealth() {
  const deadline = Date.now() + 60000;
  for (;;) {
    try {
      await fetch(`http://localhost:${PORT}/api/health`);
      return;
    } catch {
      if (Date.now() > deadline) throw new Error('server did not come up');
      await new Promise((r) => setTimeout(r, 150));
    }
  }
}

/** One direction of a simulated link: fixed latency + uniform jitter, never
 * reordering (a late message holds back the ones behind it, as TCP does). */
function delayedPipe(deliver) {
  let lastAt = 0;
  return (payload) => {
    const at = Math.max(performance.now() + LATENCY_MS + rand() * JITTER_MS, lastAt);
    lastAt = at;
    const wait = at - performance.now();
    if (wait <= 0.5) deliver(payload);
    else setTimeout(() => deliver(payload), wait);
  };
}

/** Human-like input: re-decides every ~10 ticks (reaction time), walks
 * toward the nearest living enemy, hops now and then, attacks when close. */
function makeHumanController(slot) {
  let held = makeInputFrame();
  let wait = 0;
  return (self, others) => {
    if (wait-- > 0) return held;
    wait = 8 + Math.floor(rand() * 6);
    held = makeInputFrame();
    if (rand() < 0.1) return held;
    let target = null;
    let best = Infinity;
    for (let i = 0; i < others.length; i++) {
      const f = others[i];
      if (i === slot || f.eliminated) continue;
      const d = Math.hypot(fx.toFloat(f.posX) - fx.toFloat(self.posX), fx.toFloat(f.posY) - fx.toFloat(self.posY));
      if (d < best) { best = d; target = f; }
    }
    if (target && rand() > 0.25) held.stickX = target.posX > self.posX ? fx.ONE : -fx.ONE;
    else if (rand() < 0.5) held.stickX = rand() < 0.5 ? fx.ONE : -fx.ONE;
    if (rand() < 0.15 || (target && target.posY > self.posY + fx.fromInt(40))) held.buttons |= BUTTON_JUMP;
    if (best < 70 && rand() < 0.6) held.buttons |= BUTTON_ATTACK;
    return held;
  };
}

const pos = (f) => ({ x: fx.toFloat(f.posX), y: fx.toFloat(f.posY) });

const corrections = []; // one per snapshot while alive
const frames = []; // one per rendered frame while alive: { raw, smoothed }
const ackRttMs = [];
let aliveMs = 0;
let matches = 0;

/** Plays one match until the local fighter is eliminated or the match ends.
 * Resolves when done. */
function playOneMatch() {
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://localhost:${PORT}/socket`);
    ws.binaryType = 'nodebuffer';
    const toServer = delayedPipe((p) => ws.readyState === WebSocket.OPEN && ws.send(p));
    let slot = -1;
    let localSim = null;
    let renderSim = null;
    let numFighters = 0;
    let localTick = 0;
    const history = new Map();
    const sentAt = new Map();
    const decoder = new SnapshotStreamDecoder();
    const smoothers = TAUS_MS.map((tau) => new PredictionSmoother(tau));
    let controller = null;
    let alive = false;
    let lastQueueOffset = null;
    let lastLife = null;
    // Per-frame accumulators (reset each rendered frame).
    let physX = 0, physY = 0, corrX = 0, corrY = 0;
    let lastRaw = null, lastSmoothed = null; // lastSmoothed: one point per tau
    let frameTimer = null;
    let accumulator = 0;
    let lastFrameAt = null;
    let nextFrameAt = 0;
    let done = false;

    const finish = () => {
      if (done) return;
      done = true;
      if (frameTimer) clearTimeout(frameTimer);
      try { ws.close(); } catch { /* already closing */ }
      resolve();
    };

    const tick = () => {
      localTick++;
      const inputs = Array.from({ length: numFighters }, () => makeInputFrame());
      const others = [];
      for (let i = 0; i < numFighters; i++) others.push(renderSim.getFighter(i));
      const before = localSim.getFighter(slot);
      const input = controller(before, others);
      inputs[slot] = input;
      history.set(localTick, input);
      sentAt.set(localTick, performance.now());
      toServer(encodeInput({ tick: localTick, buttons: input.buttons, stickX: input.stickX, stickY: input.stickY }));
      localSim.advance(inputs);
      const after = localSim.getFighter(slot);
      physX += fx.toFloat(after.posX) - fx.toFloat(before.posX);
      physY += fx.toFloat(after.posY) - fx.toFloat(before.posY);
    };

    const renderFrame = (dtMs) => {
      const predicted = pos(localSim.getFighter(slot));
      const smoothed = smoothers.map((s) => s.apply(predicted, dtMs));
      if (alive && lastRaw) {
        frames.push({
          raw: Math.hypot(predicted.x - lastRaw.x - physX, predicted.y - lastRaw.y - physY),
          smoothed: smoothed.map((p, i) => Math.hypot(p.x - lastSmoothed[i].x - physX, p.y - lastSmoothed[i].y - physY)),
          drawnOffset: smoothed.map((p) => Math.hypot(p.x - predicted.x, p.y - predicted.y)),
          corrected: corrX !== 0 || corrY !== 0,
        });
        aliveMs += dtMs;
      }
      lastRaw = predicted;
      lastSmoothed = smoothed;
      physX = physY = corrX = corrY = 0;
      if (aliveMs >= SECONDS * 1000) finish();
    };

    // Emulates requestAnimationFrame at 60Hz driving FixedTimestepLoop.
    const frame = () => {
      if (done) return;
      const now = performance.now();
      let dt = lastFrameAt === null ? 0 : now - lastFrameAt;
      lastFrameAt = now;
      if (dt > 250) dt = 250;
      accumulator += dt;
      let ticks = 0;
      while (accumulator >= SIM_DT_MS && ticks < 8) {
        tick();
        accumulator -= SIM_DT_MS;
        ticks++;
      }
      renderFrame(dt);
      nextFrameAt += FRAME_MS;
      frameTimer = setTimeout(frame, Math.max(0, nextFrameAt - performance.now()));
    };

    const onSnapshot = (bytes) => {
      const snap = decoder.decode(bytes);
      if (!snap || !localSim) return;
      renderSim.loadState(snap.state);
      const sent = sentAt.get(snap.ackedInputTick);
      if (sent !== undefined) ackRttMs.push(performance.now() - sent);
      for (const t of sentAt.keys()) if (t <= snap.ackedInputTick) sentAt.delete(t);

      const beforeF = localSim.getFighter(slot);
      const before = pos(beforeF);
      localTick = resyncLocalTickAfterSnapshot(localTick, snap.tick);
      reconcilePrediction(localSim, snap.state, history, snap.ackedInputTick, slot, numFighters);
      const afterF = localSim.getFighter(slot);
      const after = pos(afterF);
      const newLife = lifeChanged(beforeF, afterF) || (lastLife !== null && lifeChanged(lastLife, afterF));
      lastLife = afterF;
      for (const s of smoothers) {
        if (newLife) s.reset();
        else s.onReconcile(before, after);
      }
      corrX += after.x - before.x;
      corrY += after.y - before.y;

      const authF = renderSim.getFighter(slot);
      if (authF.eliminated) {
        alive = false;
        finish();
        return;
      }
      // Server tick minus acked client tick: constant while the server
      // consumes exactly one of our inputs per tick. A change means it
      // repeated a held input (queue starved) or folded two (backlog).
      const queueOffset = snap.tick - snap.ackedInputTick;
      const queueShift = lastQueueOffset !== null && queueOffset !== lastQueueOffset;
      lastQueueOffset = queueOffset;
      if (!alive) return;
      let kind = 'free';
      if (afterF.deathCount !== beforeF.deathCount || afterF.stocks !== beforeF.stocks) kind = 'respawn';
      else if (afterF.percent !== beforeF.percent || afterF.hitstun > 0 || beforeF.hitstun > 0) kind = 'hit';
      corrections.push({
        dist: Math.hypot(after.x - before.x, after.y - before.y),
        kind,
        queueShift,
        replayTicks: history.size,
      });
    };

    const onControl = (msg) => {
      if (msg.t === 'welcome') slot = msg.slot;
      if (msg.t === 'matchStart') {
        numFighters = msg.numFighters;
        slot = msg.slot;
        const settings = resolveMatchSettings(msg.settings ?? {});
        const characters = (msg.characterIds ?? []).map((id) => resolveCharacterId(id));
        localSim = createMatchSim(msg.seed, numFighters, settings, characters, msg.arenaId);
        renderSim = createMatchSim(msg.seed, numFighters, settings, characters, msg.arenaId);
        controller = makeHumanController(slot);
        localTick = 0;
        history.clear();
        matches++;
        alive = true;
        nextFrameAt = performance.now();
        frame();
      }
      if (msg.t === 'eliminated' && msg.slot === slot) { alive = false; finish(); }
      if (msg.t === 'matchEnd') { alive = false; finish(); }
    };

    const fromServer = delayedPipe(({ data, isBinary }) => {
      if (done) return;
      if (isBinary) onSnapshot(new Uint8Array(data));
      else onControl(JSON.parse(data.toString()));
    });
    ws.on('open', () => {
      toServer(JSON.stringify({ t: 'hello', protocolVersion: PROTOCOL_VERSION, name: 'Harness', matchesPlayed: 1 }));
    });
    ws.on('message', (data, isBinary) => fromServer({ data, isBinary }));
    ws.on('close', finish);
    ws.on('error', finish);
  });
}

function quantile(sorted, q) {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

function distStats(values) {
  const s = [...values].sort((a, b) => a - b);
  const share = (t) => (s.length ? s.filter((v) => v > t).length / s.length : 0);
  return {
    n: s.length,
    p50: quantile(s, 0.5),
    p95: quantile(s, 0.95),
    p99: quantile(s, 0.99),
    max: s.length ? s[s.length - 1] : 0,
    overSmall: share(THRESHOLDS.small),
    overMedium: share(THRESHOLDS.medium),
    overLarge: share(THRESHOLDS.large),
  };
}

function summarise() {
  const byKind = {};
  for (const kind of ['free', 'hit', 'respawn']) {
    const rows = corrections.filter((c) => c.kind === kind);
    byKind[kind] = { ...distStats(rows.map((c) => c.dist)), shareOfSnapshots: rows.length / Math.max(1, corrections.length) };
  }
  const freeSteady = corrections.filter((c) => c.kind === 'free' && !c.queueShift).map((c) => c.dist);
  const freeShift = corrections.filter((c) => c.kind === 'free' && c.queueShift).map((c) => c.dist);
  const rtt = [...ackRttMs].sort((a, b) => a - b);
  const replay = corrections.map((c) => c.replayTicks).sort((a, b) => a - b);
  return {
    config: { latencyMsOneWay: LATENCY_MS, jitterMs: JITTER_MS, seconds: SECONDS, seed: SEED, pxPerUnit: PX_PER_UNIT, thresholdsUnits: THRESHOLDS },
    matches,
    aliveSeconds: aliveMs / 1000,
    ackRttMs: { p50: quantile(rtt, 0.5), p95: quantile(rtt, 0.95) },
    replayTicks: { p50: quantile(replay, 0.5), p95: quantile(replay, 0.95) },
    perSnapshotCorrection: distStats(corrections.map((c) => c.dist)),
    byKind,
    freeMovement: {
      steadyQueue: distStats(freeSteady),
      queueShifted: distStats(freeShift),
      queueShiftShareOfFree: freeShift.length / Math.max(1, freeShift.length + freeSteady.length),
    },
    perFrameVisibleSnap: {
      unsmoothed: distStats(frames.map((f) => f.raw)),
      smoothedByTauMs: Object.fromEntries(TAUS_MS.map((tau, i) => [tau, distStats(frames.map((f) => f.smoothed[i]))])),
    },
    // How far the drawn fighter trails its predicted position: the cost of
    // a longer decay.
    drawnOffsetByTauMs: Object.fromEntries(TAUS_MS.map((tau, i) => [tau, distStats(frames.map((f) => f.drawnOffset[i]))])),
  };
}

const server = startServer();
try {
  await waitForHealth();
  while (aliveMs < SECONDS * 1000) await playOneMatch();
  const summary = summarise();
  if (flags.json) writeFileSync(flags.json, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
} finally {
  server.kill();
}
