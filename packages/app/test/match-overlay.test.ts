// Regression test for the 2026-09-10 stranded-spectator bug (see wiki
// "Client-Server Match Divergence 2026-09-10" and "Match-End Client Bugs
// and Session Wrap 2026-09-09"): a player already eliminated who kept
// watching a match that genuinely resolved was told nothing at all --
// onMatchOver's `if (eliminatedThisOnlineMatch) return;` swallowed the
// resolved case unconditionally. The fix threads the winner into the
// placement overlay's message via announceWinner/winnerAnnouncementLine.
//
// No jsdom here (npm registry is blocked for agents -- see "Sim Core
// Implementation Notes"), so this covers the pure text logic directly
// rather than building a DOM shim for innerHTML/querySelector: the text
// composition is exactly what was missing, and it is fully testable
// without a DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MatchOverlay, winnerAnnouncementLine, messageAfterMatchEnd, messageWithoutAutoContinue, SPECTATE_OFFER, AUTO_CONTINUE_OFFER } from '../src/ui/match-overlay.ts';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

test('winnerAnnouncementLine names the winning slot for a watching spectator', () => {
  // Eliminated 6th, watched slot 16 win: this is the exact case from the
  // divergence report that shipped with no announcement at all.
  const line = winnerAnnouncementLine(16, null);
  assert.match(line, /#17/); // slot is 0-based on the wire, 1-based on screen
  assert.match(line, /won/);
});

test('winnerAnnouncementLine tells the player when they themselves won', () => {
  const line = winnerAnnouncementLine(4, 4);
  assert.match(line, /you won/i);
});

test('winnerAnnouncementLine handles a match with no winner (mass wipe)', () => {
  const line = winnerAnnouncementLine(null, 4);
  assert.match(line, /no winner/);
});

test('winnerAnnouncementLine does not claim victory for an uninvolved local slot', () => {
  const line = winnerAnnouncementLine(4, 7);
  assert.doesNotMatch(line, /you won/i);
  assert.match(line, /#5/);
});

test('winnerAnnouncementLine uses the winner\'s display name over the bare slot number when nameFor is given', () => {
  const line = winnerAnnouncementLine(4, 7, (slot) => (slot === 4 ? 'Rook' : `#${slot + 1}`));
  assert.match(line, /Rook won/);
  assert.doesNotMatch(line, /#5/);
});

test('winnerAnnouncementLine falls back to the slot label when nameFor returns the fallback itself', () => {
  const line = winnerAnnouncementLine(4, 7, (slot) => `#${slot + 1}`);
  assert.match(line, /#5 won/);
});

test('winnerAnnouncementLine still says "you won it" for the local winner even with nameFor given', () => {
  const line = winnerAnnouncementLine(4, 4, () => 'Rook');
  assert.match(line, /you won/i);
  assert.doesNotMatch(line, /Rook/);
});

test('winnerAnnouncementLine uses ordinary punctuation, not double dashes (#455)', () => {
  for (const line of [winnerAnnouncementLine(null, 4), winnerAnnouncementLine(4, 4), winnerAnnouncementLine(4, 7)]) {
    assert.doesNotMatch(line, / -- /);
  }
});

test('a match that has ended stops offering to keep watching it', () => {
  const before = `You can jump straight into a new match${SPECTATE_OFFER}.`;
  assert.equal(
    messageAfterMatchEnd(before),
    'You can jump straight into a new match.',
    'the keep-watching clause must go once there is nothing left to watch',
  );
  // Idempotent, because announceWinner may be called more than once, and
  // harmless on messages that never carried the offer.
  assert.equal(messageAfterMatchEnd('You can jump straight into a new match.'), 'You can jump straight into a new match.');
  assert.equal(messageAfterMatchEnd('This match ended before it finished.'), 'This match ended before it finished.');
});

test('MatchOverlay clears winnerAnnounced on show() so the same winning slot announces again in a later match (#409)', () => {
  const dom = installFakeDom();
  try {
    const parent = new FakeElement('div');
    const overlay = new MatchOverlay(parent as unknown as HTMLElement);

    overlay.show({
      kicker: 'ELIMINATED',
      title: 'Match 1 out',
      message: `Finished 5th${SPECTATE_OFFER}.`,
      actions: [
        { label: 'Play again', onClick: () => {} },
        { label: 'Keep spectating', onClick: () => {}, kind: 'plain' },
      ],
    });
    overlay.announceWinner(7, 2);
    assert.equal(overlay.isVisible, true);
    assert.match(overlay.root.querySelector('.match-overlay-message')!.textContent, /#8 won\./);

    // Second watched match ends with the exact same winning slot (7).
    overlay.show({
      kicker: 'ELIMINATED',
      title: 'Match 2 out',
      message: `Finished 4th${SPECTATE_OFFER}.`,
      actions: [
        { label: 'Play again', onClick: () => {} },
        { label: 'Keep spectating', onClick: () => {}, kind: 'plain' },
      ],
    });
    overlay.hide();
    overlay.announceWinner(7, 2);

    assert.equal(overlay.isVisible, true, 'overlay should become visible again for the second match winner');
    assert.match(overlay.root.querySelector('.match-overlay-message')!.textContent, /#8 won\./);
    const buttons = Array.from(overlay.root.querySelector('.match-overlay-actions')!.querySelectorAll('button'));
    assert.deepEqual(buttons.map((b) => b.textContent), ['Play again']);
  } finally {
    dom.restore();
  }
});

test('MatchOverlay.announceWinner only appends the winner line once per match (#409)', () => {
  const dom = installFakeDom();
  try {
    const parent = new FakeElement('div');
    const overlay = new MatchOverlay(parent as unknown as HTMLElement);
    overlay.show({
      title: 'Eliminated',
      message: 'Out at 3rd.',
      actions: [{ label: 'Play again', onClick: () => {} }],
    });

    overlay.announceWinner(7, 2);
    overlay.announceWinner(7, 2);
    const text = overlay.root.querySelector('.match-overlay-message')!.textContent;
    const matches = text.match(/#8 won\./g) ?? [];
    assert.equal(matches.length, 1);
  } finally {
    dom.restore();
  }
});

// #485: the screen after a knockout promised "A new match starts on its
// own in a few seconds" even after the countdown was stopped, and left the
// button reading "Play again (3)" after another action cancelled it.
const ELIMINATION_MESSAGE = `${AUTO_CONTINUE_OFFER}${SPECTATE_OFFER}.`;

test('messageWithoutAutoContinue drops the promise once the countdown is stopped', () => {
  assert.doesNotMatch(messageWithoutAutoContinue(ELIMINATION_MESSAGE), /starts on its own/);
  assert.equal(messageAfterMatchEnd(ELIMINATION_MESSAGE), '');
  assert.equal(messageAfterMatchEnd(messageWithoutAutoContinue(ELIMINATION_MESSAGE)), '');
  assert.equal(
    messageWithoutAutoContinue(`${AUTO_CONTINUE_OFFER}, or jump straight in.`),
    'You can jump straight in.',
  );
  assert.equal(messageWithoutAutoContinue('Out at 3rd.'), 'Out at 3rd.');
});

test('MatchOverlay drops the spectate offer when the match ends after countdown was already stopped (#516)', (t) => {
  const dom = installFakeDom();
  t.mock.timers.enable({ apis: ['setInterval'] });
  t.after(() => dom.restore());
  const parent = new FakeElement('div');
  const overlay = new MatchOverlay(parent as unknown as HTMLElement);
  overlay.show({
    title: 'You finished 2 of 20',
    message: ELIMINATION_MESSAGE,
    actions: [
      { label: 'Play again', autoAfterSec: 4, onClick: () => {} },
      { label: 'Keep spectating', kind: 'plain', onClick: () => {} },
      { label: 'Say what felt wrong', kind: 'plain', onClick: () => {} },
    ],
  });

  // Stopping the countdown rewrites "... , or keep watching ..." to "You can keep watching this one play out."
  const feedback = Array.from(overlay.root.querySelectorAll('button')).find((b) => b.textContent === 'Say what felt wrong')!;
  feedback.dispatchEvent(new Event('click'));
  assert.equal(
    overlay.root.querySelector('.match-overlay-message')!.textContent,
    'You can keep watching this one play out.',
  );

  // When the match later ends, the overlay must drop both the Keep spectating offer and button.
  overlay.announceWinner(7, 2);
  const message = overlay.root.querySelector('.match-overlay-message')!.textContent;
  assert.doesNotMatch(message, /keep watching/i);
  assert.equal(message, 'The match ended. #8 won.');
  assert.equal(
    Array.from(overlay.root.querySelectorAll('button')).some((b) => b.textContent === 'Keep spectating'),
    false,
  );
});

test('MatchOverlay.restores the Play again label and drops the promise when another action cancels the countdown (#485)', (t) => {
  const dom = installFakeDom();
  t.mock.timers.enable({ apis: ['setInterval'] });
  t.after(() => dom.restore());
  const parent = new FakeElement('div');
  const overlay = new MatchOverlay(parent as unknown as HTMLElement);
  let autoFired = 0;
  let feedbackOpened = 0;
  overlay.show({
    title: 'You finished 2 of 20',
    message: ELIMINATION_MESSAGE,
    actions: [
      { label: 'Play again', autoAfterSec: 4, onClick: () => autoFired++ },
      { label: 'Say what felt wrong', kind: 'plain', onClick: () => feedbackOpened++ },
    ],
  });
  const buttons = () => Array.from(overlay.root.querySelectorAll('button'));
  const playAgain = () => buttons().find((b) => b.textContent?.startsWith('Play again'))!;
  const feedback = () => buttons().find((b) => b.textContent === 'Say what felt wrong')!;
  t.mock.timers.tick(1000);
  assert.equal(playAgain().textContent, 'Play again (3)');

  feedback().dispatchEvent(new Event('click'));
  assert.equal(feedbackOpened, 1);
  assert.equal(playAgain().textContent, 'Play again', 'the countdown label must be put back');
  assert.doesNotMatch(
    overlay.root.querySelector('.match-overlay-message')!.textContent,
    /starts on its own/,
    'the screen must not promise a match that will not start',
  );
  t.mock.timers.tick(10000);
  assert.equal(autoFired, 0, 'cancelled countdown must not fire the play-again action');
});

test('MatchOverlay dropping the promise when the match ends during the countdown (#485)', (t) => {
  const dom = installFakeDom();
  t.mock.timers.enable({ apis: ['setInterval'] });
  t.after(() => dom.restore());
  const parent = new FakeElement('div');
  const overlay = new MatchOverlay(parent as unknown as HTMLElement);
  let autoFired = 0;
  overlay.show({
    title: 'You finished 2 of 20',
    message: ELIMINATION_MESSAGE,
    actions: [{ label: 'Play again', autoAfterSec: 4, onClick: () => autoFired++ }],
  });
  t.mock.timers.tick(1000);
  const btn = overlay.root.querySelectorAll('button')[0]!;
  assert.equal(btn.textContent, 'Play again (3)');

  overlay.announceWinner(7, 2);
  const message = overlay.root.querySelector('.match-overlay-message')!.textContent;
  assert.doesNotMatch(message, /starts on its own/, 'the ended match must not still promise a new one');
  assert.match(message, /#8 won\./);
  assert.equal(btn.textContent, 'Play again');
  t.mock.timers.tick(10000);
  assert.equal(autoFired, 0);
});

test('MatchOverlay countdown left alone still fires the play-again action on its own (#485)', (t) => {
  const dom = installFakeDom();
  t.mock.timers.enable({ apis: ['setInterval'] });
  t.after(() => dom.restore());
  const parent = new FakeElement('div');
  const overlay = new MatchOverlay(parent as unknown as HTMLElement);
  const seen: (boolean | undefined)[] = [];
  overlay.show({
    title: 'You finished 2 of 20',
    message: ELIMINATION_MESSAGE,
    actions: [{ label: 'Play again', autoAfterSec: 4, onClick: (auto) => seen.push(auto) }],
  });
  t.mock.timers.tick(4000);
  assert.deepEqual(seen, [true]);
});

test('MatchOverlay sets alertdialog only for danger tone and clears it for results (#512)', () => {
  const dom = installFakeDom();
  try {
    const parent = new FakeElement('div');
    const overlay = new MatchOverlay(parent as unknown as HTMLElement);
    const panel = overlay.root.querySelector('.match-overlay-panel')!;
    const title = overlay.root.querySelector('.match-overlay-title')!;
    const message = overlay.root.querySelector('.match-overlay-message')!;
    const actions = overlay.root.querySelector('.match-overlay-actions')!;
    const live = overlay.root.querySelector('.match-overlay-live')!;

    assert.equal(panel.getAttribute('role'), null);
    assert.equal(panel.getAttribute('aria-modal'), null);
    assert.equal(live.getAttribute('aria-live'), 'polite');
    assert.equal(live.contains(actions), false);
    assert.equal(actions.getAttribute('aria-live'), null);

    // Elimination/results overlay has no alertdialog role or aria-modal.
    overlay.show({
      title: 'You finished 2 of 20',
      message: ELIMINATION_MESSAGE,
      actions: [{ label: 'Play again', onClick: () => {} }],
    });
    assert.equal(panel.getAttribute('role'), null);
    assert.equal(panel.getAttribute('aria-modal'), null);
    assert.equal(panel.getAttribute('aria-labelledby'), null);
    assert.equal(panel.getAttribute('aria-describedby'), null);

    // Danger overlay enables alertdialog connected to title and message.
    overlay.show({
      title: 'Connection dropped, reconnecting…',
      message: 'Trying to get you back into your match.',
      tone: 'danger',
      actions: [{ label: 'Give up and start a new match', kind: 'plain', onClick: () => {} }],
    });
    assert.equal(panel.getAttribute('role'), 'alertdialog');
    assert.equal(panel.getAttribute('aria-modal'), 'true');
    assert.equal(panel.getAttribute('aria-labelledby'), title.id);
    assert.equal(panel.getAttribute('aria-describedby'), message.id);

    // Switching back to results removes the alertdialog attributes.
    overlay.show({
      title: 'You finished 2 of 20',
      message: ELIMINATION_MESSAGE,
      actions: [{ label: 'Play again', onClick: () => {} }],
    });
    assert.equal(panel.getAttribute('role'), null);
    assert.equal(panel.getAttribute('aria-modal'), null);
  } finally {
    dom.restore();
  }
});

test('MatchOverlay moves focus to danger button even when results panel was already visible, restores rebuilt focus, and announces changes (#512)', () => {
  const dom = installFakeDom();
  try {
    const doc = globalThis.document as unknown as { body: FakeElement; activeElement: unknown };
    const parent = new FakeElement('div');
    const overlay = new MatchOverlay(parent as unknown as HTMLElement);
    const live = overlay.root.querySelector('.match-overlay-live')!;
    const title = overlay.root.querySelector('.match-overlay-title')!;
    const message = overlay.root.querySelector('.match-overlay-message')!;
    const textWrites: string[] = [];
    const liveDesc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(live), 'textContent');
    Object.defineProperty(live, 'textContent', {
      configurable: true,
      get: () => liveDesc?.get?.call(live) ?? '',
      set: (v: string) => {
        textWrites.push(v);
        liveDesc?.set?.call(live, v);
      },
    });

    // Connection drops while results panel is already visible: danger still claims focus!
    overlay.show({
      title: 'You finished 2 of 20',
      message: ELIMINATION_MESSAGE,
      actions: [{ label: 'Play again', onClick: () => {} }],
    });
    assert.equal(doc.activeElement, doc.body);

    const reconnect = {
      title: 'Connection dropped, reconnecting…',
      message: 'Trying to get you back into your match. This usually takes a few seconds.',
      tone: 'danger' as const,
      actions: [{ label: 'Give up and start a new match', kind: 'plain' as const, onClick: () => {} }],
    };

    // Entering danger from results focuses the main button without repeating in liveEl.
    overlay.show(reconnect);
    const firstBtn = overlay.root.querySelectorAll('button')[0]!;
    assert.equal(doc.activeElement, firstBtn);
    assert.equal(title.textContent, reconnect.title);
    assert.equal(message.textContent, reconnect.message);
    assert.deepEqual(textWrites, []);

    // Same content rebuilt while focus is inside puts focus back on the rebuilt button without re-announcing.
    overlay.show(reconnect);
    const rebuiltBtn = overlay.root.querySelectorAll('button')[0]!;
    assert.notEqual(rebuiltBtn, firstBtn);
    assert.equal(doc.activeElement, rebuiltBtn);
    assert.deepEqual(textWrites, []);

    // User moves focus out of the panel; an identical update does not steal focus back.
    doc.body.focus();
    overlay.show(reconnect);
    assert.equal(doc.activeElement, doc.body);
    assert.deepEqual(textWrites, []);

    // Switching to a different message updates the live region once.
    overlay.show({
      title: 'Disconnected from the match',
      message: 'The connection dropped and could not be resumed automatically.',
      tone: 'danger',
      actions: [
        { label: 'Retry', onClick: () => {} },
        { label: 'Start a new match', kind: 'plain', onClick: () => {} },
      ],
    });
    assert.deepEqual(textWrites, [
      'Disconnected from the match. The connection dropped and could not be resumed automatically.',
    ]);
    assert.equal(doc.activeElement, doc.body, 'does not steal focus if user had moved it away');
  } finally {
    dom.restore();
  }
});

test('MatchOverlay ignores held keys and any fresh Space tap for 2s on danger while Enter works immediately (#512)', (t) => {
  const dom = installFakeDom();
  t.mock.timers.enable({ apis: ['Date'] });
  t.after(() => dom.restore());
  const doc = globalThis.document as unknown as { body: FakeElement; activeElement: unknown };
  const win = globalThis.window as EventTarget;
  const parent = new FakeElement('div');
  const overlay = new MatchOverlay(parent as unknown as HTMLElement);
  let gaveUp = 0;

  // Holding Space (default Jump) before the connection drops.
  win.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { code: 'Space', key: ' ' }));

  overlay.show({
    title: 'Connection dropped, reconnecting…',
    message: 'Trying to get you back into your match.',
    tone: 'danger',
    actions: [{ label: 'Give up and start a new match', kind: 'plain', onClick: () => gaveUp++ }],
  });

  const btn = overlay.root.querySelectorAll('button')[0]!;
  assert.equal(doc.activeElement, btn);

  // Release held Space immediately: ignored.
  btn.dispatchEvent(Object.assign(new Event('keyup', { bubbles: true }), { code: 'Space', key: ' ' }));
  btn.dispatchEvent(new Event('click', { bubbles: true }));
  assert.equal(gaveUp, 0);

  // Tap Space freshly within 2 seconds (e.g. player tapping Jump right after disconnect): ignored!
  t.mock.timers.tick(500);
  btn.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { code: 'Space', key: ' ', repeat: false }));
  btn.dispatchEvent(new Event('click', { bubbles: true }));
  btn.dispatchEvent(Object.assign(new Event('keyup', { bubbles: true }), { code: 'Space', key: ' ' }));
  btn.dispatchEvent(new Event('click', { bubbles: true }));
  assert.equal(gaveUp, 0);

  // A fresh Enter press inside the 2s Space grace works immediately!
  btn.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { code: 'Enter', key: 'Enter', repeat: false }));
  btn.dispatchEvent(new Event('click', { bubbles: true }));
  assert.equal(gaveUp, 1);

  // After the 2s grace passes, Space works normally too.
  t.mock.timers.tick(1600);
  btn.dispatchEvent(Object.assign(new Event('keydown', { bubbles: true }), { code: 'Space', key: ' ', repeat: false }));
  btn.dispatchEvent(Object.assign(new Event('keyup', { bubbles: true }), { code: 'Space', key: ' ' }));
  btn.dispatchEvent(new Event('click', { bubbles: true }));
  assert.equal(gaveUp, 2);
});

test('MatchOverlay leaves focus alone on elimination results and never announces countdown ticks (#512)', (t) => {
  const dom = installFakeDom();
  t.mock.timers.enable({ apis: ['setInterval'] });
  t.after(() => dom.restore());
  const doc = globalThis.document as unknown as { body: FakeElement; activeElement: unknown };
  const parent = new FakeElement('div');
  const overlay = new MatchOverlay(parent as unknown as HTMLElement);
  const live = overlay.root.querySelector('.match-overlay-live')!;

  overlay.show({
    title: 'You finished 2 of 20',
    message: ELIMINATION_MESSAGE,
    actions: [{ label: 'Play again', autoAfterSec: 4, onClick: () => {} }],
  });

  assert.equal(doc.activeElement, doc.body, 'results screen does not hijack focus');
  assert.equal(live.textContent, '');
  t.mock.timers.tick(2000);
  assert.equal(overlay.root.querySelectorAll('button')[0]!.textContent, 'Play again (2)');
  assert.equal(live.textContent, '', 'countdown ticks are not written into the live region');

  // Results buttons have no key guard attached: tapping Space right after open is not blocked.
  const spaceKeydown = Object.assign(new Event('keydown', { cancelable: true }), { code: 'Space', key: ' ' });
  const resultsBtn = overlay.root.querySelectorAll('button')[0]!;
  resultsBtn.dispatchEvent(spaceKeydown);
  assert.equal(spaceKeydown.defaultPrevented, false);
});
