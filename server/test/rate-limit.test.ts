// Tests for sliding-window rate-limiter eviction (issue #237).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter } from '../src/rate-limit.ts';

test('createRateLimiter: evicts an address once its window expires so size returns to 0', () => {
  let now = 1_700_000_000_000;
  const windowMs = 10_000;
  const limiter = createRateLimiter(windowMs, 2);

  assert.equal(limiter.size, 0);
  assert.equal(limiter.check('203.0.113.10', now), true);
  limiter.record('203.0.113.10', now);
  limiter.record('203.0.113.10', now + 100);
  assert.equal(limiter.size, 1);
  assert.equal(limiter.check('203.0.113.10', now + 200), false);

  // Advance past the entire sliding window: checking the address must evict it.
  now += windowMs + 100;
  assert.equal(limiter.check('203.0.113.10', now), true);
  assert.equal(limiter.size, 0);
});

test('createRateLimiter: prunes expired one-shot addresses when other traffic arrives after the window', () => {
  let now = 1_700_000_000_000;
  const windowMs = 10_000;
  const limiter = createRateLimiter(windowMs, 3);

  for (let i = 0; i < 50; i += 1) {
    limiter.record(`198.51.100.${i}`, now);
  }
  assert.equal(limiter.size, 50);

  // Advance past the window; a check from a new address sweeps all expired keys.
  now += windowMs;
  assert.equal(limiter.check('192.0.2.1', now), true);
  assert.equal(limiter.size, 0);

  // Recording from a new address only retains the active address.
  limiter.record('192.0.2.1', now);
  assert.equal(limiter.size, 1);
});

test('createRateLimiter: record deletes entry if windowMs <= 0 leaves no recent hits', () => {
  const limiter = createRateLimiter(0, 1);
  limiter.record('203.0.113.5', 1_000);
  assert.equal(limiter.size, 0);
});
