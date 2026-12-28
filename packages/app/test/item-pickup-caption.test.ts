import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ItemPickupCaption, ITEM_PICKUP_CAPTION_STORAGE_KEY } from '../src/item-pickup-caption.ts';
import { ItemTypeId } from '../../sim/src/items/types.ts';

class FakeElement {
  className = '';
  textContent = '';
  attributes = new Map<string, string>();
  removed = false;
  classList = {
    values: new Set<string>(['hidden']),
    add: (...values: string[]) => values.forEach((value) => this.classList.values.add(value)),
    remove: (...values: string[]) => values.forEach((value) => this.classList.values.delete(value)),
  };
  setAttribute(name: string, value: string): void { this.attributes.set(name, value); }
  remove(): void { this.removed = true; }
}

function setup(blocked = false, touch = false, durationMs = 1000) {
  const oldDocument = globalThis.document;
  const oldWindow = globalThis.window;
  const children: FakeElement[] = [];
  (globalThis as unknown as { document: unknown }).document = {
    createElement: () => new FakeElement(),
  };
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  };
  let isBlocked = blocked;
  let isTouchActive = touch;
  const caption = new ItemPickupCaption({ appendChild: (el: FakeElement) => children.push(el) } as unknown as HTMLElement, {
    attackLabel: () => 'F',
    isTouchActive: () => isTouchActive,
    isBlocked: () => isBlocked,
    storage,
    durationMs,
  });
  return {
    caption,
    el: children[0] as FakeElement,
    values,
    storage,
    block: (value: boolean) => { isBlocked = value; },
    touch: (value: boolean) => { isTouchActive = value; },
    restore: () => {
      (globalThis as unknown as { document: unknown }).document = oldDocument;
      (globalThis as unknown as { window: unknown }).window = oldWindow;
    },
  };
}

test('item pickup caption uses the current keyboard binding and persists each kind once after full duration', (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const t = setup();
  try {
    t.caption.pickup(0, 2, ItemTypeId.THROWN, 0);
    assert.equal(t.el.textContent, 'Brick: press F to throw it');
    assert.deepEqual(JSON.parse(t.values.get(ITEM_PICKUP_CAPTION_STORAGE_KEY) ?? '[]'), []);

    ctx.mock.timers.tick(999);
    assert.equal(t.el.classList.values.has('hidden'), false);
    assert.deepEqual(JSON.parse(t.values.get(ITEM_PICKUP_CAPTION_STORAGE_KEY) ?? '[]'), []);

    ctx.mock.timers.tick(1);
    assert.equal(t.el.classList.values.has('hidden'), true);
    assert.deepEqual(JSON.parse(t.values.get(ITEM_PICKUP_CAPTION_STORAGE_KEY) ?? '[]'), ['brick']);

    t.caption.release(0, 2);
    t.caption.pickup(0, 3, ItemTypeId.THROWN, 0);
    assert.equal(t.el.classList.values.has('hidden'), true);
    const reloadedElements: FakeElement[] = [];
    const reloaded = new ItemPickupCaption({ appendChild: (el: FakeElement) => { reloadedElements.push(el); } } as unknown as HTMLElement, {
      attackLabel: () => 'F', isTouchActive: () => false, isBlocked: () => false, storage: t.storage,
    });
    reloaded.pickup(0, 5, ItemTypeId.THROWN, 0);
    assert.equal(reloadedElements[0]?.classList.values.has('hidden'), true);
    reloaded.clear();
  } finally { t.caption.clear(); t.restore(); }
});

test('item pickup caption says tap Attack on touch and wraps the full bat instruction', () => {
  const t = setup(false, true);
  try {
    t.caption.pickup(0, 1, ItemTypeId.BAT, 0);
    assert.equal(t.el.textContent, 'Bat: tap Attack to swing it. One swing only.');
    assert.equal(t.el.classList.values.has('hidden'), false);
  } finally { t.caption.clear(); t.restore(); }
});

test('item pickup caption ignores other fighters and waits for blocking UI', () => {
  const t = setup(true);
  try {
    t.caption.pickup(1, 1, ItemTypeId.BOMB, 0);
    assert.equal(t.el.classList.values.has('hidden'), true);
    t.caption.pickup(0, 4, ItemTypeId.BOMB, 0);
    assert.equal(t.el.classList.values.has('hidden'), true);
    t.block(false);
    t.caption.update();
    assert.equal(t.el.textContent, 'Bomb: press F to drop it, then get away');
  } finally { t.caption.clear(); t.restore(); }
});

test('item pickup caption drops a pending item if it is released before display', () => {
  const t = setup(true);
  try {
    t.caption.pickup(0, 7, ItemTypeId.HEAL, 0);
    t.caption.release(0, 7);
    t.block(false);
    t.caption.update();
    assert.equal(t.el.classList.values.has('hidden'), true);
  } finally { t.caption.clear(); t.restore(); }
});

test('item pickup caption hides early when the active item leaves the holder', () => {
  const t = setup();
  try {
    t.caption.pickup(0, 8, ItemTypeId.HEAL, 0);
    assert.equal(t.el.textContent, 'Medkit: press F to heal');
    t.caption.release(0, 8);
    assert.equal(t.el.classList.values.has('hidden'), true);
  } finally { t.caption.clear(); t.restore(); }
});

test('item pickup caption hides if a blocking hint appears while it is visible and shows again on next pickup', (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const t = setup();
  try {
    t.caption.pickup(0, 9, ItemTypeId.BOMB, 0);
    assert.equal(t.el.classList.values.has('hidden'), false);
    ctx.mock.timers.tick(500);
    t.block(true);
    t.caption.update();
    assert.equal(t.el.classList.values.has('hidden'), true);
    assert.deepEqual(JSON.parse(t.values.get(ITEM_PICKUP_CAPTION_STORAGE_KEY) ?? '[]'), []);

    // Even once the original timer window would have elapsed, cutting it short leaves it unseen.
    ctx.mock.timers.tick(1000);
    t.block(false);
    t.caption.release(0, 9);
    t.caption.pickup(0, 10, ItemTypeId.BOMB, 0);
    assert.equal(t.el.classList.values.has('hidden'), false);
    assert.equal(t.el.textContent, 'Bomb: press F to drop it, then get away');

    // Completing the full duration marks it seen and suppresses future pickups.
    ctx.mock.timers.tick(1000);
    assert.equal(t.el.classList.values.has('hidden'), true);
    assert.deepEqual(JSON.parse(t.values.get(ITEM_PICKUP_CAPTION_STORAGE_KEY) ?? '[]'), ['bomb']);
    t.caption.release(0, 10);
    t.caption.pickup(0, 11, ItemTypeId.BOMB, 0);
    assert.equal(t.el.classList.values.has('hidden'), true);
  } finally { t.caption.clear(); t.restore(); }
});

test('item pickup caption released early shows again on next pickup', (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const t = setup();
  try {
    t.caption.pickup(0, 1, ItemTypeId.BAT, 0);
    assert.equal(t.el.classList.values.has('hidden'), false);
    ctx.mock.timers.tick(300);
    t.caption.release(0, 1);
    assert.equal(t.el.classList.values.has('hidden'), true);
    assert.deepEqual(JSON.parse(t.values.get(ITEM_PICKUP_CAPTION_STORAGE_KEY) ?? '[]'), []);

    t.caption.pickup(0, 2, ItemTypeId.BAT, 0);
    assert.equal(t.el.classList.values.has('hidden'), false);
  } finally { t.caption.clear(); t.restore(); }
});

test('using the item after a second counts as having read the caption', (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const t = setup(false, false, 3000);
  try {
    t.caption.pickup(0, 1, ItemTypeId.THROWN, 0);
    ctx.mock.timers.tick(1200);
    t.caption.release(0, 1);
    assert.deepEqual(JSON.parse(t.values.get(ITEM_PICKUP_CAPTION_STORAGE_KEY) ?? '[]'), ['brick']);
  } finally { t.caption.clear(); t.restore(); }
});

test('item pickup caption keeps in-memory first-seen state when storage writes fail', (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const t = setup();
  const broken = { getItem: () => null, setItem: () => { throw new Error('blocked'); } };
  const elements: FakeElement[] = [];
  const original = new ItemPickupCaption({ appendChild: (item: FakeElement) => { elements.push(item); } } as unknown as HTMLElement, {
    attackLabel: () => 'F', isTouchActive: () => false, isBlocked: () => false, storage: broken, durationMs: 1000,
  });
  try {
    original.pickup(0, 1, ItemTypeId.HEAL, 0);
    ctx.mock.timers.tick(1000);
    original.release(0, 1);
    original.pickup(0, 2, ItemTypeId.HEAL, 0);
    assert.equal(elements[0]?.classList.values.has('hidden'), true);
  } finally { original.clear(); t.restore(); }
});
