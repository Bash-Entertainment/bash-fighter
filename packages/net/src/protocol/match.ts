import { sanitiseClientProfile, sanitiseJoinCode, sanitiseName } from './hello.ts';
import { sanitiseSessionReport } from './session-report.ts';
import type { HelloMessage } from './hello.ts';
import type { SessionReportMessage } from './session-report.ts';

export interface SpectateMessage {
  t: 'spectate';
}

export interface PongMessage {
  t: 'pong';
  /** Echo of the server's ping id, for round-trip measurement. */
  id: number;
}

/** Sent by a client sitting in a lobby who wants the match to start right
 *  now instead of waiting out the countdown/bot-fill grace period -- the
 *  "Start now" control on the waiting screen. The server only honours this
 *  from a connection holding an actual seat in that lobby (never a
 *  spectator, never a stranger to the match), and treats it as a no-op
 *  once the match has left the lobby phase, so it's safe to send more
 *  than once (e.g. a double click). Remaining empty seats are filled with
 *  bots exactly as the normal bot-fill timer would. */
export interface StartNowMessage {
  t: 'startNow';
}

export type ClientControlMessage =
  | HelloMessage
  | SpectateMessage
  | PongMessage
  | StartNowMessage
  | SessionReportMessage;

// ---------------------------------------------------------------------------
// Control messages: server -> client
// ---------------------------------------------------------------------------

export interface WelcomeMessage {
  t: 'welcome';
  protocolVersion: number;
  /** Opaque connection id, for logs and reconnection. */
  clientId: string;
  /** Fighter slot in the match, or -1 for a pure spectator. */
  slot: number;
  matchId: string;
  /** Opaque resume token for this seat, or null for a pure spectator (a
   *  spectator holds no reclaimable seat). Present it in a later `hello`'s
   *  `resume` field to reclaim this exact seat after a disconnect, as long
   *  as the seat is still within its grace window. Generated with
   *  crypto.randomBytes server-side -- not derivable from slot or matchId. */
  resumeToken: string | null;
  /** True when this welcome is the result of successfully reclaiming a
   *  disconnected seat via a resume token, so the client knows to treat
   *  this as "you're back" rather than "you're new". */
  resumed: boolean;
  /** Echoes the join code of the coded lobby this seat actually landed in
   *  (see HelloMessage.joinCode), so the client can display the code truly
   *  in play -- e.g. a stale/expired code lands the joiner in a fresh
   *  coded lobby under the same code, or a code collision lands two
   *  unrelated groups in one lobby -- rather than assuming its own
   *  requested code was honoured verbatim. Absent for an uncoded public
   *  lobby. */
  joinCode?: string;
}

/** Sent while a match is filling, so the client can show something honest
 *  instead of a blank screen. */
export interface LobbyMessage {
  t: 'lobby';
  players: number;
  /** Slots the match will start with once full. */
  capacity: number;
  /** Minimum players needed to start early. */
  minimum: number;
  /** Ticks until the match starts anyway, or -1 if no deadline is known
   *  yet (a match with nobody in it, which never actually gets sent).
   *  Covers both reasons a lobby ever ends: the post-minimum countdown
   *  AND the bot-fill grace period a lone player sits in before bots pad
   *  the rest of the lobby -- whichever is sooner. Computed server-side
   *  from a wall-clock deadline each time this message is sent, so it's
   *  always accurate even across broadcast gaps; the client may still
   *  tick it down locally between messages for a smooth display. */
  countdownTicks: number;
  names: string[];
  /** Plain-language name of the mode this lobby's match will run, e.g.
   *  "Battle Royale: last fighter standing wins" or "Timed Brawl: most
   *  knockouts in 90 seconds wins" (2026-09-11, mode rotation launch --
   *  see server/src/mode-rotation.ts's modeDisplayName). Never the raw
   *  internal identifier ('timedKO'/'battleRoyale'): a player must be
   *  told what they are about to play in words, before it matters.
   *  Optional so an older server that predates rotation still parses. */
  modeName?: string;
}

export interface MatchStartMessage {
  t: 'matchStart';
  matchId: string;
  /** PRNG seed. Every client builds an identical Sim from this. */
  seed: number;
  numFighters: number;
  /** Which fighter this client controls, or -1 when spectating. */
  slot: number;
  /** Serialised match settings (win condition, stocks, time limit). */
  settings: unknown;
  /** Identifier of the arena in @bash-fighter/content. */
  arenaId: string;
  names: string[];
  /** Character id (from @bash-fighter/content's roster) for each seat, in
   *  slot order -- parallel array to `names`. Lets every client build a
   *  local Sim with the exact same per-slot CharacterData the server used,
   *  which is load-bearing for determinism (character weight affects
   *  knockback) and for rendering the right silhouette for remote
   *  fighters. Always present and always resolved server-side (never
   *  'unknown'), so older clients that ignore it lose nothing and newer
   *  clients never need a fallback for this field specifically. */
  characterIds: string[];
}

export interface EliminatedMessage {
  t: 'eliminated';
  slot: number;
  placement: number;
  tick: number;
}

export interface MatchEndMessage {
  t: 'matchEnd';
  /** Winning slot, or null for no winner (everyone eliminated on the same
   *  tick, which a simultaneous KO can genuinely produce). */
  winner: number | null;
  /** Slots in finishing order, best first. */
  leaderboard: number[];
  tick: number;
  /** true if the sim itself decided the match (a real winner, or a
   *  genuine simultaneous-KO draw); false if every human seat left and
   *  the server tore an unfinished bot-only fight down early to stop
   *  paying for it (see isAbandonedByHumans in server/src/match.ts). An
   *  already-eliminated player should still get a real result screen
   *  when resolved is true -- only the early-teardown case is noise that
   *  has nothing to do with the match they actually played. Added
   *  2026-09-09, see wiki 'End-of-Match Screen Missing Entirely'. */
  resolved: boolean;
}

export interface ErrorMessage {
  t: 'error';
  code:
    | 'protocol_mismatch'
    | 'no_match_to_spectate'
    | 'lobby_closed'
    | 'bad_message'
    | 'match_full'
    | 'server_error'
    | 'resume_invalid'
    | 'resume_expired'
    | 'resume_seat_taken';
  message: string;
}

export interface PingMessage {
  t: 'ping';
  id: number;
}

export type ServerControlMessage =
  | WelcomeMessage
  | LobbyMessage
  | MatchStartMessage
  | EliminatedMessage
  | MatchEndMessage
  | ErrorMessage
  | PingMessage;

function sanitiseMatchesPlayed(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || !Number.isInteger(value)) return undefined;
  if (value < 0) return undefined;
  return Math.min(99, value);
}

function clampCappedString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim();
  if (cleaned.length === 0) return undefined;
  return cleaned.slice(0, maxLength);
}

// ---------------------------------------------------------------------------
// Control message parsing
// ---------------------------------------------------------------------------

/** Parse a JSON text frame from a client. Returns null for anything that is
 *  not a recognised, well-formed message. Never throws. */
/** Most control messages are tiny. `sessionReport` is not: it carries the
 * per-session telemetry fields and legitimately runs to a couple of KB, and
 * it grows every time we add a measurement. A single shared 512-byte cap
 * silently rejected every real session report (and the server then closed
 * the socket), so the cap is per-message-type. */
export const MAX_CONTROL_MESSAGE_BYTES = 512;
export const MAX_SESSION_REPORT_BYTES = 8192;

export function parseClientControl(text: string): ClientControlMessage | null {
  if (text.length > MAX_SESSION_REPORT_BYTES) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const obj = raw as Record<string, unknown>;
  if (obj.t !== 'sessionReport' && text.length > MAX_CONTROL_MESSAGE_BYTES) return null;
  switch (obj.t) {
    case 'hello': {
      if (typeof obj.protocolVersion !== 'number') return null;
      if (typeof obj.name !== 'string') return null;
      const resume = typeof obj.resume === 'string' && obj.resume.length > 0 ? obj.resume : undefined;
      const characterId =
        typeof obj.characterId === 'string' && obj.characterId.length > 0 ? obj.characterId : undefined;
      const profile = sanitiseClientProfile(obj.profile);
      // Dev-only stage pin (see HelloMessage.arena). Same sanitising
      // convention as the rest of this boundary: dropped entirely if
      // absent or unusable, never trusted beyond the length clamp --
      // registry validation happens server-side.
      const arena = clampCappedString(obj.arena, 64);
      const joinCode = sanitiseJoinCode(obj.joinCode);
      const matchesPlayed = sanitiseMatchesPlayed(obj.matchesPlayed);
      return {
        t: 'hello',
        protocolVersion: obj.protocolVersion,
        name: sanitiseName(obj.name),
        ...(resume ? { resume } : {}),
        ...(characterId ? { characterId } : {}),
        ...(profile ? { profile } : {}),
        ...(arena ? { arena } : {}),
        ...(typeof obj.requeued === 'boolean' ? { requeued: obj.requeued } : {}),
        ...(matchesPlayed !== undefined ? { matchesPlayed } : {}),
        ...(joinCode ? { joinCode } : {}),
        ...(obj.spectate === true ? { spectate: true } : {}),
      };
    }
    case 'spectate':
      return { t: 'spectate' };
    case 'startNow':
      return { t: 'startNow' };
    case 'pong':
      if (typeof obj.id !== 'number') return null;
      return { t: 'pong', id: obj.id };
    case 'sessionReport':
      return sanitiseSessionReport(obj);
    default:
      return null;
  }
}
