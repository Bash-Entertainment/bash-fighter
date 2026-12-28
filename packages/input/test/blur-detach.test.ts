import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InputManager } from '../src/index.ts';

class CountingWindowTarget {
  private readonly listeners = new Map<string, Set<(e: unknown) => void>>();
  addCount = 0;
  removeCount = 0;

  addEventListener(type: string, cb: (e: unknown) => void): void {
    this.addCount++;
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(cb);
  }

  removeEventListener(type: string, cb: (e: unknown) => void): void {
    if (this.listeners.get(type)?.delete(cb)) {
      this.removeCount++;
    }
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }

  dispatch(type: string, event: unknown): void {
    for (const cb of this.listeners.get(type) ?? []) cb(event);
  }
}

test('InputManager.detach removes its blur listener so repeated attach/detach does not leak (#210)', () => {
  const manager = new InputManager();
  const target = new CountingWindowTarget();

  manager.attach(target as unknown as Window);
  assert.equal(target.listenerCount('blur'), 1);

  manager.detach(target as unknown as Window);
  assert.equal(target.listenerCount('blur'), 0);

  manager.attach(target as unknown as Window);
  assert.equal(target.listenerCount('blur'), 1);

  manager.detach(target as unknown as Window);
  assert.equal(target.listenerCount('blur'), 0);
  assert.equal(target.addCount, target.removeCount);
});

test('InputManager blur listener still resets held keyboard state while attached (#210)', () => {
  const manager = new InputManager();
  manager.setGamepadIndex(0, null);
  manager.setGamepadIndex(1, null);
  const target = new CountingWindowTarget();

  manager.attach(target as unknown as Window);
  target.dispatch('keydown', { preventDefault() {}, code: 'KeyD', target: { tagName: 'DIV', isContentEditable: false } });
  assert.ok(manager.poll()[0]!.stickX > 0);

  target.dispatch('blur', {});
  assert.equal(manager.poll()[0]!.stickX, 0);

  manager.detach(target as unknown as Window);
});
