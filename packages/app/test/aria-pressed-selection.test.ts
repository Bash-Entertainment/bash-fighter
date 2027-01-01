// Regression tests for issue #505: fighter cards on the title screen and
// 1-5 rating buttons in FeedbackPanel must mirror their `.selected` class
// via `aria-pressed` so screen readers announce the chosen option.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

async function withCharacterSelect(
  defaultId: string,
  fn: (select: import('../src/ui/character-select.ts').CharacterSelect) => void,
): Promise<void> {
  const dom = installFakeDom();
  try {
    const { CharacterSelect } = await import('../src/ui/character-select.ts');
    const parent = new FakeElement('div');
    const select = new CharacterSelect(
      parent as unknown as HTMLElement,
      defaultId,
      () => {},
      () => Promise.resolve('data:image/png;base64,AA=='),
    );
    fn(select);
  } finally {
    dom.restore();
  }
}

test('exactly one fighter card has aria-pressed="true" on initial load and after switching (#505)', async () => {
  await withCharacterSelect('unknown-id', (select) => {
    const row = select.root.querySelector('.roster-row') as unknown as FakeElement;
    const cards = row.children;
    assert.ok(cards.length >= 2, 'roster should render at least two fighter cards');

    const initialPressed = cards.map((card) => card.getAttribute('aria-pressed'));
    assert.equal(initialPressed.filter((v) => v === 'true').length, 1);
    assert.equal(initialPressed[0], 'true');
    for (const card of cards.slice(1)) {
      assert.equal(card.getAttribute('aria-pressed'), 'false');
    }

    cards[1]!.dispatchEvent(new Event('click'));
    assert.equal(cards[0]!.getAttribute('aria-pressed'), 'false');
    assert.equal(cards[1]!.getAttribute('aria-pressed'), 'true');
    assert.equal(cards.filter((c) => c.getAttribute('aria-pressed') === 'true').length, 1);
  });
});

test('FeedbackPanel rating buttons update aria-pressed on choose, change, and clear (#505)', async () => {
  const dom = installFakeDom();
  try {
    const { FeedbackPanel } = await import('../src/ui/feedback-panel.ts');
    const parent = new FakeElement('div');
    const panel = new FeedbackPanel(parent as unknown as HTMLElement, () => false);
    const firstRow = (panel.root as unknown as FakeElement).querySelector('.feedback-rating-row')!;
    const buttons = firstRow.querySelector('.feedback-rating-scale')!.children;

    assert.equal(buttons.length, 5);
    assert.deepEqual(
      buttons.map((b) => b.getAttribute('aria-pressed')),
      ['false', 'false', 'false', 'false', 'false'],
    );

    // Choose 3.
    buttons[2]!.dispatchEvent(new Event('click'));
    assert.deepEqual(
      buttons.map((b) => b.getAttribute('aria-pressed')),
      ['false', 'false', 'true', 'false', 'false'],
    );

    // Change to 5.
    buttons[4]!.dispatchEvent(new Event('click'));
    assert.deepEqual(
      buttons.map((b) => b.getAttribute('aria-pressed')),
      ['false', 'false', 'false', 'false', 'true'],
    );

    // Click 5 again to clear.
    buttons[4]!.dispatchEvent(new Event('click'));
    assert.deepEqual(
      buttons.map((b) => b.getAttribute('aria-pressed')),
      ['false', 'false', 'false', 'false', 'false'],
    );
  } finally {
    dom.restore();
  }
});
