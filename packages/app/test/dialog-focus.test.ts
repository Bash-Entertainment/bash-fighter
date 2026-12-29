// Unit tests for shared dialog focus management (#378):
// covers ARIA dialog semantics, focus moving to Close on open, Tab wrapping
// inside the dialog, focus returning after keyboard opens, no focus return
// after mouse opens (#377), and Escape cancelling key capture in Controls.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_P1_BINDING, DEFAULT_P2_BINDING } from '@bash-fighter/input';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

async function createPanels(parent: FakeElement) {
  const { SettingsPanel } = await import('../src/ui/settings-panel.ts');
  const { MoveReferencePanel } = await import('../src/ui/move-reference-panel.ts');
  const { FeedbackPanel } = await import('../src/ui/feedback-panel.ts');
  const controls = new SettingsPanel(
    parent as unknown as HTMLElement,
    { p1: DEFAULT_P1_BINDING, p2: DEFAULT_P2_BINDING, reducedMotion: false, volume: 1 },
    { onBindingChange: () => {}, onReducedMotionChange: () => {}, onVolumeChange: () => {} },
  );
  const moves = new MoveReferencePanel(parent as unknown as HTMLElement);
  const feedback = new FeedbackPanel(parent as unknown as HTMLElement, () => false);
  return {
    controls,
    moves,
    feedback,
    list: [
      { name: 'Controls', panel: controls },
      { name: 'Moves', panel: moves },
      { name: 'Feedback', panel: feedback },
    ] as const,
  };
}

test('Controls, Moves, and Feedback expose dialog ARIA roles and labelledby headings', async () => {
  const dom = installFakeDom();
  try {
    const parent = new FakeElement('div');
    const { list } = await createPanels(parent);
    for (const { name, panel } of list) {
      const root = panel.root as unknown as FakeElement;
      assert.equal(root.getAttribute('role'), 'dialog', `${name} needs role="dialog"`);
      assert.equal(root.getAttribute('aria-modal'), 'true', `${name} needs aria-modal="true"`);
      const labelId = root.getAttribute('aria-labelledby');
      assert.ok(labelId, `${name} needs aria-labelledby`);
      const titleEl = root.querySelector('.move-reference-title');
      assert.equal(titleEl?.id, labelId, `${name} aria-labelledby must reference its title heading`);
    }
  } finally {
    dom.restore();
  }
});

test('all three panels move focus to Close on open and return focus only when opened by keyboard', async () => {
  const dom = installFakeDom();
  try {
    const parent = new FakeElement('div');
    const { list } = await createPanels(parent);
    const doc = globalThis.document as unknown as { body: FakeElement; activeElement: FakeElement | null };
    const win = globalThis.window as EventTarget;

    for (const { name, panel } of list) {
      const trigger = new FakeElement('button');
      const closeBtn = (panel.root as unknown as FakeElement).querySelector('.move-reference-close')!;

      // 1. Keyboard open (e.g. Tab to trigger, Enter/C/M keydown):
      trigger.focus();
      win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter', code: 'Enter' }));
      panel.show();
      assert.equal(doc.activeElement, closeBtn, `${name}: Close button should receive focus on open`);

      panel.hide();
      assert.equal(doc.activeElement, trigger, `${name}: focus must return to opener after keyboard open`);

      // 2. Mouse click open: opener receives browser click focus, then opens panel.
      trigger.focus();
      win.dispatchEvent(new Event('pointerdown'));
      win.dispatchEvent(Object.assign(new Event('click'), { detail: 1 }));
      panel.show();
      assert.equal(doc.activeElement, closeBtn, `${name}: Close button should still receive focus on mouse open`);

      // Even closing with Escape must NOT return focus to the mouse-clicked opener (#377).
      win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape', code: 'Escape' }));
      assert.equal(panel.isOpen, false);
      assert.equal(doc.activeElement, doc.body, `${name}: mouse open must not return focus to opener on close`);
    }
  } finally {
    dom.restore();
  }
});

test('Controls: Escape still cancels an active key capture before closing, and Tab wraps inside dialog', async () => {
  const dom = installFakeDom();
  try {
    const parent = new FakeElement('div');
    const { controls } = await createPanels(parent);
    const doc = globalThis.document as unknown as { activeElement: FakeElement | null };
    const win = globalThis.window as EventTarget;
    const trigger = new FakeElement('button');

    trigger.focus();
    win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter', code: 'Enter' }));
    controls.show();
    const root = controls.root as unknown as FakeElement;
    const closeBtn = root.querySelector('.move-reference-close')!;
    assert.equal(doc.activeElement, closeBtn);

    // Shift+Tab from first control wraps to last visible focusable control inside Controls.
    const focusables = root.querySelectorAll('button, input').filter(
      (el) => !el.disabled && !el.closest('.hidden') && el.style.display !== 'none',
    );
    const lastFocusable = focusables.at(-1)!;
    win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Tab', code: 'Tab', shiftKey: true }));
    assert.equal(doc.activeElement, lastFocusable, 'Shift+Tab at first control should wrap to last control');

    win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Tab', code: 'Tab', shiftKey: false }));
    assert.equal(doc.activeElement, closeBtn, 'Tab at last control should wrap back to Close');

    // Start rebind capture on Player 1's second binding button, then press Escape twice:
    const listEl = (controls as unknown as { listEl: FakeElement }).listEl;
    const keyBtn = listEl.children[0]!.children[1]!.children[1]!;
    keyBtn.focus();
    keyBtn.dispatchEvent(new Event('click'));
    const rebuiltKeyBtn = listEl.children[0]!.children[1]!.children[1]!;
    assert.notEqual(rebuiltKeyBtn, keyBtn);
    assert.equal(doc.activeElement, rebuiltKeyBtn, 'focus stays on the key being changed when the rows are rebuilt');
    win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape', code: 'Escape' }));
    assert.equal(controls.isOpen, true, 'first Escape cancels key capture without closing Controls');

    win.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape', code: 'Escape' }));
    assert.equal(controls.isOpen, false, 'second Escape closes Controls');
    assert.equal(doc.activeElement, trigger, 'focus returns to keyboard opener after second Escape');
  } finally {
    dom.restore();
  }
});
