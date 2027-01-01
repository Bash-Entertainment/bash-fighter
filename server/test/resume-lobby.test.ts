// Regression test for #292: resuming a disconnected seat while the match is
// still in the lobby must broadcast the lobby instead of sending a false
// matchStart, and must preserve `joinCode` on `welcome` for private lobbies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { SnapshotStreamEncoder, type ServerControlMessage } from '@bash-fighter/net/src/protocol.ts';
import type { ClientConn, PendingSessionEnd } from '../src/client-conn.ts';
import { handleResume } from '../src/handlers/resume.ts';
import type { HandlerDeps } from '../src/handlers/deps.ts';
import { RoomManager } from '../src/rooms.ts';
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
    connectedAt: Date.now(),
    reconnectCount: 0,
    requeuedAtJoin: false,
    ignoredMessages: 0,
  };
}

function setupHarness() {
  const pendingSessionEnds = new Map<string, PendingSessionEnd>();
  const watchers = new Map<string, Set<string>>();
  const sent: Array<{ connId: string; msg: ServerControlMessage }> = [];
  const lobbyBroadcasts: Match[] = [];

  const seatKey = (matchId: string, slot: number) => `${matchId}:${slot}`;
  const watcherSet = (matchId: string) => {
    let set = watchers.get(matchId);
    if (!set) {
      set = new Set();
      watchers.set(matchId, set);
    }
    return set;
  };
  const syncWatcherCount = (match: { id: string; setWatcherCount: (n: number) => void }) => {
    match.setWatcherCount(watcherSet(match.id).size);
  };

  const noopMatchEvents = (): MatchEvents => ({
    onStart() {},
    onLobbyUpdate() {},
    onSnapshot() {},
    onEliminated() {},
    onMatchSummary() {},
    onMatchEnd() {},
    onSeatGraceExpired() {},
  });

  const manager = new RoomManager(noopMatchEvents, 4, 4);

  const deps: HandlerDeps = {
    manager,
    pendingSessionEnds,
    send(conn, msg) {
      sent.push({ connId: conn.id, msg });
    },
    closeWithError(_c, code, message) {
      throw new Error(`unexpected error frame ${code}: ${message}`);
    },
    logConn() {},
    watcherSet,
    syncWatcherCount,
    broadcastLobby(match) {
      lobbyBroadcasts.push(match);
    },
    findIncumbentConn() {
      return undefined;
    },
    retireConn() {},
    seatKey,
    emitSessionEndOnce() {},
  };

  return { manager, deps, sent, lobbyBroadcasts };
}

test('resuming a disconnected seat in a coded lobby sends welcome with joinCode, broadcasts lobby, and sends no matchStart (#292)', () => {
  const h = setupHarness();
  const join = h.manager.joinLobby('Host', undefined, false, undefined, false, 'ABCD');
  const match = join.match;
  try {
    const token = match.seats[join.slot]!.resumeToken!;
    assert.equal(match.phase, 'lobby');
    assert.equal(match.joinCode, 'ABCD');

    match.markDisconnected(join.slot);

    const resumedConn = makeConn('conn-reloaded');
    handleResume(h.deps, resumedConn, token);

    const messages = h.sent.filter((s) => s.connId === 'conn-reloaded').map((s) => s.msg);
    const welcome = messages.find((m) => m.t === 'welcome');
    assert.ok(welcome && welcome.t === 'welcome');
    assert.equal(welcome.resumed, true);
    assert.equal(welcome.joinCode, 'ABCD');
    assert.equal(messages.some((m) => m.t === 'matchStart'), false, 'must not send matchStart while match is in lobby');
    assert.deepEqual(h.lobbyBroadcasts, [match]);
  } finally {
    h.manager.startNow(match);
    match.stop();
  }
});

test('resuming a disconnected seat in a public lobby omits joinCode, broadcasts lobby, and sends no matchStart (#292)', () => {
  const h = setupHarness();
  const join = h.manager.joinLobby('Player');
  const match = join.match;
  try {
    const token = match.seats[join.slot]!.resumeToken!;
    assert.equal(match.phase, 'lobby');
    assert.equal(match.joinCode, undefined);

    match.markDisconnected(join.slot);

    const resumedConn = makeConn('conn-reloaded-public');
    handleResume(h.deps, resumedConn, token);

    const messages = h.sent.filter((s) => s.connId === 'conn-reloaded-public').map((s) => s.msg);
    const welcome = messages.find((m) => m.t === 'welcome');
    assert.ok(welcome && welcome.t === 'welcome');
    assert.equal(welcome.resumed, true);
    assert.equal('joinCode' in welcome, false);
    assert.equal(messages.some((m) => m.t === 'matchStart'), false);
    assert.deepEqual(h.lobbyBroadcasts, [match]);
  } finally {
    h.manager.startNow(match);
    match.stop();
  }
});

test('resuming a disconnected seat in a started match still sends matchStart and does not broadcast lobby (#292)', () => {
  const h = setupHarness();
  const join = h.manager.joinLobby('Alice');
  h.manager.joinLobby('Bob');
  const match = join.match;
  try {
    h.manager.startNow(match);
    match.stop();
    assert.equal(match.phase, 'playing');

    const token = match.seats[join.slot]!.resumeToken!;
    match.markDisconnected(join.slot);

    const resumedConn = makeConn('conn-midmatch');
    handleResume(h.deps, resumedConn, token);

    const messages = h.sent.filter((s) => s.connId === 'conn-midmatch').map((s) => s.msg);
    assert.ok(messages.some((m) => m.t === 'welcome'));
    assert.ok(messages.some((m) => m.t === 'matchStart'));
    assert.equal(h.lobbyBroadcasts.length, 0);
  } finally {
    match.stop();
  }
});

test('disconnected lobby seat is excluded from filledSlots, controlled by a bot at start, and reclaimed on mid-match resume (#360)', () => {
  const h = setupHarness();
  const joinBob = h.manager.joinLobby('Bob');
  const joinAlice = h.manager.joinLobby('Alice');
  const match = joinBob.match;
  try {
    assert.equal(match.filledSlots, 2);
    match.markDisconnected(joinAlice.slot);
    assert.equal(match.filledSlots, 1, 'disconnected waiting-room seat must not count toward filledSlots');

    const aliceToken = match.seats[joinAlice.slot]!.resumeToken!;
    h.manager.startNow(match);
    match.stop();

    const bots = (match as unknown as { bots: Map<number, unknown> }).bots;
    assert.equal(bots.has(joinAlice.slot), true, 'disconnected seat must be bot-controlled when match starts');

    const sim = match.sim!;
    const startX = sim.getFighter(joinAlice.slot).posX;
    for (let i = 0; i < 240; i++) {
      (match as unknown as { tickOnce(): void }).tickOnce();
    }
    const endX = sim.getFighter(joinAlice.slot).posX;
    assert.notEqual(endX, startX, 'bot-controlled seat must move rather than standing still');

    const resumedAlice = makeConn('conn-alice-late');
    handleResume(h.deps, resumedAlice, aliceToken);
    assert.equal(bots.has(joinAlice.slot), false, 'reclaiming the seat must return control to the human');
  } finally {
    match.stop();
  }
});

test('a private lobby host who is away for two minutes keeps their seat; a public one is held for 45 s', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'] });
  const h = setupHarness();
  const host = h.manager.joinLobby('Host', undefined, false, undefined, false, 'WXYZ');
  const stranger = h.manager.joinLobby('Stranger', undefined, false, undefined, false);
  assert.notEqual(host.match, stranger.match);
  const hostToken = host.match.seats[host.slot]!.resumeToken!;
  const strangerToken = stranger.match.seats[stranger.slot]!.resumeToken!;
  h.manager.joinLobby('Friend', undefined, false, undefined, false, 'WXYZ');
  try {
    host.match.markDisconnected(host.slot);
    stranger.match.markDisconnected(stranger.slot);
    t.mock.timers.tick(120_000);
    assert.equal(host.match.phase, 'lobby');
    assert.equal(host.match.findReclaimableSeat(hostToken)?.slot, host.slot);
    assert.equal(stranger.match.findReclaimableSeat(strangerToken), undefined);
  } finally {
    host.match.stop();
    stranger.match.stop();
  }
});
