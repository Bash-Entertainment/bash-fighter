// In-match music: a quiet, synthesised 120 BPM loop (bass, drums, sparse
// lead) rendered once into a buffer at first start -- no audio files,
// like the rest of this package. Presentation-only: packages/app starts
// and stops it from match-flow events and never from sim state.

const SAMPLE_RATE = 22000;
const BPM = 120;
const STEPS_PER_BAR = 8; // eighth notes
const BARS = 8;
const STEP_SEC = 60 / BPM / 2;

/** Loop level into the master gain: about half of LOBBY_MUSIC_GAIN
 * (0.28) so the fight's own sounds always sit on top. */
export const MATCH_MUSIC_GAIN = 0.14;
const FADE_IN_SEC = 0.6;
const FADE_OUT_SEC = 0.12;

/** A KO/elimination dips the music by 6 dB for 300 ms; an ordinary hit
 * only by 2 dB for 100 ms. */
export const KO_DUCK = { depth: 0.5, holdSec: 0.3 } as const;
export const HIT_DUCK = { depth: 0.8, holdSec: 0.1 } as const;
const DUCK_ATTACK_TC = 0.02;
const DUCK_RELEASE_TC = 0.12;

// Am - F - C - G, two bars each; bass roots in Hz.
const BASS_ROOTS = [110, 87.31, 130.81, 98];
// Lead notes (Hz, 0 = rest) per bar of the 8-bar loop: A minor pentatonic, sparse.
const LEAD: readonly (readonly number[])[] = [
  [440, 0, 0, 0, 523.25, 0, 0, 0],
  [0, 0, 392, 0, 0, 0, 0, 0],
  [659.25, 0, 0, 0, 0, 0, 587.33, 0],
  [0, 0, 0, 0, 440, 0, 0, 0],
  [440, 0, 0, 0, 523.25, 0, 659.25, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [587.33, 0, 0, 0, 523.25, 0, 0, 0],
  [0, 0, 392, 0, 0, 0, 440, 0],
];

function square(phase: number, duty: number): number {
  return phase - Math.floor(phase) < duty ? 1 : -1;
}

/** Renders the whole loop as mono samples in -1..1. Pure and
 * deterministic (fixed-seed noise), so it can be tested without an
 * AudioContext. Every note and hit decays to silence inside its own
 * step, so the loop seam is clean. */
export function renderMatchMusicLoop(sampleRate: number = SAMPLE_RATE): Float32Array<ArrayBuffer> {
  const stepSamples = Math.round(STEP_SEC * sampleRate);
  const out = new Float32Array(stepSamples * STEPS_PER_BAR * BARS);
  let noiseState = 0x1badf00d;
  const noise = (): number => {
    noiseState = (noiseState * 1103515245 + 12345) & 0x7fffffff;
    return (noiseState / 0x7fffffff) * 2 - 1;
  };
  for (let bar = 0; bar < BARS; bar++) {
    const root = BASS_ROOTS[Math.floor(bar / 2)] as number;
    for (let step = 0; step < STEPS_PER_BAR; step++) {
      const start = (bar * STEPS_PER_BAR + step) * stepSamples;
      const lead = (LEAD[bar] as readonly number[])[step] as number;
      // Beats fall on even steps; the backbeat (snare) on beats 2 and 4.
      const onBeat = step % 2 === 0;
      const snare = step === 2 || step === 6;
      const bassFreq = step % 4 === 3 ? root * 2 : root;
      for (let i = 0; i < stepSamples; i++) {
        const t = i / sampleRate;
        const u = i / stepSamples;
        let v = 0;
        v += 0.3 * square(bassFreq * t, 0.5) * Math.min(1, t * 400) * (1 - 0.5 * u) * (1 - u ** 8);
        if (onBeat && !snare) v += 0.5 * Math.sin(2 * Math.PI * (45 * t + 60 * (1 - Math.exp(-t * 30)) / 30)) * Math.exp(-t * 18);
        if (snare) v += 0.22 * noise() * Math.exp(-t * 22);
        else if (!onBeat) v += 0.08 * noise() * Math.exp(-t * 60);
        if (lead > 0) v += 0.14 * square(lead * t, 0.25) * Math.min(1, t * 300) * Math.exp(-t * 5) * (1 - u ** 6);
        out[start + i] = v;
      }
    }
  }
  return out;
}

type MusicGraph = { source: AudioBufferSourceNode; gain: GainNode };

/** One playing loop at a time. start/stop are idempotent; all sources
 * die on stop, so nothing can keep sounding after a match is torn down. */
export class MatchMusic {
  private buffer: AudioBuffer | null = null;
  private graph: MusicGraph | null = null;
  private duckedUntil = 0;
  private duckDepth = 1;

  private readonly ctx: AudioContext;
  private readonly destination: AudioNode;

  constructor(ctx: AudioContext, destination: AudioNode) {
    this.ctx = ctx;
    this.destination = destination;
  }

  get isPlaying(): boolean {
    return this.graph !== null;
  }

  start(): void {
    if (this.graph) return;
    const ctx = this.ctx;
    if (!this.buffer) {
      const samples = renderMatchMusicLoop();
      this.buffer = ctx.createBuffer(1, samples.length, SAMPLE_RATE);
      this.buffer.copyToChannel(samples, 0);
    }
    const source = ctx.createBufferSource();
    source.buffer = this.buffer;
    source.loop = true;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(MATCH_MUSIC_GAIN, ctx.currentTime + FADE_IN_SEC);
    source.connect(gain);
    gain.connect(this.destination);
    source.start();
    this.graph = { source, gain };
    this.duckedUntil = 0;
    this.duckDepth = 1;
  }

  stop(): void {
    const graph = this.graph;
    if (!graph) return;
    this.graph = null;
    const now = this.ctx.currentTime;
    graph.gain.gain.cancelScheduledValues(now);
    graph.gain.gain.setValueAtTime(graph.gain.gain.value, now);
    graph.gain.gain.linearRampToValueAtTime(0, now + FADE_OUT_SEC);
    graph.source.stop(now + FADE_OUT_SEC + 0.02);
    graph.source.addEventListener('ended', () => graph.gain.disconnect());
  }

  /** Dips the loop to `depth` of its level for `holdSec`, then eases
   * back. A lighter duck never cuts a deeper one short. */
  duck(depth: number, holdSec: number): void {
    const graph = this.graph;
    if (!graph) return;
    const now = this.ctx.currentTime;
    if (now < this.duckedUntil && depth > this.duckDepth) return;
    this.duckedUntil = now + holdSec;
    this.duckDepth = depth;
    const param = graph.gain.gain;
    param.cancelScheduledValues(now);
    param.setTargetAtTime(MATCH_MUSIC_GAIN * depth, now, DUCK_ATTACK_TC);
    param.setTargetAtTime(MATCH_MUSIC_GAIN, now + holdSec, DUCK_RELEASE_TC);
  }
}
