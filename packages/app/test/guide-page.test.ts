import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_ARENAS, ALL_CHARACTERS } from '@bash-fighter/content';
import { FIGHTER_ADVICE, STAGE_NOTES } from '../src/guide/guide-copy.ts';
import { renderGuidePage, stageMapSvg, stageName } from '../src/guide/guide-page.ts';
import { silhouetteSvg } from '../src/guide/silhouette-svg.ts';

const page = renderGuidePage('');

test('every fighter is on the guide page with its moves and its own written line', () => {
  for (const { id, character } of ALL_CHARACTERS) {
    assert.ok(page.includes(`<h3>${character.name}</h3>`), character.name);
    assert.ok(FIGHTER_ADVICE[id], `guide-copy.ts needs a line for fighter "${id}"`);
    for (const move of character.moves) assert.ok(page.includes(move.name), move.name);
  }
});

test('every stage is on the guide page with its own written line', () => {
  for (const { id, arena } of ALL_ARENAS) {
    assert.ok(page.includes(`<h3>${stageName(arena)}</h3>`), arena.name);
    assert.ok(STAGE_NOTES[id], `guide-copy.ts needs a line for stage "${id}"`);
  }
});

test('stage maps draw one bar per platform and wall', () => {
  for (const { arena } of ALL_ARENAS) {
    const bars = stageMapSvg(arena).match(/<rect /g)?.length;
    assert.equal(bars, arena.platforms.length + (arena.walls?.length ?? 0), arena.name);
  }
});

test('silhouettes are real shapes with finite coordinates, different for each fighter', () => {
  const shapes = ALL_CHARACTERS.map(({ character }) => silhouetteSvg(character.name, 0xffffff));
  for (const svg of shapes) assert.doesNotMatch(svg, /NaN|Infinity|undefined/);
  assert.equal(new Set(shapes).size, ALL_CHARACTERS.length);
});
