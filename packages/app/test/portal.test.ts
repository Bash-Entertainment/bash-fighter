import { test } from 'node:test';
import assert from 'node:assert/strict';
import { apiRequest, isOffOrigin, outboundLinksAllowed, portalName, shareOrigin } from '../src/portal.ts';

test('the normal build is not a portal build: same-origin JSON, links allowed', () => {
  assert.equal(portalName(), undefined);
  assert.deepEqual(apiRequest('/api/feedback', 'www.crazygames.com'), { url: '/api/feedback', contentType: 'application/json' });
  assert.equal(outboundLinksAllowed(), true);
});

test('isOffOrigin', () => {
  assert.equal(isOffOrigin('bashfighter.com'), false);
  assert.equal(isOffOrigin('www.bashfighter.com'), false);
  assert.equal(isOffOrigin('www.crazygames.com'), true);
  assert.equal(isOffOrigin('notbashfighter.com'), true);
});

test('links sent to friends open bashfighter.com from a portal embed, and the same site everywhere else', () => {
  const at = (url: string) => new URL(url);
  assert.equal(shareOrigin(at('https://html-classic.itch.zone/html/1/index.html'), 'itch'), 'https://bashfighter.com');
  assert.equal(shareOrigin(at('https://bashfighter.com/'), 'itch'), 'https://bashfighter.com');
  assert.equal(shareOrigin(at('http://localhost:5199/'), undefined), 'http://localhost:5199');
});
