import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MoveId } from '@bash-fighter/sim';
import {
  ANCHOR_CHARACTER,
  BALLAST_CHARACTER,
  PLACEHOLDER_CHARACTER,
  REED_CHARACTER,
  SCRAPPER_CHARACTER,
  VOLTLING_CHARACTER,
  WISP_CHARACTER,
  ZEPHYR_CHARACTER,
} from '@bash-fighter/content';
import { moveReferenceFor } from '../src/move-reference-data.ts';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

const ROSTER = [
  PLACEHOLDER_CHARACTER,
  BALLAST_CHARACTER,
  VOLTLING_CHARACTER,
  REED_CHARACTER,
  WISP_CHARACTER,
  ZEPHYR_CHARACTER,
  ANCHOR_CHARACTER,
  SCRAPPER_CHARACTER,
];

test('moveReferenceFor returns one entry per move in the same order for every character', () => {
  for (const character of ROSTER) {
    const entries = moveReferenceFor(character);
    assert.equal(
      entries.length,
      character.moves.length,
      `${character.name}: expected ${character.moves.length} entries, got ${entries.length}`,
    );
    assert.deepEqual(
      entries.map((e) => e.id),
      character.moves.map((m) => m.id),
      `${character.name}: entry ids must match character.moves order`,
    );
  }
});

test('every move reference entry has valid name, description, stats, and input text', () => {
  for (const character of ROSTER) {
    const entries = moveReferenceFor(character);
    for (const entry of entries) {
      assert.ok(
        entry.name.trim().length > 0,
        `${character.name} move ${entry.id}: expected non-empty name`,
      );
      assert.ok(
        entry.description.trim().length > 0 && entry.description.endsWith('.'),
        `${character.name} (${entry.name}): expected non-empty description ending in '.'`,
      );
      assert.ok(
        Number.isFinite(entry.damage) && entry.damage >= 0,
        `${character.name} (${entry.name}): expected finite damage >= 0, got ${entry.damage}`,
      );
      assert.ok(
        Number.isFinite(entry.startup) && entry.startup >= 0,
        `${character.name} (${entry.name}): expected finite startup >= 0, got ${entry.startup}`,
      );
      assert.ok(
        Number.isFinite(entry.totalFrames) && entry.totalFrames > 0,
        `${character.name} (${entry.name}): expected finite totalFrames > 0, got ${entry.totalFrames}`,
      );
      assert.ok(
        entry.input.trim().length > 0 && entry.input.includes('(touch:'),
        `${character.name} (${entry.name}): expected non-empty keyboard/touch input text`,
      );
    }
  }
});

test('moveReferenceFor preserves default keyboard text and reflects custom P1 bindings (#418)', () => {
  const defaults = moveReferenceFor(PLACEHOLDER_CHARACTER);
  const byId = new Map(defaults.map((e) => [e.id, e]));
  assert.equal(byId.get(MoveId.JAB)?.input, 'F, no direction held, on the ground (touch: attack, no direction, on the ground)');
  assert.equal(byId.get(MoveId.FTILT)?.input, 'A or D + F, on the ground (touch: attack while holding a side on the stick, on the ground)');
  assert.equal(byId.get(MoveId.UAIR)?.input, 'F in the air, no direction (or up) held (touch: attack in the air, no direction (or up) held)');
  assert.equal(byId.get(MoveId.DAIR)?.input, 'S + F, in the air (touch: attack while holding down on the stick, in the air)');
  assert.equal(byId.get(MoveId.SPECIAL)?.input, 'G, on the ground or in the air (touch: special, on the ground or in the air)');

  const custom = moveReferenceFor(PLACEHOLDER_CHARACTER, {
    left: 'ArrowLeft',
    right: 'ArrowRight',
    up: 'ArrowUp',
    down: 'ArrowDown',
    jump: 'Space',
    attack: 'KeyJ',
    special: 'KeyK',
    shield: 'KeyL',
  });
  const customById = new Map(custom.map((e) => [e.id, e]));
  assert.equal(customById.get(MoveId.JAB)?.input, 'J, no direction held, on the ground (touch: attack, no direction, on the ground)');
  assert.equal(customById.get(MoveId.FTILT)?.input, '← or → + J, on the ground (touch: attack while holding a side on the stick, on the ground)');
  assert.equal(customById.get(MoveId.UAIR)?.input, 'J in the air, no direction (or up) held (touch: attack in the air, no direction (or up) held)');
  assert.equal(customById.get(MoveId.DAIR)?.input, '↓ + J, in the air (touch: attack while holding down on the stick, in the air)');
  assert.equal(customById.get(MoveId.SPECIAL)?.input, 'K, on the ground or in the air (touch: special, on the ground or in the air)');
});

test('MoveReferencePanel updates move keys live when saved P1 bindings change without reload (#418)', async () => {
  const dom = installFakeDom();
  const g = globalThis as Record<string, unknown>;
  const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  });
  try {
    const { DEFAULT_P1_BINDING, DEFAULT_P2_BINDING, savePersistedBindings } = await import('@bash-fighter/input');
    const { MoveReferencePanel } = await import('../src/ui/move-reference-panel.ts');
    const parent = new FakeElement('div') as unknown as HTMLElement;
    const panel = new MoveReferencePanel(parent);

    // Initially opens with default F / G / E.
    panel.show();
    const list = panel.root.querySelector('.move-reference-list') as unknown as FakeElement;
    const firstInputs = list.children.map((row) => row.querySelector('.move-reference-input')?.textContent ?? '');
    assert.match(firstInputs[0]!, /^F, no direction held/);
    assert.equal(firstInputs.at(-1), 'E');
    panel.hide();

    // Update persisted P1 bindings and re-open without recreating the panel.
    savePersistedBindings(
      { ...DEFAULT_P1_BINDING, left: 'ArrowLeft', right: 'ArrowRight', down: 'ArrowDown', attack: 'KeyJ', special: 'KeyK', shield: 'KeyL' },
      DEFAULT_P2_BINDING,
    );
    panel.show();
    const updatedInputs = list.children.map((row) => row.querySelector('.move-reference-input')?.textContent ?? '');
    assert.match(updatedInputs[0]!, /^J, no direction held/);
    assert.match(updatedInputs[1]!, /^← or → \+ J/);
    assert.match(updatedInputs[3]!, /^↓ \+ J/);
    assert.match(updatedInputs[4]!, /^K, on the ground/);
    assert.equal(updatedInputs.at(-1), 'L');
    panel.hide();
  } finally {
    if (prevStorage) Object.defineProperty(globalThis, 'localStorage', prevStorage);
    else delete g.localStorage;
    dom.restore();
  }
});
