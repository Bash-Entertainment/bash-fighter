import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALL_ARENAS, ALL_CHARACTERS } from '@bash-fighter/content';
import { FIGHTER_ADVICE, STAGE_NOTES } from '../src/guide/guide-copy.ts';
import { renderFriendsPage } from '../src/guide/friends-page.ts';
import { renderGuidePage, stageMapSvg, stageName } from '../src/guide/guide-page.ts';
import { PAGES, SITE } from '../src/guide/page-shell.ts';
import { RIVALS } from '../src/guide/rivals-data.ts';
import { renderRivalsPage } from '../src/guide/rivals-page.ts';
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

test('each page names its own address, links to the others and is in the sitemap', () => {
  const sitemap = readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8');
  const rendered: Record<string, string> = {
    '/guide/': page,
    '/play-with-friends/': renderFriendsPage(''),
    '/browser-platform-fighters/': renderRivalsPage(''),
  };
  for (const [path] of PAGES) {
    const html = rendered[path];
    assert.ok(html, `no page for ${path}`);
    assert.ok(html.includes(`<link rel="canonical" href="${SITE}${path}">`), path);
    assert.ok(sitemap.includes(`<loc>${SITE}${path}</loc>`), `${path} is missing from sitemap.xml`);
    for (const [other] of PAGES) if (other !== path) assert.ok(html.includes(`href="${other}"`), `${path} -> ${other}`);
  }
});

test('every compared game has a table row that leads to its section and its site', () => {
  const html = renderRivalsPage('');
  for (const { name, url } of RIVALS) {
    const link = html.match(new RegExp(`<a href="#([a-z-]+)">${name.replaceAll('.', '\\.')}</a></th>`));
    assert.ok(link, `${name} has no table row`);
    assert.ok(html.includes(`id="${link[1]}"`), `${name} has no section`);
    assert.ok(html.includes(`href="${url}"`), `${name} has no link`);
  }
});
