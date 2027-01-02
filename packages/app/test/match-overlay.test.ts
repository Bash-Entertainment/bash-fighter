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
