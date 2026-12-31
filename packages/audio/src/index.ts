// Presentation-only sound layer for Bash Fighter.
//
// Two tiers, both audible-only / never sim-affecting:
//  - Live synthesis (oscillators + short noise bursts) for the events
//    that need to communicate *what just happened* -- hits, shield
//    blocks, eliminations, jumps, and the crowd/match-flow stingers
//    (arena shrink, item spawn/pickup, hazard warning, final two,
//    victory). These are generated at play time from the event's own
//    data (damage, knockback, weight, own-vs-other) so a heavy hit
//    genuinely sounds different from a light one, with small
//    deterministic per-event variation so repetition doesn't grate.
//  - The pre-baked match_start/match_end/lobby-music beds, which are
//    long or textured enough that a decoded WAV (generated offline by
//    scripts/generate-sounds.mjs, never downloaded/licensed audio) is
//    simpler and cheaper than a live equivalent. The lobby loop
//    (lobby_loop.wav, a short chiptune bed for the start/waiting
//    screens) is presentation-only exactly like everything else here:
//    packages/app owns starting/stopping it from screen-state alone,
//    never from sim state.
//
// Zero knowledge of the sim: callers (packages/app) decide *when* to
// play a sound by observing sim state, never the other way round. Every
// public method here is a leaf -- it reads its arguments, produces
// sound, and returns. Nothing here reads sim state directly, nothing
// here is called from inside the sim, and nothing here uses
// Math.random() -- per-event variation is derived from the event's own
// numbers via computeHitSoundParams, which is a pure function you can
// unit-test without a real AudioContext.

export type SoundName = 'match_start' | 'match_end';

const SOUND_FILES: Record<SoundName, string> = {
  match_start: 'match_start.wav',
  match_end: 'match_end.wav',
};

const LOBBY_LOOP_FILE = 'lobby_loop.wav';
// Lobby music sits well under the SFX/UI, and quieter still than the old
// ambient drone it replaces -- see startLobbyMusic's doc comment.
const LOBBY_MUSIC_GAIN = 0.28;

const MUTE_STORAGE_KEY = 'bashfighter.audio.muted';
// Independent from MUTE_STORAGE_KEY on purpose (issue #14): volume at 0
// sounds identical to muted, but the two are separately persisted so
// muting and un-muting never clobbers a player's chosen volume level.
const VOLUME_STORAGE_KEY = 'bashfighter.audio.volume';
const DEFAULT_VOLUME = 1;

/** Parses a stored volume string, ignoring blank/non-finite values and clamping to 0..1. */
export function parseStoredVolume(raw: string | null): number {
  if (raw === null || raw.trim() === '') return DEFAULT_VOLUME;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_VOLUME;
  return Math.max(0, Math.min(1, parsed));
}
// Hard cap across *all* voices (synth + buffer-backed): a 20-fighter FFA
// must never sound like a wall of noise. Bursty arrival (many hits in
// one tick) drops the newest-over-cap voices rather than stealing older
// ones, so the sounds a player already started hearing finish cleanly.
const MAX_VOICES = 14;
const MAX_OWN_VOICES = 18;
// Per-cue limits (2026-12-14 playtester report of a loud, continuous sound in crowded 20-fighter
// frames): without them one cue could take every voice above, and identical-instant onsets of
// the same cue sum into one transient far louder than any single voice was designed to be.
const MAX_VOICES_PER_CUE = 4;
const MAX_HIT_VOICES = 6;
const MAX_SAME_INSTANT_PER_CUE = 2;
// Other fighters' cues (2026-12-21 playtester report of a loud, repetitive sound while many
// fighters traded hits): at most one voice of each such cue per window, so ten simultaneous or
// back-to-back events read as one. Own cues are never rate-limited (issue #211).
const OTHER_CUE_MIN_INTERVAL_S = 0.1;

// Mix-bus limiter: a hard-knee DynamicsCompressorNode that leaves single voices alone and
// catches summed peaks before they clip at the speakers. It sits before the volume gain: in
// front of it, a lowered volume pulled pile-ups under the threshold, so they came out about as
// loud at 40% volume as at 100% (2026-12-21 playtester report).
const LIMITER_THRESHOLD_DB = -3;
const LIMITER_RATIO = 20;
const LIMITER_ATTACK_S = 0.003;
const LIMITER_RELEASE_S = 0.15;
// The Web Audio compressor always adds makeup gain of 0.6x the dB it would remove from a
// full-scale signal (spec "DynamicsCompressorNode" processing). Trimming it back out keeps
// everything under the threshold exactly as loud as before the limiter existed.
const LIMITER_MAKEUP_DB = 0.6 * -LIMITER_THRESHOLD_DB * (1 - 1 / LIMITER_RATIO);
const LIMITER_TRIM = 10 ** (-LIMITER_MAKEUP_DB / 20);

export interface PlayOptions {
  gain?: number;
  rate?: number;
}

/** Where the sound files are, given the build's base URL. Portals that load the
 * client from another site (itch.io) build with an absolute base, so the files must
 * come from there and not from the page; a relative base stays next to the page. */
export function defaultAssetBase(appBase = './'): string {
  if (typeof document !== 'undefined' && document.baseURI) {
    return new URL(`${appBase}audio/`, document.baseURI).toString();
  }
  return '/audio/';
}

// ---------------------------------------------------------------------
// Pure, testable parameter computation. No AudioContext, no side effects.
// ---------------------------------------------------------------------

export interface HitSoundInput {
  /** Damage dealt this hit, in whole-percent-ish units (sim already
   * reports this; see effects-events.ts damageToStrength for the same
   * source data). */
  damage: number;
  /** 0..1 knockback/strength proxy, already normalized by the caller. */
  strength: number;
  /** The struck fighter's weight stat (sim CharacterData.weight, as a
   * plain number -- heavier characters read as heavier hits). Falls
   * back to 100 (the baseline character) if unknown. */
  weight?: number;
  /** True if this was a shield block rather than a landed hit -- gets a
   * distinct metallic/dampened timbre instead of a body-impact one. */
  isShield?: boolean;
  /** True if the fighter hit was the local player. Own hits get a
   * slightly brighter, closer treatment; everyone else's hits are
   * attenuated so a 20-fighter brawl doesn't become a flat wall of
   * noise on every distant scuffle. */
  isOwn?: boolean;
  /** The local player landed this hit: heavier, punchier thump. */
  landed?: boolean;
  /** Deterministic seed for per-event pitch/timbre variation -- derive
   * this from event data the caller already has (e.g. a hash of
   * fighterIndex and the sim tick), never from Math.random() or
   * wall-clock time, so replays and multiple clients agree on nothing
   * that matters (it only affects sound, but keeping it seeded from
   * sim-visible numbers keeps the discipline consistent). */
  seed?: number;
}

export interface HitSoundParams {
  /** Base oscillator frequency in Hz. Heavier fighters and shield
   * blocks read lower/duller; light fighters read higher/sharper. */
  freq: number;
  /** Impact envelope length in seconds. Bigger hits ring out longer. */
  duration: number;
  /** 0..1 mix of shaped noise burst vs tonal oscillator. Hits use more
   * noise (a "thud"/"crack" texture); shield blocks are almost pure
   * tone (a "clang"). */
  noiseMix: number;
  /** 0..1 overall output gain before the distance/own attenuation. */
  gain: number;
  /** Small deterministic detune in cents, from the seed -- keeps
   * repeated identical hits from sounding like a looping sample. */
  detuneCents: number;
  /** Oscillator waveform. */
  waveform: OscillatorType;
  /** 0..1 gain of an extra low-frequency sub-thump layered under the
   * main tone/noise mix, giving strong hits physical "weight" without
   * raising overall loudness much -- 0 for weak hits and shield blocks
   * (a shield absorbing a hit shouldn't thud) so twenty fighters
   * trading jabs doesn't turn into a bass rumble. */
  thumpGain: number;
  /** Sub-thump oscillator frequency in Hz. Low and roughly constant --
   * it reads as "impact weight", not a pitched note. */
  thumpFreq: number;
  /** Sub-thump envelope length in seconds. Short: it's a felt punch,
   * not a ringing tone. */
  thumpDuration: number;
}

// Deterministic pseudo-variation from a plain number seed. NOT a PRNG
// used anywhere near the sim -- this is presentation-only jitter, so a
// simple bounded trig hash is enough and never needs re-seeding state.
function seededJitter(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x); // 0..1, deterministic in `seed`
}

/** Pure function: given a hit's data, decide how it should sound. No
 * AudioContext needed, so this is exactly what a unit test asserts on
 * to prove "a heavy hit sounds heavier" without ever hearing it. */
export function computeHitSoundParams(input: HitSoundInput): HitSoundParams {
  const weight = input.weight ?? 100;
  const damage = Math.max(0, input.damage);
  const strength = Math.max(0, Math.min(1, input.strength));
  const jitter = seededJitter(input.seed ?? damage * 1000 + weight);

  if (input.isShield) {
    // Shield blocks: a bright, short, almost-pure metallic clang --
    // clearly distinct from a body hit, and doesn't scale with weight
    // (the shield absorbs the hit; the shield doesn't get heavier).
    return {
      freq: 520 + jitter * 60,
      duration: 0.09 + strength * 0.05,
      noiseMix: 0.15,
      gain: 0.5 + strength * 0.3,
      detuneCents: (jitter - 0.5) * 20,
      waveform: 'triangle',
      thumpGain: 0,
      thumpFreq: 60,
      thumpDuration: 0,
    };
  }

  // Heavier fighters => lower pitch, longer ring; harder hits => louder
  // and noisier (more "crack"). Weight range in the roster is ~65-140;
  // map that onto a felt pitch range without needing per-character
  // tuning tables.
  const weightTerm = Math.max(0, Math.min(1, (weight - 60) / 90)); // 0 light .. 1 heavy
  const freq = 260 - weightTerm * 110 + (jitter - 0.5) * 24; // ~130..280 Hz base
  const duration = 0.05 + strength * 0.12 + weightTerm * 0.05;
  const noiseMix = 0.35 + strength * 0.35;
  const gain = 0.35 + strength * 0.55;
  const waveform: OscillatorType = weightTerm > 0.6 ? 'sine' : 'sawtooth'; // heavy = duller sine, light = brighter sawtooth

  // Sub-thump: only kicks in once a hit has real strength, so a light
  // jab stays a crack/tap and only a meaningfully powerful hit gets the
  // extra low-end weight -- this is what should make a kill-power smash
  // unmistakably different from a weak hit by ear, not just by pitch.
  // Quadratic so the ramp-in is gentle at low strength and pronounced
  // near 1, rather than thumping on every third hit.
  const baseThump = strength > 0.25 ? Math.min(0.6, (strength - 0.25) ** 2 * 1.1) : 0;
  const thumpGain = input.landed ? Math.min(0.85, baseThump + 0.3) : baseThump;
  const thumpFreq = 55 - weightTerm * 15; // heavier fighters thump a touch lower
  const thumpDuration = thumpGain > 0 ? 0.05 + strength * 0.09 : 0;

  return {
    freq: Math.max(70, freq),
    duration: Math.min(0.35, duration),
    noiseMix,
    gain: Math.min(1, input.landed ? gain + 0.2 : gain),
    detuneCents: (jitter - 0.5) * 30,
    waveform,
    thumpGain,
    thumpFreq: Math.max(35, thumpFreq),
    thumpDuration,
  };
}

/** Pure function: the actual gain applied to the master gain node given
 * the current mute/volume state. Muted always wins (0), independent of
 * whatever volume is set to, matching "setting volume to 0 has the same
 * audible effect as muting, but is a separate control" (issue #14). No
 * AudioContext needed, so this is directly unit-testable. */
export function computeEffectiveGain(muted: boolean, volume: number): number {
  if (muted) return 0;
  return Math.max(0, Math.min(1, volume));
}

// ---------------------------------------------------------------------
// AudioManager: owns the AudioContext and plays both synth and
// buffer-backed sounds through the same voice cap and mute control.
// ---------------------------------------------------------------------

// -- Ring-damage pulse ------------------------------------------------

// Ring-damage pulse tuning (#277). A playtester called the old cue (a 0.5-gain
// sawtooth every ~0.3 s while outside the safe zone) "loud and repetitive". The
// local player's pulse keeps its pitch and length so it still reads as the same
// warning, but uses a softer triangle wave, starts quieter and fades over the
// first few pulses of a streak to a floor it never drops below, so it keeps
// sounding for as long as the damage continues.
const RING_DAMAGE_FREQ = 140;
const RING_DAMAGE_DURATION_S = 0.12;
const RING_DAMAGE_WAVEFORM: OscillatorType = 'triangle';
/** Own cue's gain on the first pulse of a streak (was 0.5). */
const RING_DAMAGE_OWN_GAIN = 0.3;
/** How much quieter each following pulse of a streak is, down to the floor. */
const RING_DAMAGE_OWN_GAIN_STEP = 0.04;
/** The own cue never fades below this while damage continues. */
export const RING_DAMAGE_OWN_GAIN_FLOOR = 0.18;
/** Another fighter's ring-damage cue, unchanged (before the shared non-own attenuation). */
const RING_DAMAGE_OTHER_GAIN = 0.15;
/** A gap longer than this between pulses ends the streak; the next pulse starts loud again.
 * Callers pulse every ~0.3 s while the damage lasts. */
const RING_DAMAGE_STREAK_RESET_S = 0.5;

export interface RingDamageInput {
  /** The local player's own ring damage (true) or another fighter's (false). */
  isOwn: boolean;
  /** 0 for the first pulse of a streak, then 1, 2, ... while the damage continues. */
  pulseIndex: number;
}

export interface RingDamageParams {
  freq: number;
  duration: number;
  /** 0..1 gain before the shared own/non-own attenuation and the master volume. */
  gain: number;
  waveform: OscillatorType;
}

/** Pure function: how the `pulseIndex`-th ring-damage pulse of a streak should sound (#277).
 * The own cue starts at RING_DAMAGE_OWN_GAIN and steps down by RING_DAMAGE_OWN_GAIN_STEP per
 * pulse to RING_DAMAGE_OWN_GAIN_FLOOR; another fighter's cue stays at RING_DAMAGE_OTHER_GAIN. */
export function computeRingDamageParams(input: RingDamageInput): RingDamageParams {
  const pulse = Math.max(0, Math.floor(input.pulseIndex));
  const gain = input.isOwn
    ? Math.max(RING_DAMAGE_OWN_GAIN_FLOOR, RING_DAMAGE_OWN_GAIN - pulse * RING_DAMAGE_OWN_GAIN_STEP)
    : RING_DAMAGE_OTHER_GAIN;
  return { freq: RING_DAMAGE_FREQ, duration: RING_DAMAGE_DURATION_S, gain, waveform: RING_DAMAGE_WAVEFORM };
}

type ActiveVoice = { cue: string; startsAt: number; stop: () => void; endsAt: number };

export class AudioManager {
  private ctx: AudioContext | null = null;
  /** Every voice connects here; summed at unity gain into the limiter. */
  private mixBus: GainNode | null = null;
  /** Mute/volume, after the limiter and just before the speakers. */
  private masterGain: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private loadPromises = new Map<string, Promise<AudioBuffer | null>>();
  private activeVoices: ActiveVoice[] = [];
  private lastOtherCueStartAt = new Map<string, number>();
  private muted: boolean;
  private volume: number;
  private lobbyMusicEnabled = true;
  private lobbyMusicSource: AudioBufferSourceNode | null = null;
  private lobbyMusicGain: GainNode | null = null;
  private lobbyMusicBuffer: AudioBuffer | null = null;
  /** Bumped by every stop, so a start still awaiting its first fetch knows it was cancelled. */
  private lobbyMusicGeneration = 0;
  private readonly assetBase: string;
  private initialized = false;
  /** The local player's ring-damage streak (#277): when the last own pulse played, and its index. */
  private lastOwnRingPulseAt = -Infinity;
  private ownRingPulseIndex = 0;
  // Shared, short-lived noise buffer reused by every noise-mixed hit
  // instead of allocating a new Float32Array per event -- built once on
  // init, never touched on the hot path.
  private noiseBuffer: AudioBuffer | null = null;
  // Per-cue event log for __bashTestAudio (2026-09-11, see wiki "Client
  // Gaps Closed 2026-09-11"): the only way this game's audio will ever
  // be checked is a script asserting that the *right* cue fired for a
  // given sim event, since nobody here can listen. Every public play*
  // method below records its own name and the AudioContext time it
  // fired (or performance.now() before ctx exists) into this bounded
  // ring buffer. Recorded even while muted -- muting zeroes gain, it
  // does not skip cue dispatch -- so a test can assert both "the cue
  // fired" and "it was inaudible" (masterGain.gain.value === 0)
  // independently, matching how mute is actually implemented.
  private cueLog: { name: string; t: number }[] = [];
  private static readonly CUE_LOG_CAP = 200;

  constructor(assetBase: string = defaultAssetBase()) {
    this.assetBase = assetBase;
    let storedMuted = false;
    try {
      storedMuted = localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      // localStorage unavailable (e.g. privacy mode) -- default unmuted.
    }
    this.muted = storedMuted;
    let storedVolume = DEFAULT_VOLUME;
    try {
      storedVolume = parseStoredVolume(localStorage.getItem(VOLUME_STORAGE_KEY));
    } catch {
      // localStorage unavailable (e.g. privacy mode) -- default full volume.
    }
    this.volume = storedVolume;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  get isLobbyMusicEnabled(): boolean {
    return this.lobbyMusicEnabled;
  }

  setLobbyMusicEnabled(enabled: boolean): void {
    this.lobbyMusicEnabled = enabled;
    if (!enabled) this.stopLobbyMusic();
  }

  get volumeLevel(): number {
    return this.volume;
  }

  /** True once the AudioContext exists and is actually producing sound
   * (not suspended or interrupted). */
  get isRunning(): boolean {
    return this.ctx?.state === 'running';
  }

  /** Number of voices currently sounding -- exposed for tests/dev
   * overlay to confirm the cap is holding and voices aren't leaking. */
  get activeVoiceCount(): number {
    this.pruneFinishedVoices();
    return this.activeVoices.length;
  }

  /** Test-only (see __bashTestAudio hook in packages/app/src/main.ts):
   * every cue fired so far, oldest first. */
  getCueLog(): { name: string; t: number }[] {
    return this.cueLog.slice();
  }

  /** Test-only: reset the log between assertions/scenarios. */
  clearCueLog(): void {
    this.cueLog = [];
  }

  private logCue(name: string): void {
    this.cueLog.push({ name, t: this.ctx ? this.ctx.currentTime : performance.now() / 1000 });
    if (this.cueLog.length > AudioManager.CUE_LOG_CAP) this.cueLog.shift();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain) this.masterGain.gain.value = computeEffectiveGain(this.muted, this.volume);
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, muted ? '1' : '0');
    } catch {
      // ignore
    }
  }

  toggleMuted(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /** 0..1, default 1. Scales all synthesized and buffer-backed playback
   * gain, persisted independently of `muted` (issue #14). */
  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.masterGain) this.masterGain.gain.value = computeEffectiveGain(this.muted, this.volume);
    try {
      localStorage.setItem(VOLUME_STORAGE_KEY, String(this.volume));
    } catch {
      // ignore
    }
  }

  /** Must be called from within a user-gesture event handler (click/
   * keydown), per browser autoplay policy. Safe to call more than once. */
  initOnGesture(): void {
    if (this.initialized) {
      void this.ctx?.resume();
      return;
    }
    this.initialized = true;
    const Ctor = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext })
      .AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return; // no Web Audio support -- audio is best-effort, never blocks gameplay
    const ctx = new Ctor();
    this.ctx = ctx;
    const mix = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = LIMITER_THRESHOLD_DB;
    limiter.knee.value = 0;
    limiter.ratio.value = LIMITER_RATIO;
    limiter.attack.value = LIMITER_ATTACK_S;
    limiter.release.value = LIMITER_RELEASE_S;
    const trim = ctx.createGain();
    trim.gain.value = LIMITER_TRIM;
    const master = ctx.createGain();
    master.gain.value = computeEffectiveGain(this.muted, this.volume);
    mix.connect(limiter);
    limiter.connect(trim);
    trim.connect(master);
    master.connect(ctx.destination);
    this.mixBus = mix;
    this.masterGain = master;
    this.noiseBuffer = this.buildNoiseBuffer(ctx);
    for (const name of Object.keys(SOUND_FILES) as SoundName[]) void this.load(name);
  }

  private buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
    // 0.4s of white noise is enough to be sliced (via playbackRate/stop)
    // for every noise-mixed hit; built once, deterministic length, never
    // regenerated on the hot path.
    const len = Math.floor(ctx.sampleRate * 0.4);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Deterministic noise (not Math.random()): a cheap fixed LCG seeded
    // with a constant. It never needs to vary run-to-run -- it's a
    // texture source, not an event's identity -- so determinism here is
    // a nice-to-have for reproducible builds, not a sim requirement.
    let s = 0x2f6e2b1;
    for (let i = 0; i < len; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      data[i] = (s / 0x7fffffff) * 2 - 1;
    }
    return buf;
  }

  private async load(name: SoundName): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(name);
    if (cached) return cached;
    const pending = this.loadPromises.get(name);
    if (pending) return pending;
    const promise = this.fetchAndDecode(SOUND_FILES[name]);
    this.loadPromises.set(name, promise);
    const buf = await promise;
    if (buf) {
      this.buffers.set(name, buf);
    } else {
      // A transient fetch or decode failure must not make this cue silent for
      // the rest of the page session. The next play() should retry it.
      if (this.loadPromises.get(name) === promise) this.loadPromises.delete(name);
    }
    return buf;
  }

  private async fetchAndDecode(fileName: string): Promise<AudioBuffer | null> {
    if (!this.ctx) return null;
    try {
      const res = await fetch(`${this.assetBase}${fileName}`);
      if (!res.ok) return null;
      const arr = await res.arrayBuffer();
      return await this.ctx.decodeAudioData(arr);
    } catch {
      return null;
    }
  }

  private pruneFinishedVoices(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.activeVoices = this.activeVoices.filter((v) => v.endsAt > now);
  }

  /** Whether one more voice of `cue` starting at `startsAt` fits under the global cap, the
   * per-cue cap and the same-instant cap; another fighter's cue (`isOwn` false) must also be
   * OTHER_CUE_MIN_INTERVAL_S after the last one admitted. Records that admission. Local-player
   * (`isOwn` true) cues keep a small reserve above MAX_VOICES so crowded non-own hits cannot
   * drown out the player's own cues. */
  private claimVoice(cue: string, startsAt: number, isOwn: boolean | undefined): boolean {
    this.pruneFinishedVoices();
    const globalCap = isOwn === true ? MAX_OWN_VOICES : MAX_VOICES;
    if (this.activeVoices.length >= globalCap) return false;
    const sameCue = this.activeVoices.filter((v) => v.cue === cue);
    const cueCap = cue.startsWith('playHit') ? MAX_HIT_VOICES : MAX_VOICES_PER_CUE;
    if (sameCue.length >= cueCap) return false;
    if (sameCue.filter((v) => v.startsAt === startsAt).length >= MAX_SAME_INSTANT_PER_CUE) return false;
    if (isOwn !== false) return true;
    const lastOther = this.lastOtherCueStartAt.get(cue);
    if (lastOther !== undefined && startsAt - lastOther < OTHER_CUE_MIN_INTERVAL_S) return false;
    this.lastOtherCueStartAt.set(cue, startsAt);
    return true;
  }

  private trackVoice(cue: string, startsAt: number, endsAt: number, stop: () => void): void {
    this.activeVoices.push({ cue, startsAt, endsAt, stop });
  }

  /** Distance/own attenuation applied uniformly across every event type
   * below: the local player's own events read clearly; the other
   * nineteen fighters' events are quieter so a crowded match doesn't
   * collapse into one flat wall of noise. */
  private ownGain(isOwn: boolean | undefined): number {
    return isOwn === false ? 0.4 : 1;
  }

  // -- Synthesized hit / block --------------------------------------

  /** A hit that sounds like what it was: weight, damage, and shield-vs-
   * body all audible, with small deterministic variation. */
  playHit(input: HitSoundInput): void {
    this.logCue('playHit');
    // The local player's own hits get their own budget, so a crowd of distant hits arriving
    // earlier in the same frame can never crowd out the one the player actually caused or took.
    const cue = input.isOwn ? 'playHit:own' : 'playHit';
    if (!this.ctx || !this.mixBus || !this.claimVoice(cue, this.ctx.currentTime, input.isOwn)) return;
    const p = computeHitSoundParams(input);
    const gainMul = this.ownGain(input.isOwn);
    this.playImpactVoice(cue, p, gainMul);
  }

  private playImpactVoice(cue: string, p: HitSoundParams, gainMul: number): void {
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0;
    out.connect(this.mixBus!);

    // Tonal component.
    const osc = ctx.createOscillator();
    osc.type = p.waveform;
    osc.frequency.value = p.freq;
    osc.detune.value = p.detuneCents;
    const oscGain = ctx.createGain();
    oscGain.gain.value = 1 - p.noiseMix;
    osc.connect(oscGain);
    oscGain.connect(out);

    // Noise component (shared buffer, short-lived source node).
    let noise: AudioBufferSourceNode | null = null;
    if (this.noiseBuffer && p.noiseMix > 0) {
      noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const noiseGain = ctx.createGain();
      noiseGain.gain.value = p.noiseMix;
      // A quick lowpass keeps the noise as a "thud" texture, not hiss.
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 400 + (1 - p.noiseMix) * 800;
      noise.connect(lp);
      lp.connect(noiseGain);
      noiseGain.connect(out);
    }

    // Percussive envelope: fast attack, exponential-ish decay over the
    // event's own duration. Bigger hits get a slightly slower attack
    // too (a heavy swing lands with more "thud", not just longer tail).
    const attack = 0.005 + (1 - p.noiseMix) * 0.01;
    out.gain.linearRampToValueAtTime(p.gain * gainMul, now + attack);
    out.gain.exponentialRampToValueAtTime(0.001, now + attack + p.duration);

    osc.start(now);
    osc.stop(now + attack + p.duration + 0.02);
    noise?.start(now);
    noise?.stop(now + attack + p.duration + 0.02);

    // Sub-thump: a short, separately-gained low sine layered under the
    // main hit voice, only for hits strong enough to warrant it
    // (thumpGain is 0 below that threshold, so this whole block is a
    // no-op for jabs and shield blocks -- no extra nodes, no extra
    // voice-count pressure). Own gain node so it can decay on its own,
    // shorter, envelope rather than riding the main one.
    let thumpOsc: OscillatorNode | null = null;
    if (p.thumpGain > 0 && p.thumpDuration > 0) {
      thumpOsc = ctx.createOscillator();
      thumpOsc.type = 'sine';
      thumpOsc.frequency.value = p.thumpFreq;
      const thumpOut = ctx.createGain();
      thumpOut.gain.value = 0;
      thumpOsc.connect(thumpOut);
      thumpOut.connect(this.mixBus!);
      const thumpAttack = 0.004;
      thumpOut.gain.linearRampToValueAtTime(p.thumpGain * gainMul, now + thumpAttack);
      thumpOut.gain.exponentialRampToValueAtTime(0.001, now + thumpAttack + p.thumpDuration);
      thumpOsc.start(now);
      thumpOsc.stop(now + thumpAttack + p.thumpDuration + 0.02);
    }

    const endsAt = now + attack + p.duration + 0.03;
    this.trackVoice(cue, now, endsAt, () => {
      try {
        osc.stop();
        noise?.stop();
        thumpOsc?.stop();
      } catch {
        // already stopped
      }
    });
  }

  // -- Short synthesized stingers -----------------------------------

  private playTone(
    cue: string,
    freq: number,
    duration: number,
    gain: number,
    isOwn: boolean | undefined,
    waveform: OscillatorType = 'sine',
  ): void {
    if (!this.ctx || !this.mixBus || !this.claimVoice(cue, this.ctx.currentTime, isOwn)) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = waveform;
    osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = 0;
    osc.connect(g);
    g.connect(this.mixBus);
    const gainMul = this.ownGain(isOwn);
    g.gain.linearRampToValueAtTime(gain * gainMul, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.start(now);
    osc.stop(now + duration + 0.02);
    this.trackVoice(cue, now, now + duration + 0.03, () => { try { osc.stop(); } catch { /* noop */ } });
  }

  /** Two-note descending or ascending chirp -- cheap way to make an
   * up/down or a positive/negative event feel distinct from a single
   * tone. `rising` true = good news (item spawn, victory build); false
   * = bad news (elimination, hazard incoming). */
  private playChirp(cue: string, baseFreq: number, rising: boolean, duration: number, gain: number, isOwn?: boolean): void {
    if (!this.ctx || !this.mixBus || !this.claimVoice(cue, this.ctx.currentTime, isOwn)) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    const f0 = rising ? baseFreq : baseFreq * 1.5;
    const f1 = rising ? baseFreq * 1.5 : baseFreq;
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.linearRampToValueAtTime(f1, now + duration);
    const g = ctx.createGain();
    g.gain.value = 0;
    osc.connect(g);
    g.connect(this.mixBus);
    const gainMul = this.ownGain(isOwn);
    g.gain.linearRampToValueAtTime(gain * gainMul, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.start(now);
    osc.stop(now + duration + 0.02);
    this.trackVoice(cue, now, now + duration + 0.03, () => { try { osc.stop(); } catch { /* noop */ } });
  }

  /** The local player just knocked someone out: low boom plus a bright amber-register ping. */
  playKnockout(): void {
    this.logCue('playKnockout');
    this.playTone('playKnockout', 70, 0.35, 0.8, true, 'sine');
    this.playChirp('playKnockout', 880, true, 0.22, 0.45, true);
  }

  /** Own elimination: a longer, lower descending chirp. Someone else's:
   * a shorter, quieter one -- the player still learns "a fighter just
   * went out" without it fighting for attention against their own game. */
  playElimination(isOwn: boolean): void {
    this.logCue('playElimination');
    if (isOwn) this.playChirp('playElimination', 220, false, 0.5, 0.65, true);
    else this.playChirp('playElimination', 300, false, 0.28, 0.3, false);
  }

  /** Arena boundary shrinking -- a slow, ominous rising drone. Played
   * once per shrink-warning crossing (caller debounces), not continuously. */
  playArenaShrink(): void {
    this.logCue('playArenaShrink');
    this.playTone('playArenaShrink', 90, 0.9, 0.35, undefined, 'sawtooth');
  }

  /** An item has appeared on stage. */
  playItemSpawn(): void {
    this.logCue('playItemSpawn');
    this.playChirp('playItemSpawn', 500, true, 0.18, 0.35);
  }

  /** An item was picked up (distinct from spawn: quicker, higher). */
  playItemPickup(isOwn?: boolean): void {
    this.logCue('playItemPickup');
    this.playChirp('playItemPickup', 700, true, 0.12, 0.4, isOwn);
  }

  /** An item was used/detonated. */
  playItemUse(isOwn?: boolean): void {
    this.logCue('playItemUse');
    this.playHit({ damage: 12, strength: 0.8, weight: 100, isOwn });
  }

  /** A hazard is about to land -- sharp, urgent, attention-grabbing.
   * Always played at full own-gain regardless of isOwn since a hazard
   * warning that's easy to miss defeats its purpose; distance
   * attenuation still applies to *other* fighters' warnings so the
   * player's own incoming danger is never buried by everyone else's. */
  playHazardWarning(isOwn: boolean): void {
    this.logCue('playHazardWarning');
    this.playChirp('playHazardWarning', 650, false, 0.15, isOwn ? 0.55 : 0.2, isOwn);
  }

  /** Repeating low pulse for actually taking ring (out-of-bounds) damage, distinct from the
   * single rising playHazardWarning chirp that announces crossing into danger. Caller throttles
   * how often this fires (roughly once per 0.3s while inRingDanger stays true) so it reads as a
   * damage-over-time alarm, not a continuous drone. The local player's pulses form a streak:
   * each one is a little quieter than the last, down to a floor, and a gap of more than
   * RING_DAMAGE_STREAK_RESET_S starts a new streak at full gain (computeRingDamageParams, #277).
   * Still a plain playTone voice: mix bus, voice limits and master volume as before. */
  playRingDamage(isOwn: boolean): void {
    this.logCue('playRingDamage');
    if (!this.ctx) return;
    let pulseIndex = 0;
    if (isOwn) {
      const now = this.ctx.currentTime;
      this.ownRingPulseIndex = now - this.lastOwnRingPulseAt > RING_DAMAGE_STREAK_RESET_S ? 0 : this.ownRingPulseIndex + 1;
      this.lastOwnRingPulseAt = now;
      pulseIndex = this.ownRingPulseIndex;
    }
    const p = computeRingDamageParams({ isOwn, pulseIndex });
    this.playTone('playRingDamage', p.freq, p.duration, p.gain, isOwn, p.waveform);
  }

  /** Pre-match countdown beep: a short flat tone for 3/2/1, a higher, longer one for GO. */
  playCountdownBeep(isGo: boolean): void {
    this.logCue('playCountdownBeep');
    if (isGo) this.playTone('playCountdownBeep', 880, 0.35, 0.5, true, 'square');
    else this.playTone('playCountdownBeep', 440, 0.12, 0.4, true, 'square');
  }

  /** Down to the final two fighters -- a distinct rising two-note cue,
   * played once. */
  playFinalTwo(): void {
    this.logCue('playFinalTwo');
    this.playChirp('playFinalTwo', 440, true, 0.35, 0.5);
  }

  /** Victory -- a bright ascending flourish (three quick tones). */
  playVictory(): void {
    this.logCue('playVictory');
    if (!this.ctx) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    [440, 550, 660].forEach((freq, i) => {
      const t = now + i * 0.09;
      if (!this.claimVoice('playVictory', t, undefined)) return;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = 0;
      osc.connect(g);
      g.connect(this.mixBus!);
      g.gain.linearRampToValueAtTime(0.5, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.start(t);
      osc.stop(t + 0.4);
      this.trackVoice('playVictory', t, t + 0.4, () => { try { osc.stop(); } catch { /* noop */ } });
    });
  }

  playJump(isOwn?: boolean): void {
    this.logCue('playJump');
    this.playChirp('playJump', 380, true, 0.08, 0.3, isOwn);
  }

  playBlock(isOwn?: boolean): void {
    this.logCue('playBlock');
    this.playHit({ damage: 0, strength: 0.5, isShield: true, isOwn });
  }

  // -- Buffer-backed long/textured sounds ----------------------------

  /** Play a one-shot decoded WAV (match_start/match_end only -- see the
   * file header for why these two stay pre-baked). */
  play(name: SoundName, opts: PlayOptions = {}): void {
    this.logCue(name);
    if (!this.ctx || !this.mixBus || !this.claimVoice(name, this.ctx.currentTime, undefined)) return;
    const buf = this.buffers.get(name);
    if (!buf) {
      void this.load(name);
      return;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = opts.rate ?? 1;
    const gain = this.ctx.createGain();
    gain.gain.value = Math.max(0, Math.min(1, opts.gain ?? 1));
    src.connect(gain);
    gain.connect(this.mixBus);
    const now = this.ctx.currentTime;
    const endsAt = now + buf.duration / (opts.rate ?? 1) + 0.05;
    src.addEventListener('ended', () => {
      const idx = this.activeVoices.findIndex((v) => v.endsAt === endsAt);
      if (idx >= 0) this.activeVoices.splice(idx, 1);
    });
    src.start();
    this.trackVoice(name, now, endsAt, () => { try { src.stop(); } catch { /* noop */ } });
  }

  /** Starts the pre-match lobby loop (start screen + waiting screen).
   * Presentation-only, like every other sound here: it is never started
   * or stopped by anything the sim reports, only by the app's own
   * screen-state transitions (see packages/app/src/main.ts's
   * pauseLobbyMusic/resumeLobbyMusic). Safe to call more than once --
   * a second call while already playing is a no-op, matching
   * initOnGesture's "safe to call repeatedly" contract so callers never
   * need to track whether they already asked for it. Runs through the
   * same mix bus and master gain as everything else, so the existing mute
   * control and volume slider apply to it with no special-casing, and
   * "Reset to defaults" needs no lobby-music-specific code at all. */
  startLobbyMusic(): void {
    if (!this.ctx || !this.mixBus || this.lobbyMusicSource) return;
    if (!this.lobbyMusicEnabled) return;
    const generation = this.lobbyMusicGeneration;
    void (async () => {
      if (!this.ctx || this.lobbyMusicSource || !this.lobbyMusicEnabled) return;
      const buf = this.lobbyMusicBuffer ?? (await this.fetchAndDecode(LOBBY_LOOP_FILE));
      if (!buf || generation !== this.lobbyMusicGeneration) return;
      if (!this.ctx || !this.mixBus || this.lobbyMusicSource || !this.lobbyMusicEnabled) return;
      this.lobbyMusicBuffer = buf;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = this.ctx.createGain();
      gain.gain.value = LOBBY_MUSIC_GAIN;
      src.connect(gain);
      gain.connect(this.mixBus);
      src.start();
      this.lobbyMusicSource = src;
      this.lobbyMusicGain = gain;
    })();
  }

  /** Stops the lobby loop immediately (no fade) the instant a match
   * actually starts, so it never fights the match's own sound design --
   * see the binding rule in packages/audio's file header and the wiki
   * page "Game Feel, Audio, and Reconnection". Safe to call when it
   * isn't playing. */
  stopLobbyMusic(): void {
    this.lobbyMusicGeneration++;
    this.lobbyMusicSource?.stop();
    this.lobbyMusicSource = null;
    this.lobbyMusicGain = null;
  }

  /** Test/dev-only: whether the lobby loop is currently the thing
   * generating sound, so a regression test can assert the match-start
   * transition actually silenced it rather than just calling the method
   * and hoping. */
  get isLobbyMusicPlaying(): boolean {
    return this.lobbyMusicSource !== null;
  }
}
