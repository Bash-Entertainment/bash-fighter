import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PendingEliminationEffect, PendingHitEffect } from '@bash-fighter/render';
import { MAX_PENDING_EFFECT_AGE_MS, PendingEffectQueue } from '../src/pending-effects.ts';

function hitEffect(fighterIndex: number): PendingHitEffect {
  return {
    fighterIndex,
    worldX: 0,
    worldY: 0,
    dirX: 1,
    dirY: 0,
    strength: 0.5,
    strong: false,
    landed: true,
  };
}

function elimEffect(worldX: number): PendingEliminationEffect {
  return { worldX, worldY: 0 };
}

test('PendingEffectQueue drops stale effects accumulated across a 5s hidden-tab gap while keeping recent ones', () => {
  const hits = new PendingEffectQueue<PendingHitEffect>();
  const eliminations = new PendingEffectQueue<PendingEliminationEffect>();

  const hiddenStartMs = 10_000;
  // Simulate snapshots arriving while the tab is hidden for 5 seconds (rAF paused).
  hits.push([hitEffect(1)], hiddenStartMs + 50);
  eliminations.push([elimEffect(10)], hiddenStartMs + 50);
  hits.push([hitEffect(2)], hiddenStartMs + 2_500);
  hits.push([hitEffect(3)], hiddenStartMs + 4_900); // within 250ms of wake-up
  eliminations.push([elimEffect(30)], hiddenStartMs + 4_950);

  const visibleAtMs = hiddenStartMs + 5_000;
  const flushedHits = hits.flush(visibleAtMs);
  const flushedElims = eliminations.flush(visibleAtMs);

  assert.deepEqual(
    flushedHits.map((e) => e.fighterIndex),
    [3],
  );
  assert.deepEqual(
    flushedElims.map((e) => e.worldX),
    [30],
  );
  assert.equal(hits.size, 0);
  assert.equal(eliminations.size, 0);
});

test('PendingEffectQueue drops an effect right past MAX_PENDING_EFFECT_AGE_MS and retains exact boundary age', () => {
  const queue = new PendingEffectQueue<PendingHitEffect>();
  queue.push([hitEffect(0)], 1_000);
  queue.push([hitEffect(1)], 1_001);

  const flushed = queue.flush(1_000 + MAX_PENDING_EFFECT_AGE_MS + 1);
  assert.deepEqual(
    flushed.map((e) => e.fighterIndex),
    [1],
  );
});
