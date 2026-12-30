import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultAssetBase } from '../src/index.ts';

function on(page: string, appBase?: string): string {
  (globalThis as { document?: unknown }).document = { baseURI: page };
  try {
    return defaultAssetBase(appBase);
  } finally {
    delete (globalThis as { document?: unknown }).document;
  }
}

test('sound files come from the site that serves the client, not from the page embedding it', () => {
  assert.equal(
    on('https://html-classic.itch.zone/html/1/index.html', 'https://bashfighter.com/portal/'),
    'https://bashfighter.com/portal/audio/',
  );
});

test('sound files sit next to the page for root and relative builds', () => {
  assert.equal(on('https://bashfighter.com/?join=ABCD', '/'), 'https://bashfighter.com/audio/');
  assert.equal(on('https://bashfighter.com/cg/', './'), 'https://bashfighter.com/cg/audio/');
});
