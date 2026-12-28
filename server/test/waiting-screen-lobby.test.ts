// Waiting-screen fix (this task): the lobby message must carry an honest,
// server-driven countdown even for a lone human sitting through the
// bot-fill grace period, and a seat-holder must be able to force an
// immediate start ("Start now" on the client). See
// packages/app/src/ui/waiting-screen.ts. This test drives the real
// server as a child process and real WebSocket clients, the same
// pattern as bot-fill.test.ts and integration.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { PROTOCOL_VERSION } from '@bash-fighter/net/src/protocol.ts';

// 8099 collided with server/test/integration.test.ts's own hardcoded port;
// moved (2026-09-14) -- see server/test/port-registry.test.ts.
const PORT = 8208;
const CAPACITY = 6;

function waitForHealth(port: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      fetch(`http://localhost:${port}/api/health`)
        .then(() => resolve())
        .catch(() => {
          if (Date.now() > deadline) reject(new Error('server did not come up in time'));
          else setTimeout(tryOnce, 100);
        });
    };
    tryOnce();
  });
}

function spawnServer(env: Record<string, string>): ChildProcess {
  return spawn(
    process.execPath,
    ['--experimental-strip-types', fileURLToPath(new URL('../src/index.ts', import.meta.url))],
    { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] },
  );
}

test('lone human in a lobby is told a real countdown to the bot-fill deadline', async () => {
  const serverProc = spawnServer({
    PORT: String(PORT),
    MATCH_CAPACITY: String(CAPACITY),
    MATCH_MINIMUM: String(CAPACITY),
    MATCH_COUNTDOWN_SECONDS: '60',
    MATCH_BOT_FILL_SECONDS: '5',
    MATCH_BOT_FILL_TARGET: String(CAPACITY),
  });
  let serverLog = '';
  serverProc.stdout?.on('data', (d) => (serverLog += d.toString()));
  serverProc.stderr?.on('data', (d) => (serverLog += d.toString()));

  try {
    await waitForHealth(PORT, 90000);
    const ws = new WebSocket(`ws://localhost:${PORT}/socket`);
    const firstLobby: Promise<{ countdownTicks: number; players: number; capacity: number }> = new Promise(
      (resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no lobby message within timeout. log:\n${serverLog}`)), 8000);
        ws.on('open', () => {
          ws.send(JSON.stringify({ t: 'hello', protocolVersion: PROTOCOL_VERSION, name: 'RealHuman' }));
        });
        ws.on('message', (data, isBinary) => {
          if (isBinary) return;
          const msg = JSON.parse(data.toString('utf8'));
          if (msg.t === 'lobby') {
            clearTimeout(timer);
            resolve(msg);
          }
        });
        ws.on('error', reject);
      },
    );

    const lobby = await firstLobby;
    assert.equal(lobby.players, 1);
    assert.equal(lobby.capacity, CAPACITY);
    assert.ok(lobby.countdownTicks >= 0, 'a lone human must see a real countdown, not an unset -1');
    assert.ok(lobby.countdownTicks <= 5 * 60, 'countdown must not exceed the configured bot-fill grace period');

    ws.close();
  } finally {
    serverProc.kill();
  }
});

test('"start now" from a seat-holder starts immediately with bots, and repeats are a no-op', async () => {
  const serverProc = spawnServer({
    PORT: String(PORT + 1),
    MATCH_CAPACITY: String(CAPACITY),
    MATCH_MINIMUM: String(CAPACITY),
    MATCH_COUNTDOWN_SECONDS: '60',
    MATCH_BOT_FILL_SECONDS: '60',
    MATCH_BOT_FILL_TARGET: String(CAPACITY),
  });
  let serverLog = '';
  serverProc.stdout?.on('data', (d) => (serverLog += d.toString()));
  serverProc.stderr?.on('data', (d) => (serverLog += d.toString()));

  try {
    await waitForHealth(PORT + 1, 90000);
    const ws = new WebSocket(`ws://localhost:${PORT + 1}/socket`);

    const matchStart: Promise<{ names: string[]; numFighters: number }> = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`no matchStart within timeout. log:\n${serverLog}`)), 8000);
      ws.on('open', () => {
        ws.send(JSON.stringify({ t: 'hello', protocolVersion: PROTOCOL_VERSION, name: 'Impatient' }));
      });
      ws.on('message', (data, isBinary) => {
        if (isBinary) return;
        const msg = JSON.parse(data.toString('utf8'));
        if (msg.t === 'lobby') {
          ws.send(JSON.stringify({ t: 'startNow' }));
          setTimeout(() => ws.send(JSON.stringify({ t: 'startNow' })), 200);
        } else if (msg.t === 'matchStart') {
          clearTimeout(timer);
          resolve({ names: msg.names, numFighters: msg.numFighters });
        }
      });
      ws.on('error', reject);
    });

    const { names, numFighters } = await matchStart;
    assert.equal(numFighters, CAPACITY, 'start now should still fill up to the bot-fill target');
    assert.equal(names[0], 'Impatient');
    for (const n of names.slice(1)) {
      assert.ok(n.startsWith('CPU '), `bot name "${n}" should be clearly distinguishable from a human's`);
    }

    ws.close();
  } finally {
    serverProc.kill();
  }
});

test('"start now" from a connection with no seat (pre-hello) is ignored', async () => {
  const serverProc = spawnServer({
    PORT: String(PORT + 2),
    MATCH_CAPACITY: String(CAPACITY),
    MATCH_MINIMUM: String(CAPACITY),
    MATCH_COUNTDOWN_SECONDS: '60',
    MATCH_BOT_FILL_SECONDS: '60',
    MATCH_BOT_FILL_TARGET: String(CAPACITY),
  });
  let serverLog = '';
  serverProc.stdout?.on('data', (d) => (serverLog += d.toString()));
  serverProc.stderr?.on('data', (d) => (serverLog += d.toString()));

  try {
    await waitForHealth(PORT + 2, 90000);
    const ws = new WebSocket(`ws://localhost:${PORT + 2}/socket`);
    await new Promise<void>((resolve, reject) => {
      ws.on('open', resolve);
      ws.on('error', reject);
    });
    ws.send(JSON.stringify({ t: 'startNow' }));

    await new Promise((r) => setTimeout(r, 500));
    assert.equal(ws.readyState, WebSocket.OPEN, 'server must not crash or drop the connection on a seatless startNow');
    const health = await fetch(`http://localhost:${PORT + 2}/api/health`).then((r) => r.json());
    assert.equal(health.playerCount, 0, 'no seat was ever taken, so no player should be counted');

    ws.close();
  } finally {
    serverProc.kill();
  }
});

test('public lobby hides disconnected players from count/names and bot-fills cleanly to capacity (#360)', async () => {
  const port = 8240;
  const serverProc = spawnServer({
    PORT: String(port),
    MATCH_CAPACITY: String(CAPACITY),
    MATCH_MINIMUM: '3',
    MATCH_COUNTDOWN_SECONDS: '60',
    MATCH_BOT_FILL_SECONDS: '2',
    MATCH_BOT_FILL_TARGET: String(CAPACITY),
  });
  let serverLog = '';
  serverProc.stdout?.on('data', (d) => (serverLog += d.toString()));
  serverProc.stderr?.on('data', (d) => (serverLog += d.toString()));

  try {
    await waitForHealth(port, 90000);
    const alice = new WebSocket(`ws://localhost:${port}/socket`);
    await new Promise<void>((resolve, reject) => {
      alice.on('open', () => {
        alice.send(JSON.stringify({ t: 'hello', protocolVersion: PROTOCOL_VERSION, name: 'Alice' }));
        resolve();
      });
      alice.on('error', reject);
    });
    await new Promise((r) => setTimeout(r, 150));

    const bob = new WebSocket(`ws://localhost:${port}/socket`);
    const bobMsgs: Array<{ t: string; players?: number; names?: string[]; numFighters?: number }> = [];
    bob.on('message', (data, isBinary) => {
      if (!isBinary) bobMsgs.push(JSON.parse(data.toString('utf8')));
    });
    await new Promise<void>((resolve, reject) => {
      bob.on('open', () => {
        bob.send(JSON.stringify({ t: 'hello', protocolVersion: PROTOCOL_VERSION, name: 'Bob' }));
        resolve();
      });
      bob.on('error', reject);
    });

    const waitBob = (pred: (m: { t: string; players?: number; names?: string[]; numFighters?: number }) => boolean, timeoutMs = 8000) =>
      new Promise<{ t: string; players?: number; names?: string[]; numFighters?: number }>((resolve, reject) => {
        const check = setInterval(() => {
          const hit = bobMsgs.find(pred);
          if (hit) {
            clearTimeout(timer);
            clearInterval(check);
            resolve(hit);
          }
        }, 25);
        const timer = setTimeout(() => {
          clearInterval(check);
          reject(new Error(`timed out waiting for Bob msg; seen=${JSON.stringify(bobMsgs)}; log:\n${serverLog}`));
        }, timeoutMs);
      });

    await waitBob((m) => m.t === 'lobby' && m.players === 2);
    alice.close();

    const afterDrop = await waitBob((m) => m.t === 'lobby' && m.players === 1);
    assert.deepEqual(afterDrop.names, ['Bob'], 'disconnected player must not be shown in waiting room names');

    const started = await waitBob((m) => m.t === 'matchStart');
    assert.equal(started.numFighters, CAPACITY, 'bot-fill must not exceed match capacity when disconnected seats exist');

    bob.close();
  } finally {
    serverProc.kill();
  }
});

test('public lobby closes instead of starting when countdown ends with nobody connected (#360)', async () => {
  const port = 8241;
  const serverProc = spawnServer({
    PORT: String(port),
    MATCH_CAPACITY: '4',
    MATCH_MINIMUM: '2',
    MATCH_COUNTDOWN_SECONDS: '1',
    MATCH_BOT_FILL_SECONDS: '60',
    MATCH_BOT_FILL_TARGET: '4',
  });
  let serverLog = '';
  serverProc.stdout?.on('data', (d) => (serverLog += d.toString()));
  serverProc.stderr?.on('data', (d) => (serverLog += d.toString()));

  try {
    await waitForHealth(port, 90000);
    const alice = new WebSocket(`ws://localhost:${port}/socket`);
    await new Promise<void>((resolve, reject) => {
      alice.on('open', () => {
        alice.send(JSON.stringify({ t: 'hello', protocolVersion: PROTOCOL_VERSION, name: 'Alice' }));
        resolve();
      });
      alice.on('error', reject);
    });
    await new Promise((r) => setTimeout(r, 100));

    const bob = new WebSocket(`ws://localhost:${port}/socket`);
    const sawTwoPlayers = new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`never saw 2-player countdown; log:\n${serverLog}`)), 8000);
      bob.on('message', (data, isBinary) => {
        if (isBinary) return;
        const msg = JSON.parse(data.toString('utf8'));
        if (msg.t === 'lobby' && msg.players === 2) {
          clearTimeout(timer);
          resolve();
        }
      });
    });
    await new Promise<void>((resolve, reject) => {
      bob.on('open', () => {
        bob.send(JSON.stringify({ t: 'hello', protocolVersion: PROTOCOL_VERSION, name: 'Bob' }));
        resolve();
      });
      bob.on('error', reject);
    });

    await sawTwoPlayers;
    alice.close();
    bob.close();

    // Wait past the 1s countdown; empty lobby must close without starting.
    const deadline = Date.now() + 5000;
    let health = { matchCount: 1, playerCount: 0 };
    while (Date.now() < deadline) {
      health = (await fetch(`http://localhost:${port}/api/health`).then((r) => r.json())) as {
        matchCount: number;
        playerCount: number;
      };
      if (health.matchCount === 0) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    assert.equal(health.matchCount, 0, `empty lobby must close when countdown ends; log:\n${serverLog}`);
    assert.doesNotMatch(serverLog, /\[matchStart\]/, 'must not start a match with nobody connected');
  } finally {
    serverProc.kill();
  }
});

test('closing an empty lobby flushes one [sessionEnd] record with endReason "disconnected" (#360)', async () => {
  const port = 8242;
  const serverProc = spawnServer({
    PORT: String(port),
    MATCH_CAPACITY: '4',
    MATCH_MINIMUM: '2',
    MATCH_COUNTDOWN_SECONDS: '60',
    MATCH_BOT_FILL_SECONDS: '1',
    MATCH_BOT_FILL_TARGET: '4',
    MATCH_RECONNECT_GRACE_MS: '60000',
  });
  let serverLog = '';
  serverProc.stdout?.on('data', (d) => (serverLog += d.toString()));
  serverProc.stderr?.on('data', (d) => (serverLog += d.toString()));

  try {
    await waitForHealth(port, 90000);
    const solo = new WebSocket(`ws://localhost:${port}/socket`);
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for welcome; log:\n${serverLog}`)), 8000);
      solo.on('open', () => {
        solo.send(JSON.stringify({ t: 'hello', protocolVersion: PROTOCOL_VERSION, name: 'SoloLeaver' }));
      });
      solo.on('message', (data, isBinary) => {
        if (isBinary) return;
        const msg = JSON.parse(data.toString('utf8'));
        if (msg.t === 'welcome') {
          clearTimeout(timer);
          resolve();
        }
      });
      solo.on('error', reject);
    });

    solo.close();

    const deadline = Date.now() + 8000;
    let sessionEndLines: string[] = [];
    let health = { matchCount: 1 };
    while (Date.now() < deadline) {
      health = (await fetch(`http://localhost:${port}/api/health`).then((r) => r.json())) as { matchCount: number };
      sessionEndLines = serverLog.split(/\r?\n/).filter((l) => l.startsWith('[sessionEnd] '));
      if (health.matchCount === 0 && sessionEndLines.length > 0) break;
      await new Promise((r) => setTimeout(r, 100));
    }

    assert.equal(health.matchCount, 0, `empty lobby should close after bot-fill delay; log:\n${serverLog}`);
    assert.doesNotMatch(serverLog, /\[matchStart\]/, 'empty lobby must not start a match');
    assert.equal(sessionEndLines.length, 1, `expected exactly one [sessionEnd] line; log:\n${serverLog}`);
    const payload = JSON.parse(sessionEndLines[0]!.slice('[sessionEnd] '.length)) as { endReason: string };
    assert.equal(payload.endReason, 'disconnected');
  } finally {
    serverProc.kill();
  }
});
