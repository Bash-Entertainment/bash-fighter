// Regression coverage for #479: on a touchscreen laptop the game starts
// with keyboard texts, then main.ts's onFirstTouch flips `touchCapable` at
// the first touch. WaitingScreen, AttackHint and InMatchButtons must read
// the live value after that flip instead of holding the load-time copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { WaitingScreen } from '../src/ui/waiting-screen.ts';
import { AttackHint } from '../src/ui/attack-hint.ts';
import { InMatchButtons } from '../src/flow/top-right-controls.ts';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

test('WaitingScreen reads touch capability at refresh time, not at construction', () => {
  const dom = installFakeDom();
  try {
    let touch = false;
    const parent = new FakeElement('div');
    const screen = new WaitingScreen(parent as unknown as HTMLElement, () => touch, () => {});
    const hint = parent.querySelector('#waiting-hint')!;
    assert.match(hint.textContent, /attack with F/);

    touch = true;
    screen.refreshHint();
    assert.match(hint.textContent, /on-screen stick/);

    // Phone and desktop starting states are unchanged.
    const phone = new FakeElement('div');
    new WaitingScreen(phone as unknown as HTMLElement, () => true, () => {});
    assert.match(phone.querySelector('#waiting-hint')!.textContent, /on-screen stick/);
  } finally {
    dom.restore();
  }
});

test('AttackHint picks touch controls or the key label when the hint actually shows', () => {
  const dom = installFakeDom();
  try {
    let touchTarget: { setTouchAttackHint(on: boolean): void } | null = null;
    const hintCalls: boolean[] = [];
    const target = { setTouchAttackHint: (on: boolean) => hintCalls.push(on) };
    const parent = new FakeElement('div');
    const hint = new AttackHint(parent as unknown as HTMLElement, () => touchTarget, () => 'F');
    const el = parent.children[0]!;
    const sample = { msSinceGo: 1000, attackOrSpecialPressed: false, enemyInRange: true, tookDamage: false };

    // Before the first touch: keyboard wording.
    hint.update(sample);
    assert.match(el.textContent, /Press F to attack/);
    assert.equal(hintCalls.length, 0);
    hint.dismiss();

    // After the first touch: the on-screen button is highlighted instead.
    hint.reset();
    touchTarget = target;
    hint.update(sample);
    assert.deepEqual(hintCalls, [true]);
    assert.equal(el.classList.contains('hidden'), true);
    hint.dismiss();
    assert.deepEqual(hintCalls, [true, false]);

    // A hint already visible on a laptop switches without waiting for the
    // next match: keyboard text goes away and the Attack button is hinted.
    hint.reset();
    touchTarget = null;
    hintCalls.length = 0;
    hint.update(sample);
    assert.match(el.textContent, /Press F to attack/);
    touchTarget = target;
    hint.refreshTouch();
    assert.equal(el.classList.contains('hidden'), true);
    assert.deepEqual(hintCalls, [false, true]);
  } finally {
    dom.restore();
  }
});

test('InMatchButtons relabels Controls/Moves when touch turns on after construction', () => {
  const dom = installFakeDom();
  try {
    let touch = false;
    const row = new FakeElement('div');
    const buttons = new InMatchButtons(row as unknown as HTMLElement, () => touch, {
      openFeedback: () => {},
      openSettings: () => {},
      openMoves: () => {},
    });
    const controls = row.querySelector('#in-match-settings-btn')!;
    const moves = row.querySelector('#in-match-moves-btn')!;
    assert.equal(controls.textContent, 'Controls (C)');
    assert.equal(moves.textContent, 'Moves (M)');

    touch = true;
    buttons.refreshLabels();
    assert.equal(controls.textContent, 'Controls');
    assert.equal(moves.textContent, 'Moves');

    // A phone built touch-first gets touch labels from the start.
    const phoneRow = new FakeElement('div');
    new InMatchButtons(phoneRow as unknown as HTMLElement, () => true, {
      openFeedback: () => {},
      openSettings: () => {},
      openMoves: () => {},
    });
    assert.equal(phoneRow.querySelector('#in-match-settings-btn')!.textContent, 'Controls');
    assert.equal(phoneRow.querySelector('#in-match-moves-btn')!.textContent, 'Moves');
  } finally {
    dom.restore();
  }
});

test('main.ts passes live getters and refreshes both screens in onFirstTouch', () => {
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  assert.match(main, /new WaitingScreen\(\s*appRoot,\s*\(\) => touchCapable,/);
  assert.match(main, /new AttackHint\(appRoot, \(\) => \(touchCapable \? touchControls : null\),/);
  assert.match(main, /new InMatchButtons\(topRightControls, \(\) => touchCapable,/);
  const onFirstTouch = main.slice(main.indexOf('const onFirstTouch'), main.indexOf("window.addEventListener('pointerdown', onFirstTouch"));
  assert.match(onFirstTouch, /touchCapable = true;/);
  assert.match(onFirstTouch, /waitingScreen\.refreshHint\(\);/);
  assert.match(onFirstTouch, /inMatchButtons\.refreshLabels\(\);/);
  assert.match(onFirstTouch, /attackHint\.refreshTouch\(\);/);
});
