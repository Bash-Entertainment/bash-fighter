// Deliberately zero-dependency module (task #28231). resyncLocalTickAfterSnapshot
// is used by net-match.ts's reconciliation step, but net-match.ts transitively
// pulls in packages/render (which uses TS parameter properties, unsupported by
// Node's strip-only loader that `npm test` runs under) -- so this guard lives
// in its own file to stay unit-testable without a browser/DOM.
//
// startMatch() resets the prediction clock (`localTick`) to 0 on every
// matchStart, including a resumed reconnect's -- but a resume's first
// snapshot carries the real, large mid-match server tick. Without resyncing
// forward here, localTick stays permanently behind snap.tick, so the
// countdown and match clock (both read localTick) are wrong for the rest of
// the match. Originally measured with scripts/reconnect-divergence-harness.mjs,
// back when the replay loop also ran from snap.tick+1 to localTick (it now
// replays every input newer than the server's ack; see prediction-replay.ts).
export function resyncLocalTickAfterSnapshot(localTick: number, snapshotTick: number): number {
  return snapshotTick > localTick ? snapshotTick : localTick;
}

/** The two confirmed server snapshots handleBinary() diffs for hit/KO
 *  effects, plus the timing used for interpolation and hitch detection. */
export interface SnapshotBaseline {
  prevState: Int32Array | null;
  currState: Int32Array | null;
  atMs: number;
  tick: number;
}

export function freshSnapshotBaseline(): SnapshotBaseline {
  return { prevState: null, currState: null, atMs: 0, tick: 0 };
}

/** startMatch() runs again on every resume (the server re-sends matchStart),
 *  so the pre-disconnect baseline must not survive into the new match: its
 *  state is seconds old and its gap would be counted as a network hitch. */
export function resetSnapshotBaseline(baseline: SnapshotBaseline): void {
  baseline.prevState = null;
  baseline.currState = null;
  baseline.atMs = 0;
  baseline.tick = 0;
}

/** Advances the baseline by one confirmed snapshot. Both outputs are empty
 *  on the first snapshot after a fresh/reset baseline, so nothing is diffed
 *  and no gap is timed; steady-state snapshots behave as before. */
export function advanceSnapshotBaseline(
  baseline: SnapshotBaseline,
  state: Int32Array,
  atMs: number,
  tick: number,
): { previousState: Int32Array | null; previousAtMs: number; gapMs: number } {
  const previousState = baseline.currState;
  const previousAtMs = baseline.atMs;
  const gapMs = previousState === null ? 0 : atMs - previousAtMs;
  baseline.prevState = previousState;
  baseline.currState = state;
  baseline.atMs = atMs;
  baseline.tick = tick;
  return { previousState, previousAtMs, gapMs };
}
