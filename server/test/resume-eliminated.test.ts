// #415: a player who disconnects briefly and gets eliminated while away should
// resume as a spectator seeing welcome -> matchStart -> eliminated (with their
// placement), instead of hitting resume_invalid.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WebSocket } from 'ws';
import { SnapshotStreamEncoder, type ServerControlMessage } from '@bash-fighter/net/src/protocol.ts';
import type { ClientConn, PendingSessionEnd } from '../src/client-conn.ts';
import type { HandlerDeps } from '../src/handlers/deps.ts';
import { handleResume } from '../src/handlers/resume.ts';
import { RoomManager } from '../src/rooms.ts';
import { stashOrEmitSessionEnd } from '../src/session-end-stash.ts';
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

function stepMatch(match: Match, ticks: number): void {
  const tickOnce = (match as unknown as { tickOnce(): void }).tickOnce.bind(match);
  for (let i = 0; i < ticks; i += 1) tickOnce();
}

test('eliminated disconnected seat resumes as spectator with welcome, matchStart, eliminated, and one sessionEnd (#415)', () => {
  let match: Match | undefined;
  try {
    const pendingSessionEnds = new Map<string, PendingSessionEnd>();
    const seatKey = (matchId: string, slot: number) => `${matchId}:${slot}`;
    const emittedKeys = new Set<string>();
    let emittedCount = 0;

    const noopEvents = (): MatchEvents => ({
      onStart() {},
      onLobbyUpdate() {},
      onSnapshot() {},
      onEliminated() {},
      onMatchSummary() {},
      onMatchEnd() {},
      onSeatGraceExpired() {},
    });

    const prevArenaOverride = process.env.MATCH_ARENA_OVERRIDE;
    const prevShrink = process.env.MATCH_SHRINK_FULLY_CLOSED_TICK;
    process.env.MATCH_ARENA_OVERRIDE = '1';
    process.env.MATCH_SHRINK_FULLY_CLOSED_TICK = '60';
    try {
      const manager = new RoomManager(noopEvents, 3, 3);
      const joinA = manager.joinLobby('Alice', undefined, false, undefined, true);
      joinA.match.arenaRequest = 'battle-royale-20';
      const joinB = manager.joinLobby('Bob', undefined, false, undefined, true);
      const joinC = manager.joinLobby('Cara', undefined, false, undefined, true);
      match = joinA.match;
      match.stop();

      const slotA = joinA.slot;
      const slotB = joinB.slot;
      const slotC = joinC.slot;
      const seatA = match.seats[slotA]!;
      const seatB = match.seats[slotB]!;
      const seatC = match.seats[slotC]!;
      const tokenA = seatA.resumeToken!;
      const tokenB = seatB.resumeToken!;
      const tokenC = seatC.resumeToken!;

      // Move Alice to the outer edge before disconnecting so the closing ring eliminates her first.
      for (let t = 0; t < 300; t += 1) {
        match.setInput(slotA, { buttons: 0, stickX: 65536, stickY: 0 }, t);
        stepMatch(match, 1);
      }
      assert.equal(seatA.eliminated, false, 'Alice disconnects before elimination lands');

      const connOldA = makeConn('conn-a-old');
      connOldA.match = match;
      connOldA.slot = slotA;
      stashOrEmitSessionEnd({ pendingSessionEnds, seatKey, emitSessionEndOnce() {} }, connOldA);
      match.markDisconnected(slotA);

      for (let extra = 0; extra < 1200 && !seatA.eliminated; extra += 1) {
        stepMatch(match, 1);
      }
      assert.equal(seatA.eliminated, true, 'Alice must be eliminated while match is still running');
      assert.equal(match.phase, 'playing', 'Bob and Cara remain alive so the match is still running');
      const expectedPlacement = seatA.eliminatedPlacement ?? match.sim!.getFighter(slotA).placement;

      const sent: ServerControlMessage[] = [];
      const errors: { code: string; message: string }[] = [];
      const watched = new Set<string>();
      const deps: HandlerDeps = {
        manager,
        pendingSessionEnds,
        send(_conn, msg) {
          sent.push(msg);
        },
        closeWithError(_conn, code, message) {
          errors.push({ code, message });
        },
        logConn() {},
        watcherSet: () => watched,
        syncWatcherCount(m) {
          (m as Match).setWatcherCount(watched.size);
        },
        broadcastLobby() {},
        findIncumbentConn(mId, sl) {
          if (mId === match!.id && sl === slotB) return makeConn('conn-b-live');
          return undefined;
        },
        retireConn() {},
        seatKey,
        emitSessionEndOnce(connLike) {
          const key = seatKey(match!.id, connLike.slot);
          if (emittedKeys.has(key)) return;
          emittedKeys.add(key);
          emittedCount += 1;
        },
      };

      const connResumed = makeConn('conn-a-resumed');
      handleResume(deps, connResumed, tokenA);

      assert.equal(errors.length, 0, `unexpected error on eliminated resume: ${JSON.stringify(errors)}`);
      assert.deepEqual(
        sent.map((m) => m.t),
        ['welcome', 'matchStart', 'eliminated'],
      );
      const welcome = sent[0] as Extract<ServerControlMessage, { t: 'welcome' }>;
      const eliminated = sent[2] as Extract<ServerControlMessage, { t: 'eliminated' }>;
      assert.equal(welcome.resumed, true);
      assert.equal(welcome.slot, slotA);
      assert.ok(welcome.resumeToken, 'welcome keeps a non-null token so NetMatch does not treat a live match as ended');
      assert.equal(eliminated.slot, slotA);
      assert.equal(eliminated.placement, expectedPlacement);

      // Must be a spectator whose inputs never reach the simulation and whose disconnect writes no second sessionEnd.
      assert.equal(connResumed.spectating, true);
      const attackBefore = seatA.attackPresses;
      match.setInput(slotA, { buttons: 1, stickX: 65536, stickY: 0 }, 999);
      assert.equal(seatA.attackPresses, attackBefore);
      const serverIndex = readFileSync(new URL('../src/index.ts', import.meta.url), 'utf8');
      assert.match(serverIndex, /function handleBinary[\s\S]*?if \(!conn\.match \|\| conn\.spectating \|\| conn\.slot < 0\) return;/);

      assert.equal(emittedCount, 1, 'stashed sessionEnd must flush exactly once on eliminated resume');
      assert.equal(pendingSessionEnds.has(seatKey(match.id, slotA)), false);
      // Closing the spectator connection must not emit a second sessionEnd.
      stashOrEmitSessionEnd({ pendingSessionEnds, seatKey, emitSessionEndOnce: deps.emitSessionEndOnce! }, connResumed);
      assert.equal(emittedCount, 1);

      // A seat that is still connected (even if eliminated) cannot be taken over.
      seatB.eliminated = true;
      seatB.eliminatedPlacement = 2;
      const intruder = makeConn('intruder');
      handleResume(deps, intruder, tokenB);
      assert.equal(errors.at(-1)?.code, 'resume_seat_taken');

      // An expired token still gets resume_invalid.
      match.markDisconnected(slotC);
      seatC.eliminated = true;
      seatC.eliminatedPlacement = 2;
      seatC.graceEndsAt = Date.now() - 1;
      const expired = makeConn('expired');
      handleResume(deps, expired, tokenC);
      assert.equal(errors.at(-1)?.code, 'resume_invalid');
    } finally {
      if (prevArenaOverride === undefined) delete process.env.MATCH_ARENA_OVERRIDE;
      else process.env.MATCH_ARENA_OVERRIDE = prevArenaOverride;
      if (prevShrink === undefined) delete process.env.MATCH_SHRINK_FULLY_CLOSED_TICK;
      else process.env.MATCH_SHRINK_FULLY_CLOSED_TICK = prevShrink;
    }
  } finally {
    match?.stop();
  }
});
