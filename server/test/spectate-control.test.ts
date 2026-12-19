// Regression tests for issue #236: `{t:'spectate'}` sent before `hello`
// must not poison a later join into a ghost fighter, and `{t:'spectate'}` sent
// after seating must release the seat cleanly rather than leaving a zombie seat.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { WebSocket } from 'ws';
import { PROTOCOL_VERSION } from '@bash-fighter/net/src/protocol.ts';

const PORT = 8236;

interface ControlMsg {
  t: string;
  [k: string]: unknown;
}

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

function connectSocket(port: number): Promise<{
  ws: WebSocket;
  waitFor: (pred: (m: ControlMsg) => boolean, timeoutMs?: number) => Promise<ControlMsg>;
}> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://localhost:${port}/socket`);
    const controls: ControlMsg[] = [];
    const waiters: { pred: (m: ControlMsg) => boolean; resolve: (m: ControlMsg) => void }[] = [];
    const openTimer = setTimeout(() => reject(new Error('never opened')), 15000);
    ws.on('open', () => {
      clearTimeout(openTimer);
      resolve({
        ws,
        waitFor: (pred, timeoutMs = 15000) =>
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

test('post-seat {t:spectate} releases the seat so reconnect is not blocked and pre-hello {t:spectate} is ignored (#236)', async () => {
  const serverProc: ChildProcess = spawn('node', ['server/src/index.ts'], {
    env: { ...process.env, PORT: String(PORT), LOBBY_COUNTDOWN_MS: '60000' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  serverProc.stdout?.on('data', (c) => { serverLog += c.toString(); });
  serverProc.stderr?.on('data', (c) => { serverLog += c.toString(); });

  try {
    await waitForHealth(PORT, 15000);

    // 1. Pre-hello {t:'spectate'} is ignored and does not prevent normal lobby seat admission.
    const c1 = await connectSocket(PORT);
    c1.ws.send(JSON.stringify({ t: 'spectate' }));
    c1.ws.send(JSON.stringify({ t: 'hello', protocolVersion: PROTOCOL_VERSION, name: 'First' }));
    const w1 = await c1.waitFor((m) => m.t === 'welcome');
    assert.equal(typeof w1.slot, 'number');
    assert.ok((w1.slot as number) >= 0);

    // 2. Sending {t:'spectate'} after seating releases the seat cleanly even while c1 stays open
    //    so a fresh socket can resume that token instead of hitting resume_seat_taken.
    c1.ws.send(JSON.stringify({ t: 'spectate' }));
    await new Promise((r) => setTimeout(r, 100));

    const c2 = await connectSocket(PORT);
    c2.ws.send(JSON.stringify({
      t: 'hello',
      protocolVersion: PROTOCOL_VERSION,
      name: 'First',
      resume: w1.resumeToken,
    }));
    const w2 = await c2.waitFor((m) => m.t === 'welcome' || m.t === 'error');
    assert.equal(w2.t, 'welcome', `expected resumed welcome, got ${JSON.stringify(w2)}\nlog:\n${serverLog}`);
    assert.equal(w2.resumed, true);
    assert.equal(w2.slot, w1.slot);
    c1.ws.close();
    c2.ws.close();
  } finally {
    serverProc.kill();
  }
});
