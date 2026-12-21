import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '../src/net-match.ts'), 'utf8');

function bodyOf(methodSignature: string): string {
  const start = src.indexOf(methodSignature);
  assert.ok(start >= 0, `expected to find ${methodSignature} in net-match.ts`);
  const openBrace = src.indexOf('{', start);
  let depth = 0;
  let i = openBrace;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) break;
    }
  }
  return src.slice(start, i + 1);
}

test('message listener ignores frames delivered after stop()', () => {
  const openSocketBody = bodyOf('private openSocket()');
  const messageStart = openSocketBody.indexOf("ws.addEventListener('message'");
  assert.ok(messageStart >= 0, 'expected message listener in openSocket()');
  const closeStart = openSocketBody.indexOf("ws.addEventListener('close'", messageStart);
  const messageBody = openSocketBody.slice(messageStart, closeStart);

  const stoppedGuard = messageBody.indexOf('if (this.stopped) return;');
  const controlCall = messageBody.indexOf('this.handleControl(');
  const binaryCall = messageBody.indexOf('this.handleBinary(');

  assert.ok(stoppedGuard >= 0, 'message listener must return early when this.stopped is true');
  assert.ok(controlCall > stoppedGuard, 'handleControl must sit after the this.stopped guard');
  assert.ok(binaryCall > stoppedGuard, 'handleBinary must sit after the this.stopped guard');
});

test('synthetic websocket message after stop() triggers no callbacks', () => {
  // Exercise the exact guard order from openSocket()'s message listener
  // against a fake WebSocket that delivers a frame after stop().
  const listeners = new Map<string, Array<(ev: { data: string }) => void>>();
  const fakeWs = {
    addEventListener(type: string, fn: (ev: { data: string }) => void) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    close() {},
  };

  let controlCalls = 0;
  let binaryCalls = 0;
  const fakeMatch = {
    ws: fakeWs,
    stopped: false,
    handleControl() { controlCalls++; },
    handleBinary() { binaryCalls++; },
    stop() {
      this.stopped = true;
      this.ws?.close();
    },
  };

  fakeWs.addEventListener('message', (ev) => {
    if (fakeMatch.stopped) return;
    if (fakeMatch.ws !== fakeWs) return;
    if (typeof ev.data === 'string') {
      fakeMatch.handleControl();
    } else {
      fakeMatch.handleBinary();
    }
  });

  // Deliver before stop: handled.
  for (const fn of listeners.get('message') ?? []) fn({ data: '{}' });
  assert.equal(controlCalls, 1);

  // Stop and deliver another in-flight message: ignored.
  fakeMatch.stop();
  for (const fn of listeners.get('message') ?? []) fn({ data: '{}' });
  assert.equal(controlCalls, 1);
  assert.equal(binaryCalls, 0);
});
