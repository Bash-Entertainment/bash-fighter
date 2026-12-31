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


// Regression: stopLobbyMusic() during the lobby loop's first fetch was a
// no-op, so the loop started after the match began and played through it.
let ctx: FakeAudioContext;

describe('AudioManager lobby music: stop wins over a pending first load', () => {
  let releaseFetch: () => void;
  beforeEach(() => {
    ctx = new FakeAudioContext();
    (ctx as unknown as { decodeAudioData: () => Promise<unknown> }).decodeAudioData = () =>
      Promise.resolve(ctx.createBuffer(1, 8000));
    (globalThis as unknown as { window: unknown }).window = { AudioContext: function () { return ctx; } };
    const gate = new Promise<void>((resolve) => (releaseFetch = resolve));
    (globalThis as unknown as { fetch: unknown }).fetch = async () => {
      await gate;
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(8) };
    };
  });

  it('does not start the loop when stopped before the buffer arrives', async () => {
    const audio = new AudioManager('/audio/');
    audio.initOnGesture();
    audio.startLobbyMusic();
    audio.stopLobbyMusic();
    releaseFetch();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(audio.isLobbyMusicPlaying, false);
  });

  it('still starts the loop when nothing stops it', async () => {
    const audio = new AudioManager('/audio/');
    audio.initOnGesture();
    audio.startLobbyMusic();
    releaseFetch();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(audio.isLobbyMusicPlaying, true);
  });

  it('setLobbyMusicEnabled(false) stops playing music, blocks startLobbyMusic(), and leaves SFX untouched (#441)', async () => {
    const audio = new AudioManager('/audio/');
    audio.initOnGesture();
    assert.equal(audio.isLobbyMusicEnabled, true);
    audio.startLobbyMusic();
    releaseFetch();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(audio.isLobbyMusicPlaying, true);

    audio.setLobbyMusicEnabled(false);
    assert.equal(audio.isLobbyMusicEnabled, false);
    assert.equal(audio.isLobbyMusicPlaying, false);

    // Calling startLobbyMusic while disabled does nothing.
    audio.startLobbyMusic();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(audio.isLobbyMusicPlaying, false);

    // Other sounds still play normally.
    const voicesBefore = audio.activeVoiceCount;
    audio.playItemSpawn();
    assert.equal(audio.activeVoiceCount, voicesBefore + 1);

    // Re-enabling lets startLobbyMusic() start again.
    audio.setLobbyMusicEnabled(true);
    assert.equal(audio.isLobbyMusicEnabled, true);
    audio.startLobbyMusic();
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(audio.isLobbyMusicPlaying, true);
  });
});
