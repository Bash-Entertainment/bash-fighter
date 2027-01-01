// Regression test for #297: a player who disconnects mid-match while another
// human keeps playing must be recorded with the session duration and match age
// from the moment they disconnected, not 45 seconds later when the grace
// window closes. If they resume, the stashed leave timestamp/tick are dropped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
import { SnapshotStreamEncoder } from '@bash-fighter/net/src/protocol.ts';
import type { ClientConn, PendingSessionEnd } from '../src/client-conn.ts';
import { handleResume } from '../src/handlers/resume.ts';
import type { HandlerDeps } from '../src/handlers/deps.ts';
import { RoomManager } from '../src/rooms.ts';
import { stashOrEmitSessionEnd } from '../src/session-end-stash.ts';
import { logSessionEnd } from '../src/session-telemetry.ts';
import { createStatsRecorder } from '../src/stats-store.ts';
import type { Match, MatchEvents } from '../src/match.ts';

function fakeSocket(): WebSocket {
  return {
    readyState: WebSocket.OPEN,
    removeAllListeners() {
      return this;
    },
    terminate() {},
    send() {},
    close() {},
  } as unknown as WebSocket;
}

function makeConn(id: string): ClientConn {
  return {
    id,
    ws: fakeSocket(),
    match: null,
    slot: -1,
    spectating: false,
    helloed: true,
    superseded: false,
    snapshotEncoder: new SnapshotStreamEncoder(),
    profile: null,
    lastReport: null,
    connectedAt: 1_700_000_000_000,
    reconnectCount: 0,
    requeuedAtJoin: false,
    ignoredMessages: 0,
  };
}

function captureSessionEndLog(run: () => void): Record<string, unknown> {
  const lines: string[] = [];
  const realLog = console.log;
  console.log = ((...args: unknown[]) => {
    if (typeof args[0] === 'string') lines.push(args[0]);
  }) as typeof console.log;
  try {
    run();
  } finally {
    console.log = realLog;
  }
  const line = lines.find((l) => l.startsWith('[sessionEnd] '));
  assert.ok(line, 'expected a [sessionEnd] log line');
  return JSON.parse(line.slice('[sessionEnd] '.length)) as Record<string, unknown>;
}

function stepMatch(match: Match, ticks: number): void {
  const tickOnce = (match as unknown as { tickOnce(): void }).tickOnce.bind(match);
  for (let i = 0; i < ticks; i += 1) tickOnce();
}

test('stashOrEmitSessionEnd freezes duration and match age at disconnect when emitted after grace expiry (#297)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-leave-dur-'));
  const logPath = path.join(dir, 'stats.jsonl');
  let nowMs = 1_700_000_000_000;
  let match: Match | undefined;

  try {
    const pendingSessionEnds = new Map<string, PendingSessionEnd>();
    const seatKey = (matchId: string, slot: number) => `${matchId}:${slot}`;
    const noopEvents = (): MatchEvents => ({
      onStart() {},
      onLobbyUpdate() {},
      onSnapshot() {},
      onEliminated() {},
      onMatchSummary() {},
      onMatchEnd() {},
      onSeatGraceExpired() {},
    });

    const manager = new RoomManager(noopEvents, 2, 2);
    const joinA = manager.joinLobby('Alice', undefined, false, undefined, true);
    manager.joinLobby('Bob', undefined, false, undefined, true);
    match = joinA.match;
    match.stop();

    const seatA = match.seats[joinA.slot]!;
    seatA.joinedAt = nowMs;

    // Advance 3 seconds (180 ticks at 60Hz) into the match, then Alice leaves.
    nowMs += 3_000;
    stepMatch(match, 180);

    const connA = makeConn('conn-a');
    connA.match = match;
    connA.slot = joinA.slot;

    const recorder = createStatsRecorder({ logPath, now: () => nowMs });
    stashOrEmitSessionEnd(
      {
        pendingSessionEnds,
        seatKey,
        now: () => nowMs,
        emitSessionEndOnce(c, m) {
          recorder.recordSessionEnd(c, m);
        },
      },
      connA,
    );

    const key = seatKey(match.id, joinA.slot);
    const pending = pendingSessionEnds.get(key);
    assert.ok(pending, 'seat should be stashed while match is still running');

    // Advance the clock and the match by 45 seconds (2700 ticks) as if the grace window closed.
    nowMs += 45_000;
    stepMatch(match, 2700);
    pendingSessionEnds.delete(key);

    const emitConn = { ...makeConn('expired'), slot: joinA.slot, ...pending };
    const logRecord = captureSessionEndLog(() => logSessionEnd(emitConn, match!));
    recorder.recordSessionEnd(emitConn, match);

    const storedLines = fs
      .readFileSync(logPath, 'utf8')
      .split('\n')
      .filter((l) => l.length > 0)
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    assert.equal(storedLines.length, 1);
    const stored = storedLines[0]!;

    for (const record of [logRecord, stored]) {
      assert.equal(record.sessionDurationSec, 3);
      assert.equal(record.matchAgeAtLeaveSec, 3);
      assert.equal(record.activePlayMs, 3_000);
      assert.equal(record.spectatingMs, 0);
    }
  } finally {
    match?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resuming drops the stashed leave time and tick so the eventual sessionEnd reflects the full stay (#297)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-leave-resume-'));
  const logPath = path.join(dir, 'stats.jsonl');
  let nowMs = 1_700_000_000_000;
  let match: Match | undefined;

  try {
    const pendingSessionEnds = new Map<string, PendingSessionEnd>();
    const watchers = new Map<string, Set<string>>();
    const seatKey = (matchId: string, slot: number) => `${matchId}:${slot}`;
    const watcherSet = (matchId: string) => {
      let s = watchers.get(matchId);
      if (!s) {
        s = new Set();
        watchers.set(matchId, s);
      }
      return s;
    };
    const noopEvents = (): MatchEvents => ({
      onStart() {},
      onLobbyUpdate() {},
      onSnapshot() {},
      onEliminated() {},
      onMatchSummary() {},
      onMatchEnd() {},
      onSeatGraceExpired() {},
    });

    const manager = new RoomManager(noopEvents, 2, 2);
    const joinA = manager.joinLobby('Alice', undefined, false, undefined, true);
    manager.joinLobby('Bob', undefined, false, undefined, true);
    match = joinA.match;
    match.stop();

    const seatA = match.seats[joinA.slot]!;
    seatA.joinedAt = nowMs;
    const tokenA = seatA.resumeToken!;

    // Disconnect at t = 3s (180 ticks).
    nowMs += 3_000;
    stepMatch(match, 180);

    const connOld = makeConn('conn-old');
    connOld.match = match;
    connOld.slot = joinA.slot;
    stashOrEmitSessionEnd(
      {
        pendingSessionEnds,
        seatKey,
        now: () => nowMs,
        emitSessionEndOnce() {},
      },
      connOld,
    );
    match.markDisconnected(joinA.slot);

    // Resume 5s later (t = 8s), then play another 12s until t = 20s (1200 ticks total).
    nowMs += 5_000;
    stepMatch(match, 300);

    const deps: HandlerDeps = {
      manager,
      pendingSessionEnds,
      send() {},
      closeWithError(_c, code, message) {
        throw new Error(`unexpected error ${code}: ${message}`);
      },
      logConn() {},
      watcherSet,
      syncWatcherCount() {},
      broadcastLobby() {},
      findIncumbentConn() {
        return undefined;
      },
      retireConn() {},
      seatKey,
      emitSessionEndOnce() {},
    };

    const connResumed = makeConn('conn-resumed');
    handleResume(deps, connResumed, tokenA);
    assert.equal(pendingSessionEnds.has(seatKey(match.id, joinA.slot)), false);

    nowMs += 12_000;
    stepMatch(match, 720);
    match.phase = 'ended';

    const recorder = createStatsRecorder({ logPath, now: () => nowMs });
    const logRecord = captureSessionEndLog(() => logSessionEnd(connResumed, match!));
    recorder.recordSessionEnd(connResumed, match);

    const stored = JSON.parse(fs.readFileSync(logPath, 'utf8').trim()) as Record<string, unknown>;
    for (const record of [logRecord, stored]) {
      assert.equal(record.matchAgeAtLeaveSec, 20);
      assert.equal(record.activePlayMs, 20_000);
      assert.equal(record.reconnectCount, 1);
    }
    assert.equal(stored.sessionDurationSec, 20);
  } finally {
    match?.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('elimination during the grace window does not inflate activePlayMs beyond the disconnect tick (#297)', () => {
  let nowMs = 1_700_000_000_000;
  let match: Match | undefined;
  try {
    const pendingSessionEnds = new Map<string, PendingSessionEnd>();
    const seatKey = (matchId: string, slot: number) => `${matchId}:${slot}`;
    const noopEvents = (): MatchEvents => ({
      onStart() {},
      onLobbyUpdate() {},
      onSnapshot() {},
      onEliminated() {},
      onMatchSummary() {},
      onMatchEnd() {},
      onSeatGraceExpired() {},
    });
    const manager = new RoomManager(noopEvents, 2, 2);
    const joinA = manager.joinLobby('Alice', undefined, false, undefined, true);
    manager.joinLobby('Bob', undefined, false, undefined, true);
    match = joinA.match;
    match.stop();

    const seatA = match.seats[joinA.slot]!;
    seatA.joinedAt = nowMs;

    nowMs += 3_000;
    stepMatch(match, 180);

    const connA = makeConn('conn-a');
    connA.match = match;
    connA.slot = joinA.slot;
    stashOrEmitSessionEnd(
      { pendingSessionEnds, seatKey, now: () => nowMs, emitSessionEndOnce() {} },
      connA,
    );

    // Simulate the idle fighter getting eliminated 10s into the 45s grace window.
    seatA.eliminated = true;
    seatA.eliminatedAtTick = 180 + 600;
    nowMs += 45_000;
    stepMatch(match, 2700);

    const pending = pendingSessionEnds.get(seatKey(match.id, joinA.slot))!;
    const logRecord = captureSessionEndLog(() => logSessionEnd({ ...makeConn('expired'), slot: joinA.slot, ...pending }, match!));
    assert.equal(logRecord.sessionDurationSec, 3);
    assert.equal(logRecord.matchAgeAtLeaveSec, 3);
    assert.equal(logRecord.activePlayMs, 3_000);
    assert.equal(logRecord.spectatingMs, 0);
  } finally {
    match?.stop();
  }
});
