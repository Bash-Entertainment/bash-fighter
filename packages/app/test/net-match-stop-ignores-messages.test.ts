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
