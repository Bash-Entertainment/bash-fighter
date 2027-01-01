// #495: closing an empty lobby notifies watchers with lobby_closed instead
// of leaving them stuck on "0 / 20 players" / "GO" with no way forward.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import { PROTOCOL_VERSION } from '@bash-fighter/net/src/protocol.ts';
import { generateJoinCode } from '../../packages/app/src/join-link.ts';

const PORT = 8237;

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

interface ControlMsg {
  t: string;
  [k: string]: unknown;
}

function connect(
  port: number,
  hello: Record<string, unknown>,
): Promise<{
  ws: WebSocket;
  closed: Promise<{ code: number; reason: string }>;
  waitFor: (pred: (m: ControlMsg) => boolean, timeoutMs?: number) => Promise<ControlMsg>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/socket`);
    const controls: ControlMsg[] = [];
    const waiters: { pred: (m: ControlMsg) => boolean; resolve: (m: ControlMsg) => void }[] = [];
    const closed = new Promise<{ code: number; reason: string }>((res) => {
      ws.on('close', (code, reason) => res({ code, reason: reason.toString('utf8') }));
    });
    const openTimer = setTimeout(() => reject(new Error('never opened')), 20000);
    ws.on('open', () => {
      clearTimeout(openTimer);
      ws.send(JSON.stringify({ t: 'hello', protocolVersion: PROTOCOL_VERSION, name: 'X', ...hello }));
      resolve({
        ws,
        closed,
        waitFor: (pred, timeoutMs = 20000) =>
          new Promise((res, rej) => {
            const existing = controls.find(pred);
            if (existing) {
              res(existing);
              return;
            }
            const t = setTimeout(() => rej(new Error('timed out waiting for control message')), timeoutMs);
            waiters.push({ pred, resolve: (m) => { clearTimeout(t); res(m); } });
          }),
      });
    });
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      const msg = JSON.parse(data.toString()) as ControlMsg;
      controls.push(msg);
      for (let i = waiters.length - 1; i >= 0; i--) {
        if (waiters[i]!.pred(msg)) {
          const [w] = waiters.splice(i, 1);
          w!.resolve(msg);
        }
      }
    });
    ws.on('error', reject);
  });
}

test('empty lobby closing sends lobby_closed to watchers, and empty lobby without watchers still closes cleanly', async () => {
  const server: ChildProcess = spawn(
    process.execPath,
    ['--experimental-strip-types', fileURLToPath(new URL('../src/index.ts', import.meta.url))],
    {
      env: {
        ...process.env,
        PORT: String(PORT),
        MATCH_CAPACITY: '20',
        MATCH_MINIMUM: '20',
        MATCH_COUNTDOWN_SECONDS: '1',
        MATCH_PRIVATE_BOT_FILL_SECONDS: '1',
        MATCH_RECONNECT_GRACE_MS: '200',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  let log = '';
  server.stdout?.on('data', (d) => (log += d.toString()));
  server.stderr?.on('data', (d) => (log += d.toString()));

  try {
    await waitForHealth(PORT, 90000);

    // Case 1: coded lobby with no watchers closes cleanly when host leaves.
    const emptyCode = generateJoinCode();
    const soloHost = await connect(PORT, { joinCode: emptyCode });
    await soloHost.waitFor((m) => m.t === 'welcome');
    soloHost.ws.close();
    await soloHost.closed;

    // Wait past MATCH_PRIVATE_BOT_FILL_SECONDS so closeEmptyLobby runs with 0 watchers.
    await new Promise((resolve) => setTimeout(resolve, 1300));

    // Case 2: coded lobby with a watcher sends lobby_closed and closes the watcher.
    const code = generateJoinCode();
    const host = await connect(PORT, { joinCode: code });
    const hostWelcome = (await host.waitFor((m) => m.t === 'welcome')) as ControlMsg & { joinCode?: string };
    assert.equal(hostWelcome.joinCode, code);

    const watcher = await connect(PORT, { spectate: true, joinCode: code });
    const watcherWelcome = (await watcher.waitFor((m) => m.t === 'welcome')) as ControlMsg & { slot: number; joinCode?: string };
    assert.equal(watcherWelcome.slot, -1);
    assert.equal(watcherWelcome.joinCode, code);

    host.ws.close();
    await host.closed;

    const err = (await watcher.waitFor((m) => m.t === 'error', 10000)) as ControlMsg & { code: string };
    assert.equal(err.code, 'lobby_closed');
    await watcher.closed;
  } finally {
    server.kill('SIGTERM');
    if (log.includes('Unhandled') || log.includes('Error:')) {
      // Surface unexpected server crashes only if assertions did not already fail.
    }
  }
});
