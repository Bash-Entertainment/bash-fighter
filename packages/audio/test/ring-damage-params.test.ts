// #277: a playtester called the out-of-map ring-damage pulse "loud and repetitive". The local
// player's pulse is now a softer triangle wave that starts quieter and fades over a streak to a
// floor. computeRingDamageParams is the pure function AudioManager.playRingDamage plays, so it
// is tested without a real AudioContext (same approach as hit-sound-params.test.ts); the streak
// that feeds it its pulseIndex is tested against a minimal fake Web Audio graph (as in
// voice-limits.test.ts).
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { AudioManager, computeRingDamageParams, RING_DAMAGE_OWN_GAIN_FLOOR } from '../src/index.ts';

/** The cue before #277: a 0.5-gain sawtooth for the local player. */
const OLD_OWN_GAIN = 0.5;

describe('computeRingDamageParams: a softer, fading ring-damage pulse (#277)', () => {
  it('the own first pulse is quieter than before, around 0.25-0.3', () => {
    const p = computeRingDamageParams({ isOwn: true, pulseIndex: 0 });
    assert.ok(p.gain >= 0.25 && p.gain <= 0.3, `own first-pulse gain ${p.gain}`);
    assert.ok(p.gain < OLD_OWN_GAIN);
  });

  it('uses a softer waveform than the old sawtooth, at the same pitch and length', () => {
    for (const isOwn of [true, false]) {
      const p = computeRingDamageParams({ isOwn, pulseIndex: 0 });
      assert.notEqual(p.waveform, 'sawtooth');
      assert.equal(p.freq, 140, 'same pitch, so it still reads as the same warning');
      assert.ok(p.duration > 0.1 && p.duration <= 0.15, `duration ${p.duration}`);
    }
  });

  it('never gets louder over a streak, and never fades below the floor while damage continues', () => {
    assert.ok(RING_DAMAGE_OWN_GAIN_FLOOR > 0);
    let prev = Infinity;
    for (let i = 0; i <= 200; i++) {
      const { gain } = computeRingDamageParams({ isOwn: true, pulseIndex: i });
      assert.ok(gain <= prev, `pulse ${i}: gain ${gain} rose above ${prev}`);
      assert.ok(gain >= RING_DAMAGE_OWN_GAIN_FLOOR, `pulse ${i}: gain ${gain} fell below the floor`);
      prev = gain;
    }
    assert.equal(computeRingDamageParams({ isOwn: true, pulseIndex: 1000 }).gain, RING_DAMAGE_OWN_GAIN_FLOOR);
    assert.ok(
      computeRingDamageParams({ isOwn: true, pulseIndex: 1 }).gain < computeRingDamageParams({ isOwn: true, pulseIndex: 0 }).gain,
      'the repeat actually fades',
    );
  });

  it('another fighter\'s pulse is quieter than the local player\'s, at every point of a streak', () => {
    for (const pulseIndex of [0, 1, 5, 100]) {
      const other = computeRingDamageParams({ isOwn: false, pulseIndex });
      const own = computeRingDamageParams({ isOwn: true, pulseIndex });
      assert.ok(other.gain < own.gain, `pulse ${pulseIndex}: other ${other.gain} vs own ${own.gain}`);
      assert.ok(other.gain <= 0.15);
    }
  });

  it('is deterministic: the same input always produces the same params', () => {
    for (const isOwn of [true, false]) {
      for (const pulseIndex of [0, 3, 50]) {
        assert.deepEqual(computeRingDamageParams({ isOwn, pulseIndex }), computeRingDamageParams({ isOwn, pulseIndex }));
      }
    }
  });
});

// -- The streak inside AudioManager, against a minimal fake Web Audio graph ----------------

class FakeParam {
  value: number;
  peak = 0;
  constructor(value = 0) {
    this.value = value;
  }
  setValueAtTime(v: number): void {
    this.peak = Math.max(this.peak, v);
  }
  linearRampToValueAtTime(v: number): void {
    this.peak = Math.max(this.peak, v);
  }
  exponentialRampToValueAtTime(v: number): void {
    this.peak = Math.max(this.peak, v);
  }
}

class FakeNode {
  readonly outputs: FakeNode[] = [];
  readonly inputs: FakeNode[] = [];
  connect(target: FakeNode): void {
    this.outputs.push(target);
    target.inputs.push(this);
  }
}

class FakeGain extends FakeNode {
  readonly gain = new FakeParam(1);
}

class FakeOscillator extends FakeNode {
  type = 'sine';
  readonly frequency = new FakeParam(440);
  start(): void {}
  stop(): void {}
}

class FakeCompressor extends FakeNode {
  readonly threshold = new FakeParam();
  readonly knee = new FakeParam();
  readonly ratio = new FakeParam();
  readonly attack = new FakeParam();
  readonly release = new FakeParam();
}

class FakeAudioContext {
  currentTime = 1;
  state = 'running';
  sampleRate = 8000;
  readonly destination = new FakeNode();
  readonly gains: FakeGain[] = [];
  readonly oscillators: FakeOscillator[] = [];
  createGain(): FakeGain {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createOscillator(): FakeOscillator {
    const o = new FakeOscillator();
    this.oscillators.push(o);
    return o;
  }
  createDynamicsCompressor(): FakeCompressor {
    return new FakeCompressor();
  }
  createBuffer(_channels: number, length: number): { duration: number; getChannelData: () => Float32Array } {
    return { duration: length / this.sampleRate, getChannelData: () => new Float32Array(length) };
  }
  resume(): Promise<void> {
    return Promise.resolve();
  }
}

let ctx: FakeAudioContext;

/** Play one ring-damage pulse at `t` seconds and return its envelope's peak gain and waveform. */
function pulseAt(audio: AudioManager, t: number, isOwn = true): { gain: number; waveform: string; viaMixBus: boolean } {
  ctx.currentTime = t;
  const before = ctx.oscillators.length;
  audio.playRingDamage(isOwn);
  assert.equal(ctx.oscillators.length, before + 1, `a pulse should start at t=${t}`);
  const osc = ctx.oscillators[before]!;
  const env = osc.outputs[0] as FakeGain;
  const mixBus = ctx.gains[0]!;
  return { gain: env.gain.peak, waveform: osc.type, viaMixBus: env.outputs.includes(mixBus) };
}

describe('AudioManager.playRingDamage: the streak that feeds pulseIndex (#277)', () => {
  beforeEach(() => {
    ctx = new FakeAudioContext();
    (globalThis as unknown as { window: unknown }).window = { AudioContext: function () { return ctx; } };
  });

  function newManager(): AudioManager {
    const audio = new AudioManager('/audio/');
    audio.initOnGesture();
    return audio;
  }

  it('fades pulse by pulse at the callers\' ~0.3 s cadence, then holds at the floor', () => {
    const audio = newManager();
    const gains: number[] = [];
    for (let i = 0; i < 8; i++) gains.push(pulseAt(audio, 1 + i * 0.3).gain);
    gains.forEach((g, i) => {
      assert.ok(Math.abs(g - computeRingDamageParams({ isOwn: true, pulseIndex: i }).gain) < 1e-9, `pulse ${i}: gain ${g}`);
    });
    assert.ok(Math.abs(gains[7]! - RING_DAMAGE_OWN_GAIN_FLOOR) < 1e-9);
  });

  it('a gap of more than ~0.5 s starts a new streak at the first-pulse gain', () => {
    const audio = newManager();
    const first = pulseAt(audio, 1).gain;
    pulseAt(audio, 1.3);
    pulseAt(audio, 1.6);
    assert.ok(pulseAt(audio, 1.9).gain < first, 'still fading inside the streak');
    assert.ok(Math.abs(pulseAt(audio, 3).gain - first) < 1e-9, 'back to full gain after leaving the ring and returning');
  });

  it('another fighter\'s pulse neither joins nor resets the local player\'s streak', () => {
    const audio = newManager();
    pulseAt(audio, 1);
    pulseAt(audio, 1.3);
    pulseAt(audio, 1.45, false);
    const third = pulseAt(audio, 1.6).gain;
    assert.ok(Math.abs(third - computeRingDamageParams({ isOwn: true, pulseIndex: 2 }).gain) < 1e-9, `third own pulse gain ${third}`);
  });

  it('still plays through the mix bus (and so the limiter and master volume, #275) as a triangle wave', () => {
    const audio = newManager();
    const p = pulseAt(audio, 1);
    assert.ok(p.viaMixBus, 'the pulse envelope must feed the mix bus');
    assert.equal(p.waveform, 'triangle');
  });
});
