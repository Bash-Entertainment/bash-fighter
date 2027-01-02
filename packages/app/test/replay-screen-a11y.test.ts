// The replay screen's scrub slider and its controls must make sense to a
// screen reader (#199): the slider has a name and speaks "tick N of M"
// rather than a bare number, and the two Back buttons say where they go.
// The focus-on-open/focus-restore-on-close tests (#511) pin the same wiring.
// No jsdom here, and ReplayScreen's constructor parameter property can't be
// loaded by Node's type stripping, so the template and wiring are pinned at
// source level (pattern: win-screen-live-region.test.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/ui/replay-screen.ts', import.meta.url), 'utf8');

/** The source from `marker` to the end of that class member (a line that is
 *  just `  }` at member indentation). */
const member = (marker: string): string => {
  const at = src.indexOf(marker);
  assert.ok(at >= 0, `could not find ${marker}`);
  const rest = src.slice(at);
  const end = rest.search(/\r?\n {2}\}\r?\n/);
  assert.ok(end > 0, `could not find the end of ${marker}`);
  return rest.slice(0, end);
};

/** One `addEventListener(...)` registration, up to its closing `});`. */
const listener = (marker: string): string => {
  const at = src.indexOf(marker);
  assert.ok(at >= 0, `could not find ${marker}`);
  const rest = src.slice(at);
  return rest.slice(0, rest.indexOf('});') + 3);
};

test('the scrub slider has an accessible name', () => {
  assert.match(src, /<input type="range" id="replay-scrub"[^>]*aria-label="Replay position"/);
});

test('one helper sets aria-valuetext to "tick N of M"', () => {
  const helper = member('private updateScrubA11y(): void {');
  assert.match(helper, /this\.scrubEl\.setAttribute\(\s*'aria-valuetext',\s*`tick \$\{[^}]+\} of \$\{[^}]+\}`/);
  const sets = src.match(/aria-valuetext/g) ?? [];
  assert.equal(sets.length, 1, 'aria-valuetext is written in exactly one place: the helper');
});

test('the valuetext is refreshed on load, on seek and on Play/Pause', () => {
  const load = member('private async loadFixture(');
  const maxAt = load.indexOf('this.scrubEl.max = ');
  const valueAt = load.indexOf("this.scrubEl.value = '0';");
  const callAt = load.indexOf('this.updateScrubA11y();');
  assert.ok(maxAt > 0 && valueAt > 0, 'loadFixture still sets the slider range');
  assert.ok(callAt > maxAt && callAt > valueAt, 'loadFixture refreshes the valuetext after setting max/value');

  const scrub = listener("this.scrubEl.addEventListener('input'");
  assert.ok(scrub.indexOf('this.updateScrubA11y();') > scrub.indexOf('seekTo('), 'the input handler refreshes it after seeking');

  const play = listener("this.playBtn.addEventListener('click'");
  assert.ok(play.indexOf('this.updateScrubA11y();') > play.indexOf('togglePlay()'), 'the Play/Pause handler refreshes it after toggling');
});

test('the per-frame loop does not touch aria-valuetext', () => {
  const loop = member('private tickUiLoop(): void {');
  assert.doesNotMatch(loop, /aria-valuetext|updateScrubA11y/);
});

test('the per-frame loop only rewrites the Play/Pause text when it changes', () => {
  const loop = member('private tickUiLoop(): void {');
  assert.match(loop, /if \(this\.playBtn\.textContent !== \w+\) this\.playBtn\.textContent = \w+;/);
  assert.equal((loop.match(/this\.playBtn\.textContent = /g) ?? []).length, 1);
});

test('both Back buttons say where they go, and the labels differ', () => {
  const picker = src.match(/<button[^>]*id="replay-picker-back-btn"[^>]*aria-label="([^"]+)"/);
  const player = src.match(/<button[^>]*id="replay-back-btn"[^>]*aria-label="([^"]+)"/);
  const pickerLabel = picker?.[1] ?? '';
  const playerLabel = player?.[1] ?? '';
  assert.ok(pickerLabel && playerLabel, 'both Back buttons have an aria-label');
  assert.match(pickerLabel, /title/i);
  assert.match(playerLabel, /title/i);
  assert.notEqual(pickerLabel, playerLabel);
});

test('show() captures the passed-in opener and focuses a visible control after unhiding', () => {
  const show = member('show(opener');
  assert.match(show, /this\.previouslyFocused = opener/, 'show() stores the element it was opened from');
  const unhideAt = show.indexOf("classList.remove('hidden')");
  const focusAt = show.indexOf('.focus()');
  assert.ok(unhideAt >= 0 && focusAt > unhideAt, 'show() unhides the screen before focusing a control');
  assert.match(show, /pickerEl\.querySelector[^;]*replay-fixture-card/, 'show() focuses the first fixture card in the picker');
});

test('main.ts reads the opener before the title screen is hidden', () => {
  const main = readFileSync(new URL('../src/main.ts', import.meta.url), 'utf8');
  const showAt = main.indexOf('replayScreen.show(opener)');
  assert.ok(showAt >= 0, 'main.ts passes the opener to replayScreen.show()');
  const leaveAt = main.lastIndexOf('titleScreen.leave()', showAt);
  const readAt = main.lastIndexOf('const opener = document.activeElement', showAt);
  assert.ok(readAt >= 0 && readAt < leaveAt, 'the focused button is read before leave() hides it');
});

test('loadFixture focuses the Play button once the player is shown', () => {
  const load = member('private async loadFixture(');
  const showPlayerAt = load.indexOf("this.playerEl.classList.remove('hidden')");
  const focusAt = load.indexOf('this.playBtn.focus()');
  assert.ok(showPlayerAt >= 0, 'loadFixture still shows the player');
  assert.ok(focusAt > showPlayerAt, 'loadFixture focuses the Play button after showing the player');
});

test('hide() hands focus back to the element that opened the screen', () => {
  const hide = member('hide(): void {');
  const closeAt = hide.indexOf('this.stopViewer()');
  const focusAt = hide.indexOf('target.focus()');
  assert.match(hide, /this\.previouslyFocused/);
  assert.ok(closeAt >= 0 && focusAt > closeAt, 'hide() restores focus after closing the screen');
});
