// drawSilhouetteForCharacter dispatches on the character's display name and
// silently falls back to the placeholder capsule for any name it doesn't
// know. So a new roster character without a branch, or a renamed one,
// renders as a capsule with no error (#198). There is no GL context in this
// Node runner (see character-icon-shared-context.test.ts), so the
// silhouette is drawn into a fake Graphics that records every call; each
// drawFooSilhouette only calls methods on the Graphics it is given.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Graphics } from 'pixi.js';
import { ALL_CHARACTERS, LANCER_CHARACTER } from '@bash-fighter/content';
import { drawSilhouetteForCharacter } from '../src/silhouette-dispatch.ts';
import { NEUTRAL_POSE } from '../src/fighter-pose.ts';

/** Records `method(args)` for every call and returns itself for chaining. */
function recordingGraphics(calls: string[]): Graphics {
  const fake: Graphics = new Proxy({} as Graphics, {
    get: (_target, key) => (...args: unknown[]) => {
      calls.push(`${String(key)}(${JSON.stringify(args)})`);
      return fake;
    },
  });
  return fake;
}

function draw(characterName: string | undefined): string[] {
  const calls: string[] = [];
  drawSilhouetteForCharacter(recordingGraphics(calls), 0x4fc3f7, 1, NEUTRAL_POSE, characterName);
  return calls;
}

const PLACEHOLDER_OUTPUT = draw(undefined);

// 'placeholder' (displayed as "Slate") is the one roster entry that is meant
// to wear the placeholder capsule, so it is exempt. Keyed by id, not by name:
// the display name can change without the exemption silently moving.
const EXEMPT_ID = 'placeholder';

test('every roster character except the placeholder has its own silhouette', () => {
  assert.ok(ALL_CHARACTERS.some((entry) => entry.id === EXEMPT_ID), `roster has no '${EXEMPT_ID}' entry`);
  for (const entry of ALL_CHARACTERS) {
    if (entry.id === EXEMPT_ID) continue;
    assert.notDeepEqual(
      draw(entry.character.name),
      PLACEHOLDER_OUTPUT,
      `"${entry.character.name}" (id '${entry.id}') draws the placeholder capsule: add a branch for it ` +
        'in packages/render/src/silhouette-dispatch.ts (see docs/ADDING_A_CHARACTER.md)',
    );
  }
});

test('the placeholder entry and an unknown name both draw exactly the placeholder capsule', () => {
  const placeholder = ALL_CHARACTERS.find((entry) => entry.id === EXEMPT_ID);
  assert.ok(placeholder);
  assert.deepEqual(draw(placeholder.character.name), PLACEHOLDER_OUTPUT);
  assert.deepEqual(draw('NotACharacter'), PLACEHOLDER_OUTPUT);
});

test('Lancer keeps its own silhouette while parked out of the roster', () => {
  assert.notDeepEqual(
    draw(LANCER_CHARACTER.name),
    PLACEHOLDER_OUTPUT,
    `"${LANCER_CHARACTER.name}" draws the placeholder capsule: its branch in ` +
      'packages/render/src/silhouette-dispatch.ts no longer matches its name',
  );
});
