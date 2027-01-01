// Unit tests for dynamic key hints (#384): verifies default hint strings stay
// unchanged across the start screen hero row, waiting screen, and in-match
// controls hint, and that changing player 1 bindings updates all three.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_P1_BINDING, type KeyBinding } from '@bash-fighter/input';
import { formatKeyHints, renderHeroControlChips } from '../src/ui/binding-keycaps.ts';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

test('formatKeyHints preserves the exact default strings for DEFAULT_P1_BINDING', () => {
  const hints = formatKeyHints(DEFAULT_P1_BINDING);
  assert.deepEqual(hints.chips, [
    { key: 'A/D', action: 'move' },
    { key: 'Space', action: 'jump' },
    { key: 'F', action: 'attack' },
    { key: 'G', action: 'special' },
    { key: 'E', action: 'shield' },
  ]);
  assert.equal(
    hints.waitingHint,
    'Move with A/D, jump with Space, attack with F, special with G, shield with E. Press M any time for the full move list.',
  );
  assert.equal(hints.controlsText, 'A/D move · Space jump · F attack · G special · E shield');
  assert.equal(hints.controlsUrgent, 'You are in the match. A/D to move, Space to jump, F to attack');
  assert.equal(hints.controlsAttackNext, 'Now press F to attack');
});

test('formatKeyHints updates all strings when player 1 bindings change', () => {
  const rebound: KeyBinding = {
    ...DEFAULT_P1_BINDING,
    left: 'ArrowLeft',
    right: 'ArrowRight',
    jump: 'KeyW',
    attack: 'KeyJ',
    special: 'KeyK',
    shield: 'ShiftLeft',
  };
  const hints = formatKeyHints(rebound);
  assert.deepEqual(hints.chips, [
    { key: '←/→', action: 'move' },
    { key: 'W', action: 'jump' },
    { key: 'J', action: 'attack' },
    { key: 'K', action: 'special' },
    { key: 'L Shift', action: 'shield' },
  ]);
  assert.equal(
    hints.waitingHint,
    'Move with ←/→, jump with W, attack with J, special with K, shield with L Shift. Press M any time for the full move list.',
  );
  assert.equal(hints.controlsText, '←/→ move · W jump · J attack · K special · L Shift shield');
  assert.equal(hints.controlsUrgent, 'You are in the match. ←/→ to move, W to jump, J to attack');
  assert.equal(hints.controlsAttackNext, 'Now press J to attack');
});

test('renderHeroControlChips, WaitingScreen, and ControlsHint follow changed player 1 keys', async () => {
  const dom = installFakeDom();
  const doc = globalThis.document as unknown as {
    createElement: (tag: string) => FakeElement;
    createTextNode?: (text: string) => FakeElement;
  };
  doc.createTextNode = (text: string) => Object.assign(new FakeElement('#text'), { textContent: text });
  const prevLS = (globalThis as Record<string, unknown>).localStorage;
  (globalThis as Record<string, unknown>).localStorage = {
    getItem: () => null,
    setItem: () => {},
  };

  try {
    let p1: KeyBinding = { ...DEFAULT_P1_BINDING };
    const parent = new FakeElement('div');

    // 1. Start screen hero row
    const chipsContainer = new FakeElement('div');
    renderHeroControlChips(chipsContainer as unknown as HTMLElement, p1);
    assert.equal(chipsContainer.textContent, 'A/D moveSpace jumpF attackG specialE shield');

    p1 = { ...p1, attack: 'KeyJ' };
    renderHeroControlChips(chipsContainer as unknown as HTMLElement, p1);
    assert.equal(chipsContainer.children[2]?.children[0]?.tagName, 'B');
    assert.equal(chipsContainer.children[2]?.children[0]?.textContent, 'J');
    assert.equal(chipsContainer.textContent, 'A/D moveSpace jumpJ attackG specialE shield');

    // 2. Waiting screen hint (desktop follows p1, including live refresh)
    const { WaitingScreen } = await import('../src/ui/waiting-screen.ts');
    const waiting = new WaitingScreen(
      parent as unknown as HTMLElement,
      () => false,
      () => {},
      () => p1,
    );
    const waitingHint = waiting.root.querySelector('#waiting-hint')!;
    assert.match(waitingHint.textContent, /attack with J/);
    p1 = { ...p1, attack: 'KeyZ' };
    waiting.refreshHint();
    assert.match(waitingHint.textContent, /attack with Z/);

    // 3. In-match ControlsHint (initial, urgent, attack-next, live refresh)
    const { ControlsHint } = await import('../src/ui/controls-hint.ts');
    const hint = new ControlsHint(parent as unknown as HTMLElement, () => p1);
    hint.maybeShow(false);
    const hintEl = parent.children.at(-1)!;
    assert.match(hintEl.textContent, /Z attack/);

    p1 = { ...p1, attack: 'KeyQ' };
    hint.refreshText();
    assert.match(hintEl.textContent, /Q attack/);

    (globalThis.window as EventTarget).dispatchEvent(new Event('keydown'));
    assert.equal(hintEl.textContent, 'Now press Q to attack');
    hint.dispose();
  } finally {
    if (prevLS === undefined) delete (globalThis as Record<string, unknown>).localStorage;
    else (globalThis as Record<string, unknown>).localStorage = prevLS;
    dom.restore();
  }
});
