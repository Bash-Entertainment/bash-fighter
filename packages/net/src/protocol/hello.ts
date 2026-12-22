/** Client hello and its optional session-scoped profile. */

export interface HelloMessage {
  t: 'hello';
  protocolVersion: number;
  /** Display name. Server sanitises and truncates; never trusted. */
  name: string;
  /** Opaque resume token from a previous `welcome`, presented to reclaim a
   *  disconnected seat in an in-progress (or just-ended) match instead of
   *  joining a fresh lobby. Absent for a normal new join. Unguessable --
   *  see server/src/match.ts's token generation -- so presenting one is the
   *  ONLY way to reclaim a seat; there is no other path that hands a seat
   *  back based on slot number or match id alone. */
  resume?: string;
  /** Requested character id from @bash-fighter/content's roster (e.g.
   *  'placeholder', 'ballast'). Optional and defaults to the placeholder
   *  character server-side -- required for backward compatibility with
   *  any client built before character selection existed. Unrecognised
   *  ids are also treated as absent by the server, never rejected. */
  characterId?: string;
  /** Small, non-identifying client environment snapshot -- added for the
   *  engagement-telemetry work (2026-09-13, see docs/MEASUREMENT.md) so a
   *  `[sessionEnd]` log line can tell "no touch support" and "tiny
   *  viewport" apart from a plain fun/pacing loss. Exactly the same
   *  fields/conventions as `FeedbackContext` in server/src/feedback.ts:
   *  no IP, no user agent, no persistent id, nothing that survives past
   *  this one connection. Optional so an older client that predates this
   *  still parses as a normal hello. */
  profile?: ClientSessionProfile;
  /** True when this connection was opened by a "Play again"/rematch action
   *  rather than from the start screen. The end-of-session report carries the
   *  same flag, but a player who is auto-requeued never unloads the page and
   *  so may send no report at all -- and that is exactly the case we are
   *  trying to count. Stating it at join time makes every seat's record able
   *  to say whether it began a visit or continued one. */
  requeued?: boolean;
  /** Tapered first-matches knockout boost (2026-09-26, see
   *  packages/app/src/matches-played.ts): how many matches this browser
   *  has already played, from a localStorage counter. Sanitised
   *  server-side to an integer clamped to 0..99; absent or out-of-range
   *  is treated as unknown and falls back to the requeued-based
   *  behaviour (requeued=false -> 0, requeued=true -> treated as >=1).
   *  Self-reported and reset by clearing site storage, so it is a
   *  balance nudge, never trusted for anything security-sensitive. */
  matchesPlayed?: number;
  /** Dev-only stage pin request: the id of a registered arena (see
   *  @bash-fighter/content's ALL_ARENAS) the client asks the server to
   *  pin this match's stage to, instead of the seeded pick. The client
   *  only ever sends this from a dev build with `?arena=<id>` in the URL
   *  -- and the server only ever HONOURS it when explicitly opted in via
   *  the MATCH_ARENA_OVERRIDE env var, so a production server ignores it
   *  no matter what a client sends. Unknown to older servers, which drop
   *  it like any other unrecognised field: the version handshake is
   *  untouched. Sanitised like every other client-supplied string and
   *  validated against the registry server-side. */
  arena?: string;
  /** Shareable-lobby-link join code (see [[Shareable lobby links]]), e.g.
   *  "ABCD". Client-generated -- there is no server allocation handshake --
   *  and sanitised the same way as everything else at this boundary:
   *  uppercased, restricted to JOIN_CODE_ALPHABET, and dropped entirely
   *  (never truncated or padded) unless exactly JOIN_CODE_LENGTH characters
   *  survive. Absent for a normal public-lobby join. */
  joinCode?: string;
  /** True when this connection is a pure spectate-by-link request (see
   *  [[Spectate by link]], ?watch=CODE): never creates or occupies a
   *  seat. `joinCode` above is then read as "the coded match to watch",
   *  not "the coded lobby to join" -- the server never calls joinLobby
   *  for a spectate hello. Absent/false for every ordinary join. */
  spectate?: boolean;
}

/** See HelloMessage.profile. Match-scoped, non-identifying: whether a
 *  touch input source is active, the viewport size, and the build sha the
 *  client was served -- nothing that identifies a person or survives
 *  across sessions. */
export interface ClientSessionProfile {
  touchActive?: boolean;
  viewportWidth?: number;
  viewportHeight?: number;
  buildSha?: string;
  /** Self-declared QA hint, set only when the client was opened with
   *  `?qa=1` (see docs/MEASUREMENT.md). This is a HINT, not proof: a real
   *  player could set the parameter by accident, and a tester could
   *  forget it. Never treated as authoritative -- see stats-report.mjs's
   *  three-way grouping (all / not-marked-QA / marked-QA) and its note
   *  that unmarked QA traffic is still possible. */
  qa?: boolean;
  /** Where the visit came from, added 2026-10-08: a `?ref=` tag on a
   *  listing link, else the referring page's HOSTNAME only (never a path,
   *  query or full URL). Lowercase [a-z0-9.-], max 64 chars. */
  source?: string;
  /** 1-based count of matches played in this page load (2026-10-11), for
   *  the 3+-matches-per-session goal. Integer 1..999. */
  matchIndex?: number;
  /** Coarse, bucketed `navigator.hardwareConcurrency` (logical CPU
   *  count), added 2026-09-14 to help tell "weak/thermal-throttled
   *  device" apart from "browser/network hitch" as an explanation for
   *  the phone-vs-QA frame-time gap (see docs/MEASUREMENT.md). Bucketed
   *  client-side to the nearest power-of-two ceiling in
   *  `packages/app/src/session-report.ts`'s `bucketHardwareConcurrency`
   *  (2, 4, 8, 16, 32, 64) -- this is already public API
   *  (`navigator.hardwareConcurrency`) and, alone or combined with the
   *  other bucket fields here, does not narrow down to an individual
   *  device. */
  hwConcurrencyBucket?: number;
  /** Coarse, bucketed `navigator.deviceMemory` in GB, same rationale as
   *  `hwConcurrencyBucket`. Absent on browsers that don't implement the
   *  Device Memory API (notably Safari) -- absence means "not
   *  available", never "zero memory". Bucketed to the spec's own
   *  reporting granularity (0.25, 0.5, 1, 2, 4, 6, 8, ...GB ceilings). */
  deviceMemoryBucket?: number;
  /** Coarse, bucketed `window.devicePixelRatio`, same rationale. A high
   *  DPR (3+) on a small viewport is itself a signal the device is
   *  asking the GPU to composite a lot more physical pixels than the
   *  logical viewport suggests -- useful context for a frame-time
   *  reading that otherwise looks the same as a low-DPR phone. */
  dprBucket?: number;
  /** Device pixel canvas backing-store size (2026-09-15, see
   *  docs/MEASUREMENT.md "Slow-frame attribution") -- the real
   *  `<canvas>.width`/`.height` the renderer draws into, i.e. CSS size
   *  times the resolution Pixi actually applied, not the CSS/viewport
   *  size already covered by `viewportWidth`/`viewportHeight` above. A
   *  phone can report a small CSS viewport but a large device-pixel
   *  canvas (high DPR), which is exactly the fill-rate cost
   *  `viewportWidth`/`viewportHeight` alone cannot show. Not bucketed --
   *  canvas pixel dimensions are already coarse (tied to common device
   *  screen sizes) and clamped hard by the sanitiser below, so a second
   *  bucketing pass would only lose precision for no privacy gain. */
  canvasWidthPx?: number;
  canvasHeightPx?: number;
  /** Coarse, bucketed `window.screen.width`/`.height` (physical screen
   *  size, not the browser viewport) -- lets a report tell a small-
   *  screen phone apart from a windowed desktop browser with a small
   *  viewport, which `viewportWidth`/`viewportHeight` cannot do alone.
   *  Bucketed the same "round up to the nearest public ceiling" way as
   *  the other capability fields via `bucketScreenDimension` in
   *  `packages/app/src/session-report.ts`. */
  screenWidthBucket?: number;
  screenHeightBucket?: number;
  /** Coarse browser *family*, not a version string and not the raw user
   *  agent -- derived client-side from `navigator.userAgent` down to one
   *  of a fixed, small set of values (see `detectUaFamily` in
   *  session-report.ts). Exists only to tell "a Safari-family mobile
   *  browser" from "a Chromium-family one" when correlating slow frames,
   *  since the two have meaningfully different GPU/compositor paths on
   *  phones. Never the full UA string -- that is deliberately never
   *  read into this profile at all. */
  uaFamily?: 'chrome' | 'firefox' | 'safari' | 'other';
}


function clampFiniteNumber(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.max(min, Math.min(max, value));
}

function clampCappedString(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim();
  if (cleaned.length === 0) return undefined;
  return cleaned.slice(0, maxLength);
}

/** Validates and clamps HelloMessage.profile -- never trusts a client to
 *  have sent sane values, exactly like the rest of this boundary. Every
 *  field is optional and independently dropped if malformed rather than
 *  rejecting the whole `hello`: a garbled profile must never keep a
 *  player out of their match. Returns undefined for "nothing usable". */
export function sanitiseClientProfile(value: unknown): ClientSessionProfile | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const input = value as Record<string, unknown>;
  const out: ClientSessionProfile = {};
  if (typeof input.touchActive === 'boolean') out.touchActive = input.touchActive;
  const width = clampFiniteNumber(input.viewportWidth, 0, 20000);
  if (width !== undefined) out.viewportWidth = Math.round(width);
  const height = clampFiniteNumber(input.viewportHeight, 0, 20000);
  if (height !== undefined) out.viewportHeight = Math.round(height);
  const buildSha = clampCappedString(input.buildSha, 64);
  if (buildSha) out.buildSha = buildSha;
  // Self-declared QA hint (?qa=1). A boolean, nothing more -- see
  // ClientSessionProfile.qa's doc comment for why this is never treated
  // as proof.
  if (typeof input.qa === 'boolean') out.qa = input.qa;
  if (typeof input.matchIndex === 'number' && Number.isInteger(input.matchIndex) && input.matchIndex >= 1 && input.matchIndex <= 999) out.matchIndex = input.matchIndex;
  if (typeof input.source === 'string' && /^[a-z0-9.-]{1,64}$/.test(input.source)) out.source = input.source;
  // Coarse device-capability tags (2026-09-14, see docs/MEASUREMENT.md).
  // Each is an already-bucketed number from the client -- clamped again
  // here rather than trusted, same as every other numeric field in this
  // function. Wide ceilings: these buckets are coarse by construction,
  // so a generous clamp still cannot narrow down to an individual
  // device.
  const hwConcurrency = clampFiniteNumber(input.hwConcurrencyBucket, 1, 128);
  if (hwConcurrency !== undefined) out.hwConcurrencyBucket = Math.round(hwConcurrency);
  const deviceMemory = clampFiniteNumber(input.deviceMemoryBucket, 0.25, 128);
  if (deviceMemory !== undefined) out.deviceMemoryBucket = deviceMemory;
  const dpr = clampFiniteNumber(input.dprBucket, 0.5, 8);
  if (dpr !== undefined) out.dprBucket = dpr;
  // Canvas device-pixel size and screen/browser-family context
  // (2026-09-15, see docs/MEASUREMENT.md "Slow-frame attribution").
  // Same clamp-not-trust discipline as every field above.
  const canvasWidthPx = clampFiniteNumber(input.canvasWidthPx, 0, 20000);
  if (canvasWidthPx !== undefined) out.canvasWidthPx = Math.round(canvasWidthPx);
  const canvasHeightPx = clampFiniteNumber(input.canvasHeightPx, 0, 20000);
  if (canvasHeightPx !== undefined) out.canvasHeightPx = Math.round(canvasHeightPx);
  const screenWidthBucket = clampFiniteNumber(input.screenWidthBucket, 0, 20000);
  if (screenWidthBucket !== undefined) out.screenWidthBucket = Math.round(screenWidthBucket);
  const screenHeightBucket = clampFiniteNumber(input.screenHeightBucket, 0, 20000);
  if (screenHeightBucket !== undefined) out.screenHeightBucket = Math.round(screenHeightBucket);
  // Fixed enum, not a free string -- anything unrecognised (including a
  // client that mistakenly forwarded a real UA fragment) is dropped
  // rather than accepted, so this can never become a fingerprinting
  // channel via a hostile/buggy client.
  if (input.uaFamily === 'chrome' || input.uaFamily === 'firefox' || input.uaFamily === 'safari' || input.uaFamily === 'other') {
    out.uaFamily = input.uaFamily;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}


/** Max characters kept from a client-supplied name. Applied after
 *  stripping and trimming so it counts visible characters, not raw
 *  bytes an attacker padded with control characters. */
export const MAX_NAME_LENGTH = 16;

/** Names are shown to other players -- as plain text, never as markup, in
 *  every renderer this codebase has (DOM textContent in the HUD/overlays,
 *  PIXI Text glyphs in the world badges) -- so there is technically no
 *  script-injection surface today. Sanitising here anyway is deliberate
 *  defence in depth at the one boundary every name crosses: it is cheap,
 *  and it means a future renderer that is less careful (say, an HTML
 *  tooltip built with a template string) inherits safety for free instead
 *  of having to remember this rule itself.
 *
 *  Stripped: C0/C1 control characters and newlines (would break single-line
 *  layouts, HUD cards, and log lines), then whitespace is collapsed and
 *  trimmed so a name can't be an invisible run of spaces or tabs.
 *  Truncated to MAX_NAME_LENGTH.
 *
 *  Deliberately returns '' for empty/whitespace-only/all-control input
 *  rather than a forced placeholder like "Fighter": callers (server seat
 *  assignment, client display) treat '' as "this player didn't pick a
 *  name" and fall back to the slot label ("#7") instead, which stays
 *  distinct per-seat for free. A forced non-empty fallback would instead
 *  make every anonymous player collide on the exact same string. */
/** Alphabet for shareable-lobby-link join codes: excludes I/O/0/1, which
 *  are the characters most often misread or mis-typed when a code is read
 *  aloud or copied by hand. See [[Shareable lobby links]]. */
export const JOIN_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const JOIN_CODE_LENGTH = 4;
/** Raw input is capped at this length before sanitising, so a hostile
 *  client cannot make sanitisation itself expensive by sending a huge
 *  string of near-miss characters. */
const JOIN_CODE_RAW_CAP = 8;

/** Sanitises a client-supplied join code: uppercase, keep only
 *  JOIN_CODE_ALPHABET characters, and require exactly JOIN_CODE_LENGTH of
 *  them to survive. Never throws; returns undefined (drop the field
 *  entirely) for anything else -- a malformed code must never be treated
 *  as "no code" turned into an error, and never silently truncated or
 *  padded into something the sender didn't type. */
export function sanitiseJoinCode(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value
    .slice(0, JOIN_CODE_RAW_CAP)
    .toUpperCase()
    .split('')
    .filter((ch) => JOIN_CODE_ALPHABET.includes(ch))
    .join('');
  return cleaned.length === JOIN_CODE_LENGTH ? cleaned : undefined;
}

export function sanitiseName(name: string): string {
  const cleaned = name
    // Strip C0/C1 controls plus zero-width and bidi direction controls.
    // Keep U+200C (ZWNJ) and U+200D (ZWJ) for scripts and emoji sequences,
    // returning '' below if nothing visible survives.
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.replace(/[\u200c\u200d\s]/g, '').length === 0) return '';
  return cleaned.slice(0, MAX_NAME_LENGTH);
}

/** De-duplicates a sanitised name against names already in use (case-
 *  insensitive -- "Rook" and "rook" read as the same identity to a human
 *  even though they're different strings), by appending " (2)", " (3)",
 *  etc. Empty names are never deduped: they carry no identity to collide
 *  on and are shown via slot fallback instead. Stays within
 *  MAX_NAME_LENGTH even with the suffix appended. */
export function dedupeName(name: string, existing: readonly string[]): string {
  if (name.length === 0) return name;
  const taken = new Set(existing.filter((n) => n.length > 0).map((n) => n.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  for (let n = 2; n < 1000; n++) {
    const suffix = ` (${n})`;
    const candidate = (name.slice(0, MAX_NAME_LENGTH - suffix.length) + suffix).trim();
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
  return name;
}
