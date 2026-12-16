/**
 * Bash Fighter wire protocol.
 *
 * Two channels over one WebSocket:
 *
 *  - Control messages are JSON text frames. They are infrequent (join, match
 *    start, elimination, match end), so legibility is worth more than bytes,
 *    and being able to read them in a browser's network tab is a real debugging
 *    advantage for contributors.
 *  - Inputs and snapshots are binary frames. These are the hot path: inputs go
 *    up at 60Hz and snapshots come down at SNAPSHOT_HZ, so every byte is
 *    multiplied by the tick rate and the player count.
 *
 * Both sides must agree on PROTOCOL_VERSION. A mismatch is refused at the
 * handshake with an explicit error rather than allowed to desync silently,
 * which is the single most confusing failure mode a deterministic netcode can
 * have: play looks fine for a few seconds and then two clients disagree about
 * reality with no error anywhere.
 */

export type { HelloMessage, ClientSessionProfile } from './protocol/hello.ts';
export {
  MAX_NAME_LENGTH,
  JOIN_CODE_ALPHABET,
  JOIN_CODE_LENGTH,
  sanitiseJoinCode,
  sanitiseName,
  dedupeName,
} from './protocol/hello.ts';
export type { SessionReportMessage } from './protocol/session-report.ts';
export {
  SLOW_FRAME_THRESHOLD_MS,
  SLOW_FRAME_BUCKET_COUNT,
  FRAME_HISTOGRAM_BOUNDARIES_MS,
  FRAME_HISTOGRAM_BUCKET_COUNT,
} from './protocol/session-report.ts';
export type {
  SpectateMessage,
  PongMessage,
  StartNowMessage,
  ClientControlMessage,
  WelcomeMessage,
  LobbyMessage,
  MatchStartMessage,
  EliminatedMessage,
  MatchEndMessage,
  ErrorMessage,
  PingMessage,
  ServerControlMessage,
} from './protocol/match.ts';
export {
  MAX_CONTROL_MESSAGE_BYTES,
  MAX_SESSION_REPORT_BYTES,
  parseClientControl,
} from './protocol/match.ts';

/** Bumped to 4 for control feel (input buffer, coyote time, short hop,
 *  fast-fall): the sim gained six fighter state fields and new jump/fall
 *  rules, so client prediction from an older build would disagree with the
 *  server. No wire framing changed.
 *
 *  Bumped to 3 for delta-compressed snapshots (2026-09-11): the server may
 *  now send a `SNAPSHOT_DELTA` binary frame instead of a full `SNAPSHOT`,
 *  see "Binary: snapshot delta" below and the "Bandwidth Reduction Pass
 *  2026-09-11" wiki page. A mismatch is still refused explicitly at the
 *  handshake rather than silently misbehaving -- see the module comment
 *  above. (Was bumped to 2 for resume-token reconnection support.) */
export const PROTOCOL_VERSION = 4;

/** Snapshots per second sent to each client. The sim runs at 60Hz; clients
 *  interpolate between snapshots and predict their own fighter, so the
 *  broadcast rate can be well below the tick rate. */
export const SNAPSHOT_HZ = 20;

/** Binary frame discriminators (first byte of a binary frame). */
export const BinaryTag = {
  INPUT: 1,
  SNAPSHOT: 2,
  /** A delta against a previously-sent full SNAPSHOT for this same
   *  connection, see "Binary: snapshot delta" below. */
  SNAPSHOT_DELTA: 3,
} as const;

/** How many snapshots between forced full keyframes, per connection. Bounds
 *  how stale a client's baseline can ever get after a dropped delta or a
 *  reconnect: at 20Hz this is once per second. Also the periodic resync
 *  safety net flagged in the original design as future work -- see
 *  [[Netcode Design Part 2: Bandwidth and State Sync]]. */
export const KEYFRAME_INTERVAL_SNAPSHOTS = 20;

// ---------------------------------------------------------------------------
// Binary: input (client -> server)
// ---------------------------------------------------------------------------

/** tag(1) + tick(4) + buttons(2) + stickX(4) + stickY(4) = 15 bytes. */
export const INPUT_FRAME_BYTES = 15;

export interface WireInput {
  /** The tick this input is intended for. Lets the server reject inputs that
   *  arrive impossibly early, and place late ones correctly. */
  tick: number;
  buttons: number;
  stickX: number;
  stickY: number;
}

export function encodeInput(input: WireInput): Uint8Array {
  const buf = new ArrayBuffer(INPUT_FRAME_BYTES);
  const view = new DataView(buf);
  view.setUint8(0, BinaryTag.INPUT);
  view.setUint32(1, input.tick >>> 0, true);
  view.setUint16(5, input.buttons & 0xffff, true);
  view.setInt32(7, input.stickX | 0, true);
  view.setInt32(11, input.stickY | 0, true);
  return new Uint8Array(buf);
}

/** One full stick deflection in sim fixed-point (1 << 16). The sim never
 *  produces more, so anything larger on the wire is a hostile client. */
export const STICK_MAX = 1 << 16;

function clampStick(v: number): number {
  return v > STICK_MAX ? STICK_MAX : v < -STICK_MAX ? -STICK_MAX : v;
}

/** Returns null for anything malformed. Callers must treat clients as hostile:
 *  a bad frame closes the connection, it never reaches the sim. */
export function decodeInput(bytes: Uint8Array): WireInput | null {
  if (bytes.byteLength !== INPUT_FRAME_BYTES) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== BinaryTag.INPUT) return null;
  return {
    tick: view.getUint32(1, true),
    buttons: view.getUint16(5, true),
    stickX: clampStick(view.getInt32(7, true)),
    stickY: clampStick(view.getInt32(11, true)),
  };
}

// ---------------------------------------------------------------------------
// Binary: snapshot (server -> client)
// ---------------------------------------------------------------------------

/** tag(1) + tick(4) + ackedInputTick(4) = 9 bytes, then the Int32 state words. */
export const SNAPSHOT_HEADER_BYTES = 9;

export interface WireSnapshot {
  tick: number;
  /** The most recent input tick the server has received from this client.
   *  The client uses it to discard inputs it no longer needs to re-apply. */
  ackedInputTick: number;
  state: Int32Array;
}

export function encodeSnapshot(snapshot: WireSnapshot): Uint8Array {
  const words = snapshot.state.length;
  const out = new Uint8Array(SNAPSHOT_HEADER_BYTES + words * 4);
  const view = new DataView(out.buffer);
  view.setUint8(0, BinaryTag.SNAPSHOT);
  view.setUint32(1, snapshot.tick >>> 0, true);
  view.setUint32(5, snapshot.ackedInputTick >>> 0, true);
  // Copy word by word with an explicit little-endian write rather than a
  // typed-array set: the state buffer's byte order must not depend on the
  // endianness of whichever machine the server happens to run on.
  for (let i = 0; i < words; i++) {
    view.setInt32(SNAPSHOT_HEADER_BYTES + i * 4, snapshot.state[i] as number, true);
  }
  return out;
}

export function decodeSnapshot(bytes: Uint8Array): WireSnapshot | null {
  if (bytes.byteLength < SNAPSHOT_HEADER_BYTES) return null;
  const payload = bytes.byteLength - SNAPSHOT_HEADER_BYTES;
  if (payload % 4 !== 0) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== BinaryTag.SNAPSHOT) return null;
  const words = payload / 4;
  const state = new Int32Array(words);
  for (let i = 0; i < words; i++) {
    state[i] = view.getInt32(SNAPSHOT_HEADER_BYTES + i * 4, true);
  }
  return {
    tick: view.getUint32(1, true),
    ackedInputTick: view.getUint32(5, true),
    state,
  };
}

// ---------------------------------------------------------------------------
// Binary: snapshot delta (server -> client)
//
// A delta is always relative to a specific previously-sent full SNAPSHOT for
// THIS connection (identified by baseTick), never to another delta -- this
// keeps reconstruction a single step (copy the last full state, apply
// changed words) instead of a chain that a single dropped frame could break
// silently. If a client's decoder doesn't recognise baseTick as its current
// baseline (never received that keyframe, or has since applied a different
// one), it must discard the delta and wait for the next periodic full
// keyframe (KEYFRAME_INTERVAL_SNAPSHOTS) rather than guess -- see
// SnapshotStreamDecoder below, which is the only supported way to consume
// this frame type.
// ---------------------------------------------------------------------------

/** tag(1) + tick(4) + ackedInputTick(4) + baseTick(4) + changedCount(2) =
 *  15 bytes, then changedCount * (index(2) + value(4)) = 6 bytes/change. */
export const SNAPSHOT_DELTA_HEADER_BYTES = 15;

export interface WireSnapshotDelta {
  tick: number;
  ackedInputTick: number;
  /** The tick of the full SNAPSHOT this delta is relative to. */
  baseTick: number;
  changed: Array<{ index: number; value: number }>;
}

export function encodeSnapshotDelta(delta: WireSnapshotDelta): Uint8Array {
  const n = delta.changed.length;
  const out = new Uint8Array(SNAPSHOT_DELTA_HEADER_BYTES + n * 6);
  const view = new DataView(out.buffer);
  view.setUint8(0, BinaryTag.SNAPSHOT_DELTA);
  view.setUint32(1, delta.tick >>> 0, true);
  view.setUint32(5, delta.ackedInputTick >>> 0, true);
  view.setUint32(9, delta.baseTick >>> 0, true);
  view.setUint16(13, n, true);
  let off = SNAPSHOT_DELTA_HEADER_BYTES;
  for (const c of delta.changed) {
    view.setUint16(off, c.index, true);
    view.setInt32(off + 2, c.value, true);
    off += 6;
  }
  return out;
}

export function decodeSnapshotDelta(bytes: Uint8Array): WireSnapshotDelta | null {
  if (bytes.byteLength < SNAPSHOT_DELTA_HEADER_BYTES) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== BinaryTag.SNAPSHOT_DELTA) return null;
  const n = view.getUint16(13, true);
  if (bytes.byteLength !== SNAPSHOT_DELTA_HEADER_BYTES + n * 6) return null;
  const changed: Array<{ index: number; value: number }> = [];
  let off = SNAPSHOT_DELTA_HEADER_BYTES;
  for (let i = 0; i < n; i++) {
    changed.push({ index: view.getUint16(off, true), value: view.getInt32(off + 2, true) });
    off += 6;
  }
  return {
    tick: view.getUint32(1, true),
    ackedInputTick: view.getUint32(5, true),
    baseTick: view.getUint32(9, true),
    changed,
  };
}

/** Server-side helper: turns a stream of full state buffers for one
 *  connection into full keyframes + deltas, per the scheme above. One
 *  instance per connection -- state is per-recipient by design, since two
 *  clients can be at different points in the stream (e.g. one just
 *  reconnected). */
export class SnapshotStreamEncoder {
  private lastSentState: Int32Array | null = null;
  private lastSentTick: number | null = null;
  private sinceKeyframe = 0;

  /** Forces the next call to encode() to be a full keyframe. Call this on a
   *  fresh/resumed connection so its first frame is never a delta against a
   *  baseline the client cannot possibly have. */
  reset(): void {
    this.lastSentState = null;
    this.lastSentTick = null;
    this.sinceKeyframe = 0;
  }

  encode(tick: number, ackedInputTick: number, state: Int32Array): Uint8Array {
    const needsKeyframe =
      this.lastSentState === null ||
      this.lastSentTick === null ||
      this.lastSentState.length !== state.length ||
      this.sinceKeyframe >= KEYFRAME_INTERVAL_SNAPSHOTS;
    if (needsKeyframe) {
      this.sinceKeyframe = 0;
      this.lastSentState = state.slice();
      this.lastSentTick = tick;
      return encodeSnapshot({ tick, ackedInputTick, state });
    }
    const baseTick = this.lastSentTick as number;
    const prev = this.lastSentState as Int32Array;
    const changed: Array<{ index: number; value: number }> = [];
    for (let i = 0; i < state.length; i++) {
      if (state[i] !== prev[i]) changed.push({ index: i, value: state[i] as number });
    }
    this.sinceKeyframe += 1;
    this.lastSentState = state.slice();
    this.lastSentTick = tick;
    return encodeSnapshotDelta({ tick, ackedInputTick, baseTick, changed });
  }
}

/** Client-side helper: the exact inverse of SnapshotStreamEncoder. Feed it
 *  every binary snapshot frame in arrival order; it hands back a
 *  reconstructed full WireSnapshot, or null if the frame could not be
 *  applied (malformed, or a delta whose baseTick isn't the decoder's
 *  current baseline -- e.g. after a dropped frame). Returning null rather
 *  than guessing is deliberate: the caller simply skips that tick's update
 *  and picks back up cleanly on the next full keyframe, at most
 *  KEYFRAME_INTERVAL_SNAPSHOTS away -- it never risks applying a delta to
 *  the wrong base and drifting from the server. */
export class SnapshotStreamDecoder {
  private lastState: Int32Array | null = null;
  private lastTick: number | null = null;

  decode(bytes: Uint8Array): WireSnapshot | null {
    if (bytes.byteLength === 0) return null;
    const tag = bytes[0];
    if (tag === BinaryTag.SNAPSHOT) {
      const snap = decodeSnapshot(bytes);
      if (!snap) return null;
      this.lastState = snap.state.slice();
      this.lastTick = snap.tick;
      return snap;
    }
    if (tag === BinaryTag.SNAPSHOT_DELTA) {
      const delta = decodeSnapshotDelta(bytes);
      if (!delta) return null;
      if (this.lastState === null || this.lastTick !== delta.baseTick) {
        // Unknown or stale baseline (never got the keyframe this delta is
        // relative to, or missed a frame since) -- drop it and wait for the
        // next full keyframe rather than reconstructing from a guess.
        return null;
      }
      const state = this.lastState.slice();
      for (const c of delta.changed) state[c.index] = c.value;
      this.lastState = state;
      this.lastTick = delta.tick;
      return { tick: delta.tick, ackedInputTick: delta.ackedInputTick, state };
    }
    return null;
  }
}
