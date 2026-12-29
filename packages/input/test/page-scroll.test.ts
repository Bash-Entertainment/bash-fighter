import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_P1_BINDING, InputManager, ONLINE_ALIASES } from '../src/index.ts';

function keydown(code: string, extra: Record<string, unknown> = {}): Event {
  const event = new Event('keydown', { cancelable: true });
  return Object.assign(event, { code, ...extra });
}

/** Whether the browser may still act on this key (scroll, search, ...). */
function browserActs(target: EventTarget, event: Event): boolean {
  return target.dispatchEvent(event);
}

function attached(): { manager: InputManager; target: EventTarget } {
  const manager = new InputManager();
  manager.setAliases(0, ONLINE_ALIASES);
  const target = new EventTarget();
  manager.attach(target as unknown as Window);
  return { manager, target };
}

test('jump and arrow keys do not scroll the page around the game', () => {
  const { manager, target } = attached();
  for (const code of ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
    assert.equal(browserActs(target, keydown(code)), false, code);
  }
  manager.detach(target as unknown as Window);
  assert.equal(browserActs(target, keydown('Space')), true, 'outside a match the page scrolls as usual');
});

test('a key the player bound themselves is kept from the browser too', () => {
  const { manager, target } = attached();
  assert.equal(browserActs(target, keydown('PageDown')), true);
  manager.setBinding(0, { ...DEFAULT_P1_BINDING, jump: 'PageDown' });
  assert.equal(browserActs(target, keydown('PageDown')), false);
});

test('browser shortcuts on game keys still work', () => {
  const { target } = attached();
  assert.equal(browserActs(target, keydown('KeyF', { ctrlKey: true })), true);
  assert.equal(browserActs(target, keydown('KeyF', { metaKey: true })), true);
});
