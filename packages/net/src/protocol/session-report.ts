/** Small, infrequent client -> server report used only for the engagement-
 *  telemetry work: how quickly (if ever) this seat's player gave a real
 *  control input after match start, how many ticks carried any input, and
 *  a rough client frame-time distribution. Sent periodically (every few
 *  seconds) and best-effort once more when the tab is hidden -- never on
 *  a hot path, never large, never required for the match to function.
 *  See docs/MEASUREMENT.md for exactly what this is and is not. */
export interface SessionReportMessage {
  t: 'sessionReport';
  /** Milliseconds from match start to this seat's first non-neutral
   *  local input, or null if none has happened yet. */
  firstInputMs: number | null;
  /** Count of simulation ticks in which this seat supplied any non-
   *  neutral input, cumulative for the match so far. */
  inputTicks: number;
  /** Median client frame time in ms over a recent rolling window. */
  frameMedianMs: number;
  /** 95th-percentile client frame time in ms over the same window. */
  frameP95Ms: number;
  /** Raw device pixel ratio observed at session start, rounded to two decimals. */
  devicePixelRatio?: number;
  /** True when this match was entered via "Play again" on the elimination/
   *  match-end overlay or win screen, rather than the start screen. */
  requeued?: boolean;
  /** True when a requeued match was started by the end-screen countdown rather than a click. */
  autoContinued?: boolean;
  /** True once this visitor has been shown the one-tap leave/feedback
   *  prompt (exit-intent or tab-return). Lets us tell "saw it, ignored it"
   *  from "never saw it". */
  feedbackPrompted?: boolean;
  /** True when the contextual attack hint was shown to this seat (first-match newcomers only). */
  attackHintShown?: boolean;
  /** Online matches this browser had finished (trail unlock counter) when this match started. */
  finishedMatches?: number;
  /** Count of WebGL `webglcontextlost` events this seat's client has
   *  observed so far this match (2026-09-14; see wiki "Camera Framing"
   *  sibling page on renderer robustness). Almost always 0 -- a lost
   *  context is a normal but uncommon browser event (GPU switch, phone
   *  backgrounding the tab, driver reset). No new personal data: this is
   *  a plain count, same as inputTicks, carrying no IP/UA/id. Optional so
   *  an older client that predates this field still parses as a valid
   *  report. */
  contextLostCount?: number;
  /** True if the render watchdog fired for this seat's client this match
   *  (2026-09-14) -- the renderer never presented a single frame within
   *  the grace period after the match started, a failure mode a lost-
   *  context event alone cannot catch (dead/blocklisted GPU context,
   *  WebGL exhausted after a prior context died). A boolean, not a
   *  count: by construction it can only happen once per match. Same
   *  privacy contract as contextLostCount -- no new personal data.
   *  Optional for the same reason every other field here is. */
  renderStalled?: boolean;
  /** Cumulative count of rendered frames whose measured delta fell into
   *  each of six coarse buckets (ms): `[<20, 20-33, 33-50, 50-100,
   *  100-250, >250]`, in that fixed order -- see
   *  `FRAME_HISTOGRAM_BOUNDARIES_MS` below, which both the client
   *  (`packages/app/src/session-report.ts`) and this validator share so
   *  the boundaries can never drift out of sync between them. Added
   *  2026-09-14 alongside `frameMedianMs`/`frameP95Ms` specifically so a
   *  steady 71ms/14fps session can be told apart from an otherwise-smooth
   *  session with a few huge stalls -- the two look identical in a
   *  median/p95 pair but need different fixes. Frames rendered while the
   *  tab was hidden are excluded from this histogram (and from
   *  frameMedianMs/frameP95Ms) -- see `hiddenFrames`. Optional for the
   *  same backward-compatibility reason as every other field here;
   *  absent means "not tracked", never "all zero". */
  frameHistogram?: number[];
  /** Cumulative count of rendered frames observed while
   *  `document.visibilityState !== 'visible'` this match (tab
   *  backgrounded, phone screen off, app-switched away). These frames
   *  are deliberately excluded from `frameHistogram`/`frameMedianMs`/
   *  `frameP95Ms`: a backgrounded tab is throttled by the browser on
   *  purpose and its frame timing says nothing about the device's real
   *  rendering capability, so counting it there would misreport a
   *  player who alt-tabbed as a slow device. A session with a high
   *  `hiddenFrames` relative to its duration is itself a useful signal
   *  (this player was not actually watching), just a different one.
   *  Optional/absent means "not tracked". */
  hiddenFrames?: number;
  /** Cumulative count of gaps between consecutive received server
   *  snapshots that exceeded a fixed threshold well above the expected
   *  ~50ms interval at `SNAPSHOT_HZ` (see `NETWORK_HITCH_THRESHOLD_MS` in
   *  `packages/app/src/session-report.ts`) -- a network hitch, not a
   *  render hitch. Measured independently of `frameHistogram`
   *  specifically so a slow *network* can be told apart from a slow
   *  *renderer*: the same underlying "the game felt like 14fps" report
   *  can come from either, and only one of them is about the device.
   *  Optional/absent means "not tracked". */
  networkHitchCount?: number;
  /** Cumulative count of local simulation ticks this seat's client
   *  attributed to *observed keyboard usage* -- an InputManager slot
   *  poll that fell through to the keyboard source for that tick (see
   *  `InputSourceKind` in `packages/input/src/index.ts`). This is usage,
   *  not capability: unlike the `touchActive` field on the client
   *  profile (built from `isTouchCapable()`, a static device check),
   *  these three counters (keyboard/touch/gamepad) tell apart what a
   *  player actually drove the match with, which can differ wildly from
   *  what their hardware supports -- see docs/MEASUREMENT.md
   *  "Capability vs usage" for the touch-laptop case that motivated this.
   *  Optional/absent means "not tracked", never a fabricated zero. */
  keyboardInputTicks?: number;
  /** Same as `keyboardInputTicks` but for ticks attributed to the
   *  on-screen touch controls actually being held (`TouchSource.isActive()`
   *  true for that tick), not merely `navigator.maxTouchPoints > 0`.
   *  Optional/absent means "not tracked". */
  touchInputTicks?: number;
  /** Same as `keyboardInputTicks` but for ticks attributed to a
   *  connected gamepad actually producing the frame. Optional/absent
   *  means "not tracked". */
  gamepadInputTicks?: number;
  /** Unbound-input probe (measurement only): non-repeat keydowns this
   *  match on ArrowLeft/Right/Up/Down that are not in the player's P1
   *  binding, counted while the match is live. Online play reads only the
   *  P1 binding, so these presses do nothing; this measures how often
   *  players try. Optional/absent means "not tracked". */
  arrowKeyPresses?: number;
  /** Same probe for KeyJ, KeyK, KeyZ, KeyX and Enter (common attack keys
   *  in other games), again excluding keys the player bound. */
  altAttackKeyPresses?: number;
  /** Same probe for `pointerdown` with pointerType 'mouse' on the game
   *  canvas -- clicking does nothing online. */
  canvasMouseClicks?: number;
  /** Cumulative count, this match so far, of *rendered* frames whose
   *  delta met or exceeded `SLOW_FRAME_THRESHOLD_MS` (2026-09-15, see
   *  docs/MEASUREMENT.md "Slow-frame attribution") -- deliberately a
   *  second, coarser threshold than `frameHistogram`'s buckets: this is
   *  the denominator every `slowFrame*` field below is conditioned on.
   *  Optional/absent means "not tracked" (older client), never a
   *  fabricated zero. */
  slowFrameCount?: number;
  /** For every frame counted in `slowFrameCount`, which of four fixed
   *  buckets (`[0-5, 6-10, 11-15, 16-20]` fighters) the count of *alive*
   *  fighters fell into at that moment, summed across the match so far
   *  -- lets a report ask "do slow frames cluster when the lobby is
   *  still full?" without shipping a per-frame sample. Always exactly 4
   *  entries when present. Optional/absent means "not tracked". */
  slowFrameFightersAliveBuckets?: number[];
  /** Same shape and bucket boundaries as
   *  `slowFrameFightersAliveBuckets`, but counting fighters the camera
   *  actually drew on screen rather than fighters still alive in the
   *  match -- these are expected to match almost always (the camera is
   *  built never to crop a live fighter out of frame), so a persistent
   *  gap between the two histograms is itself a signal that invariant
   *  has regressed, not just a frame-cost signal. Optional/absent means
   *  "not tracked". */
  slowFrameFightersOnScreenBuckets?: number[];
  /** Same shape, but bucketing the live particle/pop/trail-segment count
   *  the effects layer was holding (`[0-20, 21-60, 61-120, 121+]`) at
   *  the moment of a slow frame -- distinguishes "slow because the arena
   *  is crowded with fighters" from "slow because of an effects burst"
   *  (a simultaneous multi-hit pile-up), which a fighter count alone
   *  cannot tell apart. Optional/absent means "not tracked". */
  slowFrameEffectsLoadBuckets?: number[];
  /** Of the frames counted in `slowFrameCount`, how many happened within
   *  one second of a network hitch (see `networkHitchCount`) -- lets a
   *  report separate "the render pipeline itself is slow" from "the
   *  network stalled and dragged the next render down with it".
   *  Optional/absent means "not tracked". */
  slowFrameHitchCoincidentCount?: number;
  /** Of the frames counted in `slowFrameCount`, how many happened within
   *  one second of an elimination/match-transition effect being queued
   *  -- a plausible source of a momentary spike (several simultaneous
   *  elimination effects, a stage-shrink cut) that would otherwise look
   *  identical to a steady per-frame cost problem. Optional/absent means
   *  "not tracked". */
  slowFrameTransitionCoincidentCount?: number;
  /** Cumulative real ms of rendered-frame deltas this seat's client has
   *  observed with the tab visible (`document.visibilityState ===
   *  'visible'`) so far this match -- see `FrameTimeTracker.getVisibleMs`
   *  in `packages/app/src/session-report.ts` (2026-09-15, "actually
   *  playing" session-duration work, see wiki 'Private Stats and QA
   *  Traffic Tagging 2026-09-14'). This is the numerator for time spent
   *  actually looking at the game, as opposed to a tab left open in a
   *  background window: `hiddenFrames` above counts *frames*, which a
   *  throttled background tab makes a poor proxy for wall-clock time,
   *  since a single hidden rAF can carry a multi-second coalesced delta
   *  or never fire at all. Optional/absent means "not tracked" (older
   *  client), never a fabricated zero. */
  visibleMs?: number;
  /** Same as `visibleMs` but summed while the tab was hidden --
   *  companion figure, not a duplicate of `hiddenFrames`. A session
   *  whose `hiddenMs` is large relative to its total duration was a tab
   *  left open, not a player who stepped away for a few seconds mid-
   *  match. Optional/absent means "not tracked". */
  hiddenMs?: number;
  /** The renderer's resolution scale (`Renderer.currentResolution`,
   *  `packages/render/src/adaptive-resolution.ts`) this seat's client
   *  finished the session at -- lets telemetry tell whether the
   *  adaptive-resolution governor actually fired on real devices, not
   *  just in synthetic frame-time replays. Same range as
   *  `devicePixelRatio` (real screens/backing stores are between 0.5
   *  and 8) and the same drop-rather-than-clamp treatment for the same
   *  reason: a clamped nonsense value would look like a plausible
   *  resolution. Optional/absent means no renderer existed this
   *  session (e.g. spectator-only or a render init failure). */
  renderResolution?: number;
  /** Cumulative count of times the adaptive-resolution governor
   *  stepped resolution down this session
   *  (`Renderer.adaptiveResolutionCounters.downgrades`). A plain
   *  count, same treatment as `contextLostCount` -- clamped to a sane
   *  ceiling rather than trusted. Optional/absent means "not
   *  tracked". */
  resolutionDowngrades?: number;
  /** Count of snapshot reconciles this match that moved the local
   *  fighter's predicted position by more than
   *  `PREDICTION_CORRECTION_MEDIUM_UNITS` (5 world units, see
   *  packages/app/src/prediction-telemetry.ts) -- each one a visible
   *  correction before render smoothing. Optional/absent means "not
   *  tracked" (older client). */
  predictionCorrectionCount?: number;
  /** Largest single reconcile correction this match, in world units.
   *  Optional/absent means "not tracked". */
  predictionCorrectionMaxUnits?: number;
  /** Median ms from sending an input to receiving the snapshot that
   *  acknowledges it, over the most recent samples -- the round trip
   *  prediction has to hide. Optional/absent means "not tracked" or no
   *  sample yet. */
  inputAckRttMedianMs?: number;
}

/** Frame-delta threshold (ms) at which a rendered frame counts toward
 *  `SessionReportMessage.slowFrameCount` and its accompanying
 *  attribution buckets (2026-09-15, see docs/MEASUREMENT.md "Slow-frame
 *  attribution"). Deliberately a plain "worse than 30fps" cut, coarser
 *  than `FRAME_HISTOGRAM_BOUNDARIES_MS`'s finest buckets -- this is the
 *  denominator for a handful of *conditional* counters, so it is kept to
 *  one clearly-worse-than-smooth threshold rather than a second full
 *  histogram. Shared between the client (session-report.ts) and this
 *  validator so they can never drift apart. */
export const SLOW_FRAME_THRESHOLD_MS = 33;

/** Number of buckets in every `slowFrame*Buckets` array above -- fixed at
 *  4 for all three (fighters-alive, fighters-on-screen, effects-load),
 *  each with its own boundaries documented on the client-side bucketing
 *  helpers in `packages/app/src/session-report.ts`. */
export const SLOW_FRAME_BUCKET_COUNT = 4;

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

/** Shared histogram bucket ceilings (ms) for `SessionReportMessage.
 *  frameHistogram` -- exported so the client
 *  (`packages/app/src/session-report.ts`) and `scripts/stats-report.mjs`
 *  bucket/read using the exact same six buckets this validator enforces
 *  the shape of: `[<20, 20-33, 33-50, 50-100, 100-250, >250]`. */
export const FRAME_HISTOGRAM_BOUNDARIES_MS = [20, 33, 50, 100, 250] as const;
export const FRAME_HISTOGRAM_BUCKET_COUNT = FRAME_HISTOGRAM_BOUNDARIES_MS.length + 1;

/** Validates a `frameHistogram` array: must be exactly
 *  FRAME_HISTOGRAM_BUCKET_COUNT finite, non-negative numbers. Any other
 *  shape (wrong length, wrong element type, negative) is dropped
 *  entirely -- a partially-wrong histogram is not a usable histogram, so
 *  there's no safe partial-clamp here unlike the scalar fields below. */
function sanitiseFrameHistogram(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || value.length !== FRAME_HISTOGRAM_BUCKET_COUNT) return undefined;
  const out: number[] = [];
  for (const v of value) {
    // Reject a negative element outright rather than clamping it to 0:
    // a negative count is a malformed histogram, not a valid-but-small
    // one, and clamping it would silently hide the malformed input.
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return undefined;
    out.push(Math.round(Math.min(v, 10_000_000)));
  }
  return out;
}

/** Validates a fixed-length array of finite, non-negative numbers of
 *  exactly `length` elements -- same all-or-nothing discipline as
 *  `sanitiseFrameHistogram`: a partially-wrong bucket array is not a
 *  usable one, so there is no safe partial-clamp, only accept-whole or
 *  drop-whole. Shared by every `slowFrame*Buckets` field. */
function sanitiseFixedNumberArray(value: unknown, length: number): number[] | undefined {
  if (!Array.isArray(value) || value.length !== length) return undefined;
  const out: number[] = [];
  for (const v of value) {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return undefined;
    out.push(Math.round(Math.min(v, 10_000_000)));
  }
  return out;
}

/** Validates and clamps a `sessionReport`. Any field that is the wrong
 *  type or out of range is clamped/dropped rather than rejecting the
 *  whole message -- a client that sends garbage here must never be able
 *  to break its own match, only to produce a less useful telemetry line.
 *  Returns null only when there is nothing usable at all (e.g. not an
 *  object, or every field malformed), which the caller treats as "ignore
 *  this frame" -- it never desyncs or blocks anything either way since
 *  sessionReport never touches match state. */
export function sanitiseSessionReport(obj: Record<string, unknown>): SessionReportMessage | null {
  const firstInputMs = obj.firstInputMs === null ? null : clampFiniteNumber(obj.firstInputMs, 0, 600_000);
  const inputTicks = clampFiniteNumber(obj.inputTicks, 0, 10_000_000);
  const frameMedianMs = clampFiniteNumber(obj.frameMedianMs, 0, 5_000);
  const frameP95Ms = clampFiniteNumber(obj.frameP95Ms, 0, 5_000);
  // Clamping would turn nonsense into a plausible-looking reading (0 became
  // 0.01, 1e9 became 100) and we would then quote it. Out-of-range values are
  // dropped instead, so an absent ratio stays honestly absent. Real screens
  // are between 0.5 and 8.
  const dprRaw = obj.devicePixelRatio;
  const devicePixelRatio =
    typeof dprRaw === 'number' && Number.isFinite(dprRaw) && dprRaw >= 0.5 && dprRaw <= 8
      ? dprRaw
      : undefined;
  const requeued = typeof obj.requeued === 'boolean' ? obj.requeued : undefined;
  const autoContinued = typeof obj.autoContinued === 'boolean' ? obj.autoContinued : undefined;
  const feedbackPrompted = typeof obj.feedbackPrompted === 'boolean' ? obj.feedbackPrompted : undefined;
  const attackHintShown = typeof obj.attackHintShown === 'boolean' ? obj.attackHintShown : undefined;
  const contextLostCount = clampFiniteNumber(obj.contextLostCount, 0, 10_000_000);
  const renderStalled = typeof obj.renderStalled === 'boolean' ? obj.renderStalled : undefined;
  const frameHistogram = sanitiseFrameHistogram(obj.frameHistogram);
  // Dropped rather than clamped: it is read as a cohort, so nonsense must
  // not turn into a plausible count.
  const finishedRaw = obj.finishedMatches;
  const finishedMatches =
    typeof finishedRaw === 'number' && Number.isInteger(finishedRaw) && finishedRaw >= 0 && finishedRaw <= 100_000
      ? finishedRaw
      : undefined;
  const hiddenFrames = clampFiniteNumber(obj.hiddenFrames, 0, 10_000_000);
  const networkHitchCount = clampFiniteNumber(obj.networkHitchCount, 0, 10_000_000);
  const keyboardInputTicks = clampFiniteNumber(obj.keyboardInputTicks, 0, 10_000_000);
  const touchInputTicks = clampFiniteNumber(obj.touchInputTicks, 0, 10_000_000);
  const gamepadInputTicks = clampFiniteNumber(obj.gamepadInputTicks, 0, 10_000_000);
  const arrowKeyPresses = clampFiniteNumber(obj.arrowKeyPresses, 0, 10_000_000);
  const altAttackKeyPresses = clampFiniteNumber(obj.altAttackKeyPresses, 0, 10_000_000);
  const canvasMouseClicks = clampFiniteNumber(obj.canvasMouseClicks, 0, 10_000_000);
  const slowFrameCount = clampFiniteNumber(obj.slowFrameCount, 0, 10_000_000);
  const slowFrameFightersAliveBuckets = sanitiseFixedNumberArray(obj.slowFrameFightersAliveBuckets, SLOW_FRAME_BUCKET_COUNT);
  const slowFrameFightersOnScreenBuckets = sanitiseFixedNumberArray(obj.slowFrameFightersOnScreenBuckets, SLOW_FRAME_BUCKET_COUNT);
  const slowFrameEffectsLoadBuckets = sanitiseFixedNumberArray(obj.slowFrameEffectsLoadBuckets, SLOW_FRAME_BUCKET_COUNT);
  const slowFrameHitchCoincidentCount = clampFiniteNumber(obj.slowFrameHitchCoincidentCount, 0, 10_000_000);
  const slowFrameTransitionCoincidentCount = clampFiniteNumber(obj.slowFrameTransitionCoincidentCount, 0, 10_000_000);
  // Capped at 6h in ms -- generous relative to MATCH_MAX_MATCH_TICKS,
  // clamped rather than trusted like every other numeric field here.
  const visibleMs = clampFiniteNumber(obj.visibleMs, 0, 21_600_000);
  const hiddenMs = clampFiniteNumber(obj.hiddenMs, 0, 21_600_000);
  // Same drop-rather-than-clamp treatment as devicePixelRatio above --
  // a clamped nonsense value would look like a plausible resolution.
  const renderResolutionRaw = obj.renderResolution;
  const renderResolution =
    typeof renderResolutionRaw === 'number' &&
    Number.isFinite(renderResolutionRaw) &&
    renderResolutionRaw >= 0.5 &&
    renderResolutionRaw <= 8
      ? renderResolutionRaw
      : undefined;
  const resolutionDowngrades = clampFiniteNumber(obj.resolutionDowngrades, 0, 64);
  const predictionCorrectionCount = clampFiniteNumber(obj.predictionCorrectionCount, 0, 10_000_000);
  const predictionCorrectionMaxUnits = clampFiniteNumber(obj.predictionCorrectionMaxUnits, 0, 1_000_000);
  const inputAckRttMedianMs = clampFiniteNumber(obj.inputAckRttMedianMs, 0, 60_000);
  if ([firstInputMs, inputTicks, frameMedianMs, frameP95Ms, devicePixelRatio, requeued, autoContinued, feedbackPrompted, attackHintShown, finishedMatches, contextLostCount, renderStalled, frameHistogram, hiddenFrames, networkHitchCount, keyboardInputTicks, touchInputTicks, gamepadInputTicks, arrowKeyPresses, altAttackKeyPresses, canvasMouseClicks, slowFrameCount, slowFrameFightersAliveBuckets, slowFrameFightersOnScreenBuckets, slowFrameEffectsLoadBuckets, slowFrameHitchCoincidentCount, slowFrameTransitionCoincidentCount, visibleMs, hiddenMs, renderResolution, resolutionDowngrades, predictionCorrectionCount, predictionCorrectionMaxUnits, inputAckRttMedianMs].every((v) => v === undefined)) return null;
  const out: SessionReportMessage = {
    t: 'sessionReport',
    firstInputMs: firstInputMs === undefined ? null : firstInputMs,
    inputTicks: inputTicks !== undefined ? Math.round(inputTicks) : 0,
    frameMedianMs: frameMedianMs ?? 0,
    frameP95Ms: frameP95Ms ?? 0,
  };
  if (devicePixelRatio !== undefined) out.devicePixelRatio = Math.round(devicePixelRatio * 100) / 100;
  if (requeued !== undefined) out.requeued = requeued;
  if (autoContinued !== undefined) out.autoContinued = autoContinued;
  if (feedbackPrompted !== undefined) out.feedbackPrompted = feedbackPrompted;
  if (attackHintShown !== undefined) out.attackHintShown = attackHintShown;
  if (finishedMatches !== undefined) out.finishedMatches = finishedMatches;
  if (contextLostCount !== undefined) out.contextLostCount = Math.round(contextLostCount);
  if (renderStalled !== undefined) out.renderStalled = renderStalled;
  if (frameHistogram !== undefined) out.frameHistogram = frameHistogram;
  if (hiddenFrames !== undefined) out.hiddenFrames = Math.round(hiddenFrames);
  if (networkHitchCount !== undefined) out.networkHitchCount = Math.round(networkHitchCount);
  if (keyboardInputTicks !== undefined) out.keyboardInputTicks = Math.round(keyboardInputTicks);
  if (touchInputTicks !== undefined) out.touchInputTicks = Math.round(touchInputTicks);
  if (gamepadInputTicks !== undefined) out.gamepadInputTicks = Math.round(gamepadInputTicks);
  if (arrowKeyPresses !== undefined) out.arrowKeyPresses = Math.round(arrowKeyPresses);
  if (altAttackKeyPresses !== undefined) out.altAttackKeyPresses = Math.round(altAttackKeyPresses);
  if (canvasMouseClicks !== undefined) out.canvasMouseClicks = Math.round(canvasMouseClicks);
  if (slowFrameCount !== undefined) out.slowFrameCount = Math.round(slowFrameCount);
  if (slowFrameFightersAliveBuckets !== undefined) out.slowFrameFightersAliveBuckets = slowFrameFightersAliveBuckets;
  if (slowFrameFightersOnScreenBuckets !== undefined) out.slowFrameFightersOnScreenBuckets = slowFrameFightersOnScreenBuckets;
  if (slowFrameEffectsLoadBuckets !== undefined) out.slowFrameEffectsLoadBuckets = slowFrameEffectsLoadBuckets;
  if (slowFrameHitchCoincidentCount !== undefined) out.slowFrameHitchCoincidentCount = Math.round(slowFrameHitchCoincidentCount);
  if (slowFrameTransitionCoincidentCount !== undefined) out.slowFrameTransitionCoincidentCount = Math.round(slowFrameTransitionCoincidentCount);
  if (visibleMs !== undefined) out.visibleMs = Math.round(visibleMs);
  if (hiddenMs !== undefined) out.hiddenMs = Math.round(hiddenMs);
  if (renderResolution !== undefined) out.renderResolution = Math.round(renderResolution * 100) / 100;
  if (resolutionDowngrades !== undefined) out.resolutionDowngrades = Math.round(resolutionDowngrades);
  if (predictionCorrectionCount !== undefined) out.predictionCorrectionCount = Math.round(predictionCorrectionCount);
  if (predictionCorrectionMaxUnits !== undefined) out.predictionCorrectionMaxUnits = Math.round(predictionCorrectionMaxUnits * 10) / 10;
  if (inputAckRttMedianMs !== undefined) out.inputAckRttMedianMs = Math.round(inputAckRttMedianMs);
  return out;
}
