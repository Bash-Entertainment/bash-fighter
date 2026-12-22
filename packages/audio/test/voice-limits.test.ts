// Regression for the 2026-12-14 playtester report: "when multiple hits happened at the same time
// and a player was knocked off the map, a very loud and repetitive sound would play
// continuously". Drives AudioManager against a minimal fake Web Audio graph and fires the cues a
// 20-fighter multi-hit-plus-KO frame produces, all at one AudioContext instant.
import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { AudioManager } from '../src/index.ts';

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
  readonly kind: string;
  constructor(kind: string) {
    this.kind = kind;
  }
  connect(target: FakeNode): void {
    this.outputs.push(target);
  }
}

class FakeGain extends FakeNode {
  readonly gain = new FakeParam(1);
  constructor() {
    super('gain');
  }
}

class FakeSource extends FakeNode {
  type = 'sine';
  buffer: unknown = null;
  readonly frequency = new FakeParam(440);
  readonly detune = new FakeParam(0);
  readonly playbackRate = new FakeParam(1);
  startedAt: number | null = null;
  stopAt: number | null = null;
  constructor(kind: string) {
    super(kind);
  }
  start(t = 0): void {
    this.startedAt = t;
  }
  stop(t = 0): void {
    this.stopAt = t;
  }
  addEventListener(): void {}
}

class FakeCompressor extends FakeNode {
  readonly threshold = new FakeParam(-24);
  readonly knee = new FakeParam(30);
  readonly ratio = new FakeParam(12);
  readonly attack = new FakeParam(0.003);
  readonly release = new FakeParam(0.25);
  constructor() {
    super('compressor');
  }
}

class FakeAudioContext {
  currentTime = 1;
  state = 'running';
  sampleRate = 8000;
  readonly destination = new FakeNode('destination');
  readonly gains: FakeGain[] = [];
  readonly sources: FakeSource[] = [];
  createGain(): FakeGain {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createOscillator(): FakeSource {
    const s = new FakeSource('oscillator');
    this.sources.push(s);
    return s;
  }
  createBufferSource(): FakeSource {
    const s = new FakeSource('bufferSource');
    this.sources.push(s);
    return s;
  }
  createBiquadFilter(): FakeNode & { type: string; frequency: FakeParam } {
    return Object.assign(new FakeNode('filter'), { type: 'lowpass', frequency: new FakeParam(350) });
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

function startedNow(): FakeSource[] {
  return ctx.sources.filter((s) => s.startedAt === ctx.currentTime);
}

/** Sum of every voice envelope's peak gain feeding the master bus: what the
 * listener hears as one transient when they all start at the same instant. */
function peakGainIntoMaster(master: FakeNode): number {
  return ctx.gains.filter((g) => g !== master && g.outputs.includes(master)).reduce((sum, g) => sum + g.gain.peak, 0);
}

function newManager(): AudioManager {
  const audio = new AudioManager('/audio/');
  audio.initOnGesture();
  return audio;
}

/** One confirmed snapshot of a crowded 20-fighter brawl: everyone trading
 * hits, the local player landing a finisher, and two fighters leaving the map. */
function fireMultiHitKoFrame(audio: AudioManager): void {
  for (let i = 1; i < 20; i++) audio.playHit({ damage: 8, strength: 0.6, weight: 100, isOwn: false, seed: i });
  audio.playHit({ damage: 14, strength: 1, weight: 100, isOwn: true, landed: true, seed: 99 });
  audio.playKnockout();
  audio.playElimination(false);
  audio.playElimination(false);
}

describe('AudioManager: a multi-hit-plus-KO frame stays bounded', () => {
  beforeEach(() => {
    ctx = new FakeAudioContext();
    (globalThis as unknown as { window: unknown }).window = { AudioContext: function () { return ctx; } };
  });

  it('starts at most two hit voices at the same instant', () => {
    const audio = newManager();
    for (let i = 0; i < 20; i++) audio.playHit({ damage: 8, strength: 0.6, isOwn: false, seed: i });
    const hitOscillators = startedNow().filter((s) => s.kind === 'oscillator' && s.type !== 'sine');
    assert.ok(hitOscillators.length <= 2, `expected <= 2 hit tones in one instant, got ${hitOscillators.length}`);
  });

  it('bounds the summed peak gain of a crowd of distant hits landing in one frame', () => {
    const audio = newManager();
    const master = ctx.gains[0]!;
    for (let i = 1; i < 20; i++) audio.playHit({ damage: 8, strength: 0.6, weight: 100, isOwn: false, seed: i });
    const peak = peakGainIntoMaster(master);
    // A single distant hit of this size peaks around 0.3; two of them is the most one instant may add.
    assert.ok(peak <= 1, `summed voice peak gain into the master bus was ${peak.toFixed(2)}`);
  });

  it('still plays the local player\'s own landed hit after a crowd of distant hits in the same frame', () => {
    const audio = newManager();
    const master = ctx.gains[0]!;
    for (let i = 1; i < 20; i++) audio.playHit({ damage: 8, strength: 0.6, isOwn: false, seed: i });
    const before = ctx.gains.length;
    audio.playHit({ damage: 14, strength: 1, weight: 100, isOwn: true, landed: true, seed: 99 });
    const ownVoice = ctx.gains.slice(before).filter((g) => g.outputs.includes(master));
    assert.ok(ownVoice.some((g) => g.gain.peak >= 0.9), 'the own landed hit must start at full gain');
  });

  it('caps how many voices of one cue sound at once across consecutive frames', () => {
    const audio = newManager();
    for (let frame = 0; frame < 10; frame++) {
      for (let i = 0; i < 20; i++) audio.playHit({ damage: 8, strength: 0.6, isOwn: false, seed: i });
      ctx.currentTime += 0.016;
    }
    assert.ok(audio.activeVoiceCount <= 6, `expected <= 6 hit voices sounding, got ${audio.activeVoiceCount}`);
  });

  it('schedules a stop for every voice it starts', () => {
    const audio = newManager();
    fireMultiHitKoFrame(audio);
    assert.ok(ctx.sources.length > 0);
    for (const s of ctx.sources) {
      if (s.startedAt === null) continue;
      assert.ok(s.stopAt !== null && s.stopAt > s.startedAt, `${s.kind} started at ${s.startedAt} has no later stop`);
    }
  });

  it('routes the mix through a limiter before the speakers', () => {
    newManager();
    const mix = ctx.gains[0]!;
    assert.equal(mix.outputs.length, 1);
    const limiter = mix.outputs[0]!;
    assert.equal(limiter.kind, 'compressor');
    assert.equal(limiter.outputs.length, 1);
    const trim = limiter.outputs[0] as FakeGain;
    assert.ok(trim.gain.value > 0.7 && trim.gain.value < 1, 'makeup-gain trim keeps quiet sounds at their old level');
    assert.equal(trim.outputs.length, 1);
    assert.deepEqual(trim.outputs[0]!.outputs, [ctx.destination]);
  });

  // 2026-12-21 playtester report: a crowded pile-up "was quite loud even though I had
  // significantly lowered the game volume". With the volume gain in front of the limiter, the
  // limiter tamed a pile-up at full volume but stopped acting once volume was lowered, so the
  // pile-up came out about as loud at 40% as at 100%. Volume must be applied after the limiter.
  it('applies the volume after the limiter, so lowering it scales a pile-up proportionally', () => {
    const audio = newManager();
    audio.setVolume(0.4);
    const mix = ctx.gains[0]!;
    const limiter = mix.outputs[0]!;
    const trim = limiter.outputs[0]!;
    const volumeNode = trim.outputs[0] as FakeGain;
    assert.equal(mix.gain.value, 1, 'the voices sum at unity gain into the limiter');
    assert.equal(volumeNode.gain.value, 0.4);
    assert.deepEqual(volumeNode.outputs, [ctx.destination]);
    audio.setMuted(true);
    assert.equal(volumeNode.gain.value, 0);
  });

  it('admits an own cue above the 14-voice non-own cap while staying bounded (#211)', () => {
    const audio = newManager();
    // Fill all 14 general voice slots with cues across consecutive instants. Global stingers
    // (isOwn unset) are used because other fighters' cues are rate-limited to one per window.
    const fillers = [
      ...Array(4).fill(() => audio.playArenaShrink()),
      ...Array(4).fill(() => audio.playItemSpawn()),
      ...Array(4).fill(() => audio.playFinalTwo()),
      ...Array(2).fill(() => audio.playItemUse()),
    ] as (() => void)[];
    for (const fill of fillers) {
      fill();
      ctx.currentTime += 0.005;
    }
    assert.equal(audio.activeVoiceCount, 14);

    // Additional non-own cues at the 14-voice cap are still dropped.
    audio.playElimination(false);
    assert.equal(audio.activeVoiceCount, 14);

    // Own cues still get admitted via the reserve and remain bounded at <= 18.
    audio.playHit({ damage: 14, strength: 1, weight: 100, isOwn: true, landed: true, seed: 99 });
    assert.equal(audio.activeVoiceCount, 15);
    for (let i = 0; i < 6; i++) {
      audio.playHit({ damage: 14, strength: 1, weight: 100, isOwn: true, seed: 100 + i });
      ctx.currentTime += 0.005;
    }
    assert.ok(audio.activeVoiceCount <= 18, `expected <= 18 total voices, got ${audio.activeVoiceCount}`);
  });
});

describe("AudioManager: other fighters' repeated cues merge into one", () => {
  beforeEach(() => {
    ctx = new FakeAudioContext();
    (globalThis as unknown as { window: unknown }).window = { AudioContext: function () { return ctx; } };
  });

  function startsOver(seconds: number, fire: (audio: AudioManager) => void): number {
    const audio = newManager();
    const before = ctx.sources.length;
    for (let t = 0; t < seconds; t += 0.05) {
      fire(audio);
      ctx.currentTime += 0.05;
    }
    return ctx.sources.slice(before).filter((s) => s.startedAt !== null && s.kind === 'oscillator').length;
  }

  it('ten other fighters hit in the same frame start a single hit voice', () => {
    const audio = newManager();
    for (let i = 0; i < 10; i++) audio.playHit({ damage: 8, strength: 0.2, weight: 140, isOwn: false, seed: i });
    assert.equal(startedNow().filter((s) => s.kind === 'oscillator').length, 1);
  });

  it('a sustained pile-up of other fighters plays at most ten hit voices a second', () => {
    // 20 snapshots a second, ten other-fighter hits in each: 200 hit events in one second.
    const voices = startsOver(1, (audio) => {
      for (let i = 0; i < 10; i++) audio.playHit({ damage: 8, strength: 0.2, weight: 140, isOwn: false, seed: i });
    });
    assert.ok(voices <= 10, `expected <= 10 hit voices in one second, got ${voices}`);
    assert.ok(voices >= 5, `the crowd must stay audible, got ${voices}`);
  });

  it('several other fighters eliminated at once play one elimination chirp', () => {
    const audio = newManager();
    for (let i = 0; i < 6; i++) audio.playElimination(false);
    assert.equal(startedNow().length, 1);
  });

  it("the local player's own hit still plays inside a rate-limited pile-up", () => {
    const audio = newManager();
    const mix = ctx.gains[0]!;
    for (let i = 0; i < 10; i++) audio.playHit({ damage: 8, strength: 0.4, isOwn: false, seed: i });
    const before = ctx.gains.length;
    audio.playHit({ damage: 14, strength: 1, weight: 100, isOwn: true, landed: true, seed: 99 });
    assert.ok(ctx.gains.slice(before).some((g) => g.outputs.includes(mix) && g.gain.peak >= 0.9));
  });

  it("other fighters' item-use cues are rate-limited and quieter than own item use", () => {
    const audio = newManager();
    const mix = ctx.gains[0]!;
    for (let i = 0; i < 10; i++) audio.playItemUse(false);
    // One admitted impact voice (main tone + sub-thump oscillators at strength 0.8).
    assert.equal(audio.activeVoiceCount, 1);
    assert.equal(startedNow().filter((s) => s.kind === 'oscillator').length, 2);
    const otherPeak = Math.max(
      ...ctx.gains.filter((g) => g.outputs.includes(mix)).map((g) => g.gain.peak),
    );

    ctx.currentTime += 0.05;
    audio.playItemUse(false);
    assert.equal(audio.activeVoiceCount, 1);

    const beforeOwn = ctx.gains.length;
    audio.playItemUse(true);
    assert.equal(audio.activeVoiceCount, 2);
    const ownPeak = Math.max(
      ...ctx.gains.slice(beforeOwn).filter((g) => g.outputs.includes(mix)).map((g) => g.gain.peak),
    );
    assert.ok(otherPeak < ownPeak, `expected other gain (${otherPeak}) < own gain (${ownPeak})`);
  });
});
