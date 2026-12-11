// Character registry unit tests (packages/content/src/characters.ts).
// Covers schema validity and id uniqueness for every roster entry, plus
// resolveCharacterId fallback behavior and isKnownCharacterId checks.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_CHARACTERS,
  DEFAULT_CHARACTER_ID,
  LANCER_IN_ROSTER,
  resolveCharacterId,
  isKnownCharacterId,
} from '../src/characters.ts';
import { validateCharacter, assertValidCharacter } from '../src/validate.ts';

describe('Every roster character validates cleanly', () => {
  for (const { id, character } of ALL_CHARACTERS) {
    it(`${id} (${character.name}) passes validateCharacter`, () => {
      assert.deepEqual(validateCharacter(character), []);
      assert.doesNotThrow(() => assertValidCharacter(character));
    });
  }

  it('roster ids are unique and include DEFAULT_CHARACTER_ID', () => {
    const ids = ALL_CHARACTERS.map((entry) => entry.id);
    assert.equal(new Set(ids).size, ALL_CHARACTERS.length);
    assert.ok(ids.includes(DEFAULT_CHARACTER_ID));
  });
});

describe('Character registry resolution and membership', () => {
  it('resolveCharacterId returns the matching character for every known id', () => {
    for (const { id, character } of ALL_CHARACTERS) {
      assert.equal(resolveCharacterId(id), character);
    }
  });

  it('resolveCharacterId falls back to DEFAULT_CHARACTER_ID for absent or unknown ids', () => {
    const fallback = resolveCharacterId(DEFAULT_CHARACTER_ID);
    assert.equal(resolveCharacterId(undefined), fallback);
    assert.equal(resolveCharacterId(null), fallback);
    assert.equal(resolveCharacterId(''), fallback);
    assert.equal(resolveCharacterId('not-a-real-fighter'), fallback);
  });

  it('isKnownCharacterId returns true only for registered roster entries', () => {
    for (const { id } of ALL_CHARACTERS) {
      assert.equal(isKnownCharacterId(id), true);
    }
    assert.equal(isKnownCharacterId(undefined), false);
    assert.equal(isKnownCharacterId(null), false);
    assert.equal(isKnownCharacterId(''), false);
    assert.equal(isKnownCharacterId('not-a-real-fighter'), false);
    assert.equal(isKnownCharacterId('lancer'), LANCER_IN_ROSTER);
  });
});
