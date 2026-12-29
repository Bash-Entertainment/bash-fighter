// A real session loaded the game, spent 15s in a live match and pressed
// nothing. The quiet hint strip is easy to read past, so after 5s of silence
// it escalates. Pinned at source level: this repo has no DOM in tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ControlsHint } from '../src/ui/controls-hint.ts';

const src = readFileSync(new URL('../src/ui/controls-hint.ts', import.meta.url), 'utf8');
const keycapsSrc = readFileSync(new URL('../src/ui/binding-keycaps.ts', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');

test('the hint escalates after a few seconds of no input', () => {
  assert.match(src, /URGENT_AFTER_MS = 5000/);
  assert.match(src, /setTimeout\(\(\) => this\.escalate\(\), URGENT_AFTER_MS\)/);
  assert.match(src, /classList\.add\('urgent'\)/);
  assert.match(keycapsSrc, /You are in the match/);
});

test('acknowledging input drops the urgent state', () => {
  const ack = src.slice(src.indexOf('private acknowledge'));
  assert.match(ack, /classList\.remove\('urgent'\)/);
});

test('the urgent state has its own CSS rule', () => {
  assert.match(css, /\.controls-hint\.urgent\s*\{/);
});

test('the hint has no time limit while the player has pressed nothing', () => {
  const show = src.slice(src.indexOf('private show'), src.indexOf('private escalate'));
  assert.doesNotMatch(show, /this\.fade\(\)/);
});

test('isVisible is false before showing, true while shown, and false after dispose', () => {
  const originals = ['document', 'window', 'localStorage'].map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  const classes = new Set(['hidden']);
  const element = {
    classList: {
      contains: (name: string) => classes.has(name),
      add: (...names: string[]) => names.forEach((name) => classes.add(name)),
      remove: (...names: string[]) => names.forEach((name) => classes.delete(name)),
      toggle: (name: string, force?: boolean) => {
        const next = force ?? !classes.has(name);
        if (next) classes.add(name);
        else classes.delete(name);
        return next;
      },
    },
    textContent: '',
    id: '',
  };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { createElement: () => element },
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { addEventListener: () => undefined, removeEventListener: () => undefined },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => null, setItem: () => undefined },
  });
  try {
    const hint = new ControlsHint({ appendChild: () => undefined } as unknown as HTMLElement);
    assert.equal(hint.isVisible, false);
    hint.maybeShow();
    assert.equal(hint.isVisible, true);
    hint.dispose();
    assert.equal(hint.isVisible, false);
  } finally {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});
