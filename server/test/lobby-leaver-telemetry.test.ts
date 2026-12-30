// Regression tests for #416: a player who leaves while the match is still
// in the lobby must not have the bot's later hits, damage, knockouts, deaths,
// match age, or trace credited to their sessionEnd record.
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
import { logSessionEnd, type SessionEndConnLike } from '../src/session-telemetry.ts';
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

function captureSessionEndLines(run: () => void): Array<Record<string, unknown>> {
  const lines: Array<Record<string, unknown>> = [];
  const realLog = console.log;
  console.log = ((...args: unknown[]) => {
    const line = args[0];
    if (typeof line === 'string' && line.startsWith('[sessionEnd] ')) {
      lines.push(JSON.parse(line.slice('[sessionEnd] '.length)) as Record<string, unknown>);
    }
  }) as typeof console.log;
  try {
    run();
  } finally {
    console.log = realLog;
  }
  return lines;
}

function stepMatch(match: Match, ticks: number): void {
  const tickOnce = (match as unknown as { tickOnce(): void }).tickOnce.bind(match);
  for (let i = 0; i < ticks; i += 1) tickOnce();
}

test('lobby leaver gets leftInLobby: true, null match fields, and no bot trace (#416)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-lobby-leave-'));
  const logPath = path.join(dir, 'stats.jsonl');
  const nowMs = 1_700_000_005_000;

  try {
    const pendingSessionEnds = new Map<string, PendingSessionEnd>();
    const emittedKeys = new Set<string>();
    const stats = createStatsRecorder({ logPath, now: () => nowMs });
    const seatKey = (matchId: string, slot: number) => `${matchId}:${slot}`;
    let match: Match | undefined;

    const emitSessionEndOnce = (conn: SessionEndConnLike, m: Match) => {
      const key = seatKey(m.id, conn.slot);
      if (emittedKeys.has(key)) return;
      emittedKeys.add(key);
      logSessionEnd(conn, m);
      stats.recordSessionEnd(conn, m);
    };

    const events: MatchEvents = {
      onStart() {},
      onLobbyUpdate() {},
      onSnapshot() {},
      onEliminated() {},
      onMatchEnd() {},
      onSeatGraceExpired(slot: number) {
        const key = seatKey(match!.id, slot);
        const pending = pendingSessionEnds.get(key);
        if (match && pending) {
          pendingSessionEnds.delete(key);
          emitSessionEndOnce({ slot, ...pending }, match);
        }
      },
    };

    const manager = new RoomManager(() => events, 4, 4);
    const matchId = 'lobby-leaver-1';
    match = manager.createMatch(matchId);
    const seat = match.addSeat('LobbyLeaver', false);
    match.addSeat('OtherPlayer', false);
    match.addSeat('Bot-1', true);
    match.addSeat('Bot-2', true);

    const conn = makeConn('c-leaver');
    conn.match = match;
    conn.slot = seat.slot;

    // Player disconnects while the match is still in the lobby.
    assert.equal(match.phase, 'lobby');
    stashOrEmitSessionEnd(
      { pendingSessionEnds, seatKey, emitSessionEndOnce, now: () => nowMs },
      conn,
    );
    match.markDisconnected(seat.slot);

    // Match starts without the lobby leaver; simulate the bot playing their seat.
    match.start();
    stepMatch(match, 90);
    seat.hitsLanded = 5;
    seat.damageDealt = 42 * 65536;
    seat.attackPresses = 9;
    seat.specialPresses = 2;
    seat.eliminated = true;
    seat.eliminatedAtTick = 90;
    const simFighter = match.sim!.getFighter(seat.slot) as unknown as { koCount: number; deathCount: number };
    simFighter.koCount = 2;
    simFighter.deathCount = 1;
    seat.trace.entries.push([1, 100, 0, 1, 2, 0, 0, 0, 0]);

    const logLines = captureSessionEndLines(() => {
      events.onSeatGraceExpired(seat.slot);
      // Attempting a second emit must remain a no-op (one record per seat).
      events.onSeatGraceExpired(seat.slot);
    });

    match.stop();

    assert.equal(logLines.length, 1, 'exactly one [sessionEnd] console record should be logged');
    const logged = logLines[0]!;
    assert.equal(logged.leftInLobby, true);
    assert.equal(logged.eliminated, false);
    assert.equal(logged.endReason, 'disconnected');
    assert.equal(logged.matchAgeAtLeaveSec, null);
    assert.equal(logged.activePlayMs, null);
    assert.equal(logged.spectatingMs, null);
    assert.equal(logged.leftBeforeFirstElimination, null);
    assert.equal(logged.koCount, null);
    assert.equal(logged.deathCount, null);
    assert.equal(logged.attackPresses, null);
    assert.equal(logged.specialPresses, null);
    assert.equal(logged.hitsLanded, null);
    assert.equal(logged.damageDealt, null);

    const stored = fs
      .readFileSync(logPath, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    assert.equal(stored.length, 1, 'exactly one stored sessionEnd record should be written');
    assert.equal(stored[0]!.leftInLobby, true);
    assert.equal(stored[0]!.eliminated, false);
    assert.equal(stored[0]!.endReason, 'disconnected');
    assert.equal(stored[0]!.matchAgeAtLeaveSec, null);
    assert.equal(stored[0]!.koCount, null);
    assert.equal(stored[0]!.deathCount, null);
    assert.equal(stored[0]!.hitsLanded, null);
    assert.equal(stored[0]!.damageDealt, null);
    assert.deepEqual(stored[0]!.trace, [], 'bot trace entries must not be credited to a lobby leaver');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('player who reconnects in the lobby and later leaves during play is recorded normally (#416)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bf-lobby-resume-'));
  const logPath = path.join(dir, 'stats.jsonl');
  let nowMs = 1_700_000_001_000;

  try {
    const pendingSessionEnds = new Map<string, PendingSessionEnd>();
    const watchers = new Map<string, Set<string>>();
    const stats = createStatsRecorder({ logPath, now: () => nowMs });
    const seatKey = (matchId: string, slot: number) => `${matchId}:${slot}`;
    const watcherSet = (matchId: string) => {
      let s = watchers.get(matchId);
      if (!s) {
        s = new Set();
        watchers.set(matchId, s);
      }
      return s;
    };

    const noopEvents: MatchEvents = {
      onStart() {},
      onLobbyUpdate() {},
      onSnapshot() {},
      onEliminated() {},
      onMatchEnd() {},
      onSeatGraceExpired() {},
    };
    const manager = new RoomManager(() => noopEvents, 4, 4);
    const match = manager.createMatch('lobby-resume-1');
    const seat = match.addSeat('Resumer', false);
    match.addSeat('OtherPlayer', false);

    const conn1 = makeConn('c1');
    conn1.match = match;
    conn1.slot = seat.slot;

    // Disconnect while still in lobby, then reclaim while still in lobby.
    stashOrEmitSessionEnd({ pendingSessionEnds, seatKey, emitSessionEndOnce: () => {}, now: () => nowMs }, conn1);
    match.markDisconnected(seat.slot);

    const conn2 = makeConn('c2');
    const deps: HandlerDeps = {
      manager,
      pendingSessionEnds,
      send() {},
      broadcastLobby() {},
      logConn() {},
      closeWithError() {},
      watcherSet,
      syncWatcherCount(m) { m.setWatcherCount(watcherSet(m.id).size); },
      seatKey,
      emitSessionEndOnce: () => {},
      scheduleDisconnectRelease: () => () => {},
    };
    handleResume(deps, conn2, seat.resumeToken!);
    assert.equal(conn2.match, match, 'expected lobby resume to reclaim the match seat');

    // Now the match starts and the resumed player leaves during active play.
    match.start();
    stepMatch(match, 120);
    seat.hitsLanded = 3;
    seat.damageDealt = 20 * 65536;
    nowMs += 2000;

    stashOrEmitSessionEnd({ pendingSessionEnds, seatKey, emitSessionEndOnce: () => {}, now: () => nowMs }, conn2);
    const pending = pendingSessionEnds.get(seatKey(match.id, seat.slot))!;
    assert.equal(pending.leftInLobby, false);

    const logLines = captureSessionEndLines(() => {
      logSessionEnd({ slot: seat.slot, ...pending }, match);
      stats.recordSessionEnd({ slot: seat.slot, ...pending }, match);
    });

    match.stop();

    assert.equal(logLines[0]!.leftInLobby, undefined);
    assert.equal(logLines[0]!.hitsLanded, 3);
    assert.equal(logLines[0]!.damageDealt, 20);
    assert.ok(typeof logLines[0]!.matchAgeAtLeaveSec === 'number');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
