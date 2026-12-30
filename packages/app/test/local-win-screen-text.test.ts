import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { winResultText } from '../src/ui/win-screen.ts';

const slotLabel = (slot: number) => `#${slot + 1}`;

test('local match result names Player 1 or Player 2 cleanly without online wording', () => {
  const p1 = winResultText(0, 0, slotLabel, true);
  assert.equal(p1.headline, 'Player 1 wins');
  assert.doesNotMatch(p1.headline, /You win|#2|twenty/i);
  assert.doesNotMatch(p1.subtitle, /You win|#2|twenty/i);

  const p2 = winResultText(1, 0, slotLabel, true);
  assert.equal(p2.headline, 'Player 2 wins');
  assert.doesNotMatch(p2.headline, /You win|#2|twenty/i);
  assert.doesNotMatch(p2.subtitle, /You win|#2|twenty/i);

  const none = winResultText(null, 0, slotLabel, true);
  assert.equal(none.headline, 'Nobody survived');
  assert.doesNotMatch(none.headline, /You win|#2|twenty/i);
  assert.doesNotMatch(none.subtitle, /You win|#2|twenty/i);
});

test('online win screen text is unchanged', () => {
  const won = winResultText(0, 0, slotLabel);
  assert.equal(won.headline, 'You win');
  assert.equal(won.subtitle, 'Last one standing out of twenty.');

  const otherWon = winResultText(1, 0, slotLabel);
  assert.equal(otherWon.headline, '#2 won');
  assert.equal(otherWon.subtitle, 'Last one standing. Another match starts as soon as you are ready.');
});

test('local-match.ts passes the local win-screen flag', () => {
  const localMatch = readFileSync(new URL('../src/flow/local-match.ts', import.meta.url), 'utf8');
  assert.match(localMatch, /endScreens\.winScreen\.show\(winnerIndex, 0, \(slot\) => localMatch\.nameFor\(slot\), '', true\)/);
});
