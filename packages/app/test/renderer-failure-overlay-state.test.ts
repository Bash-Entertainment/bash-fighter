import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRendererFailureHandling } from '../src/flow/renderer-failure.ts';
import type { MatchOverlay, MatchOverlayContent } from '../src/ui/match-overlay.ts';

function fakeOverlay() {
  const shows: MatchOverlayContent[] = [];
  let hides = 0;
  const overlay = {
    show: (content: MatchOverlayContent) => { shows.push(content); },
    hide: () => { hides += 1; },
  } as unknown as MatchOverlay;
  return { overlay, shows, get hides() { return hides; } };
}

test('render stall shows Reload overlay after context lost overlay was hidden by another flow', () => {
  const fake = fakeOverlay();
  const handling = createRendererFailureHandling(fake.overlay);

  handling.events.onContextLost();
  assert.equal(fake.shows.length, 1);
  assert.equal(fake.shows[0]?.title, 'The game stopped drawing');

  fake.overlay.hide();

  handling.events.onRenderStalled();
  assert.equal(fake.shows.length, 2);
  assert.equal(fake.shows[1]?.title, 'The game stopped drawing');
  assert.equal(fake.shows[1]?.actions[0]?.label, 'Reload');
});

test('render stall shows Reload overlay after another overlay replaced the context-lost one', () => {
  const fake = fakeOverlay();
  const handling = createRendererFailureHandling(fake.overlay);

  handling.events.onContextLost();
  fake.overlay.show({ title: 'Other', message: 'x', actions: [] });

  handling.events.onRenderStalled();
  assert.equal(fake.shows.length, 3);
  assert.equal(fake.shows[2]?.title, 'The game stopped drawing');
});

test('context restore does not hide an overlay that replaced the context-lost one', () => {
  const fake = fakeOverlay();
  const handling = createRendererFailureHandling(fake.overlay);

  handling.events.onContextLost();
  fake.overlay.show({ title: 'Other', message: 'x', actions: [] });

  handling.events.onContextRestored();
  assert.equal(fake.hides, 0);
});
