// Restoring the waiting screen after spectating (#411): opening a
// ?watch=CODE link calls setSpectating(true), and pressing "Play again"
// starts a normal player match that calls setSpectating(false). Both the
// controls hint and normal explanation text must be restored cleanly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WaitingScreen } from '../src/ui/waiting-screen.ts';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

test('WaitingScreen.setSpectating(false) restores the controls hint, explanation, and Start now after spectating (#411)', () => {
  const dom = installFakeDom();
  try {
    const parent = new FakeElement('div');
    const screen = new WaitingScreen(parent as unknown as HTMLElement, () => false, () => {});
    const hint = parent.querySelector('#waiting-hint')!;
    const explain = parent.querySelector('#waiting-explain')!;
    const startBtn = parent.querySelector('#waiting-start-btn')!;
    const initialExplain = explain.textContent;

    // Entering spectate mode hides fighter controls/hints and sets spectating text.
    screen.setShareLink('https://bashfighter.example/?join=ABCD');
    screen.setSpectating(true);
    assert.equal(hint.classList.contains('hidden'), true);
    assert.equal(startBtn.classList.contains('hidden'), true);
    assert.match(explain.textContent, /^Spectating\./);

    // Leaving spectate mode (e.g. clicking "Play again" into a normal lobby)
    // restores the fighter waiting screen cleanly.
    screen.setSpectating(false);
    assert.equal(hint.classList.contains('hidden'), false);
    assert.equal(startBtn.classList.contains('hidden'), false);
    assert.equal(explain.textContent, initialExplain);
  } finally {
    dom.restore();
  }
});

test('WaitingScreen.setSpectating(true) keeps the spectating state for an active watcher (#411)', () => {
  const dom = installFakeDom();
  try {
    const parent = new FakeElement('div');
    const screen = new WaitingScreen(parent as unknown as HTMLElement, () => true, () => {});
    screen.setSpectating(true);
    assert.equal(parent.querySelector('#waiting-hint')!.classList.contains('hidden'), true);
    assert.equal(parent.querySelector('#waiting-start-btn')!.classList.contains('hidden'), true);
    assert.match(parent.querySelector('#waiting-explain')!.textContent, /^Spectating\./);
  } finally {
    dom.restore();
  }
});
