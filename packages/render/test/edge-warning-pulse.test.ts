// The local player's edge-danger ring pulses faster the closer they get to
// the blast zone. The rate changes every frame they move, so the phase has
// to be accumulated: deriving it from the sprite's age made the ring
// flicker at random a few minutes into a match.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Graphics } from 'pixi.js';
import { FighterSprite } from '../src/fighter-sprite.ts';

function pulseAt(sprite: FighterSprite, danger: number): number {
  sprite.draw({ facing: 1, hitstun: 0, shieldActive: false, shieldHealthFrac: 1, isDead: false, isLocalPlayer: true, edgeDangerFrac: danger });
  const ring = sprite.root.children[3] as Graphics;
  const stroke = ring.context.instructions[0] as unknown as { data: { style: { alpha: number } } };
  return (stroke.data.style.alpha - 0.35 - 0.45 * danger) / (0.2 * danger);
}

test('edge warning pulses smoothly while danger changes, minutes into a match', () => {
  const sprite = new FighterSprite(0);
  // Three minutes of play before the fighter drifts toward the edge.
  sprite.draw({ facing: 1, hitstun: 0, shieldActive: false, shieldHealthFrac: 1, isDead: false }, 180_000);

  let previous = pulseAt(sprite, 0.7);
  let largestStep = 0;
  for (let frame = 1; frame <= 60; frame++) {
    const pulse = pulseAt(sprite, 0.7 + frame * 0.004);
    largestStep = Math.max(largestStep, Math.abs(pulse - previous));
    previous = pulse;
  }

  // At most 0.5 radians of phase per 60Hz frame, so at most 0.25 of pulse.
  assert.ok(largestStep <= 0.25, `pulse jumped by ${largestStep.toFixed(2)} between frames`);
});
