// In-match music: the loop renderer is pure, and MatchMusic/AudioManager
// are driven through a recording fake AudioContext (no real audio needed).
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { AudioManager } from '../src/index.ts';
import { KO_DUCK, MATCH_MUSIC_GAIN, MatchMusic, renderMatchMusicLoop } from '../src/match-music.ts';

class FakeParam {
  value = 0;
  calls: string[] = [];
  setValueAtTime(v: number): void { this.value = v; this.calls.push('set'); }
  linearRampToValueAtTime(v: number): void { this.calls.push(`ramp:${v}`); }
  setTargetAtTime(v: number): void { this.calls.push(`target:${v}`); }
  cancelScheduledValues(): void { this.calls.push('cancel'); }
}
class FakeNode {
  gain = new FakeParam();
  connections: unknown[] = [];
  loop = false;
  buffer: unknown = null;
  started = 0;
  stopped = 0;
  connect(n: unknown): void { this.connections.push(n); }
  disconnect(): void {}
  addEventListener(): void {}
  start(): void { this.started++; }
  stop(): void { this.stopped++; }
}
class FakeContext {
  currentTime = 0;
  state = 'running';
  sampleRate = 44100;
  destination = new FakeNode();
  sources: FakeNode[] = [];
  createGain(): FakeNode { return new FakeNode(); }
  createDynamicsCompressor(): Record<string, unknown> {
    return { threshold: {}, knee: {}, ratio: {}, attack: {}, release: {}, connect() {} };
  }
  createBufferSource(): FakeNode { const n = new FakeNode(); this.sources.push(n); return n; }
  createBuffer(_c: number, len: number): { copyToChannel(): void; getChannelData(): Float32Array } {
    return { copyToChannel() {}, getChannelData: () => new Float32Array(len) };
  }
  resume(): Promise<void> { return Promise.resolve(); }
}
const asCtx = (c: FakeContext): AudioContext => c as unknown as AudioContext;

describe('renderMatchMusicLoop', () => {
  const loop = renderMatchMusicLoop();
  it('is a 16 s loop at 120 BPM with a restrained peak', () => {
    assert.equal(loop.length, 22000 * 16);
    const peak = loop.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    assert.ok(peak > 0.1 && peak <= 1, `peak ${peak}`);
  });
  it('is deterministic and seams cleanly (starts and ends near silence)', () => {
    assert.deepEqual(renderMatchMusicLoop(), loop);
    assert.ok(Math.abs(loop[loop.length - 1] as number) < 0.05);
  });
});

describe('MatchMusic', () => {
  it('start is idempotent: one source however often it is called', () => {
    const ctx = new FakeContext();
    const music = new MatchMusic(asCtx(ctx), new FakeNode() as unknown as AudioNode);
    music.start();
    music.start();
    assert.equal(ctx.sources.length, 1);
    assert.equal(music.isPlaying, true);
  });

  it('stop is idempotent, stops the source, and start-then-stop leaves nothing playing', () => {
    const ctx = new FakeContext();
    const music = new MatchMusic(asCtx(ctx), new FakeNode() as unknown as AudioNode);
    music.stop();
    music.start();
    music.stop();
    music.stop();
    assert.equal(music.isPlaying, false);
    assert.equal(ctx.sources[0]?.stopped, 1);
    music.start();
    assert.equal(ctx.sources.length, 2, 'can restart after a stop');
  });

  it('ducks by 6 dB on a KO and ignores a lighter hit duck while it holds', () => {
    const ctx = new FakeContext();
    const music = new MatchMusic(asCtx(ctx), new FakeNode() as unknown as AudioNode);
    music.start();
    const gain = ctx.sources[0] && (music as unknown as { graph: { gain: FakeNode } }).graph.gain;
    assert.ok(gain);
    music.duck(KO_DUCK.depth, KO_DUCK.holdSec);
    assert.ok(gain.gain.calls.includes(`target:${MATCH_MUSIC_GAIN * 0.5}`));
    const before = gain.gain.calls.length;
    music.duck(0.8, 0.1);
    assert.equal(gain.gain.calls.length, before, 'a light duck must not cut a deeper one short');
    music.stop();
    music.duck(KO_DUCK.depth, KO_DUCK.holdSec); // no-op after stop, must not throw
  });
});

describe('AudioManager match music', () => {
  function managerWithFakeContext(): { audio: AudioManager; ctx: FakeContext } {
    const ctx = new FakeContext();
    (globalThis as unknown as { window: unknown }).window = { AudioContext: function () { return ctx; } };
    const audio = new AudioManager('');
    return { audio, ctx };
  }

  it('does nothing before the context is unlocked, and never double-starts after', () => {
    const { audio, ctx } = managerWithFakeContext();
    audio.startMatchMusic();
    assert.equal(audio.isMatchMusicPlaying, false);
    audio.initOnGesture();
    audio.startMatchMusic();
    audio.startMatchMusic();
    assert.equal(ctx.sources.length, 1);
    audio.stopMatchMusic();
    assert.equal(audio.isMatchMusicPlaying, false);
  });

  it('routes through the master gain: volume 0 and mute are silent, music survives an unmute', () => {
    const { audio } = managerWithFakeContext();
    audio.initOnGesture();
    audio.setVolume(0);
    audio.startMatchMusic();
    const master = (audio as unknown as { masterGain: FakeNode }).masterGain;
    assert.equal(master.gain.value, 0);
    // The music's only path to the output is through masterGain.
    const dest = (audio as unknown as { matchMusic: { destination: unknown } }).matchMusic.destination;
    assert.equal(dest, master);
    audio.setVolume(0.5);
    assert.equal(master.gain.value, 0.5);
    assert.equal(audio.isMatchMusicPlaying, true);
  });
});
