// The /guide/ page: a plain HTML page that people and search engines can read
// without starting the game. Everything numeric comes from the game's own
// data, so a rebalance or a new fighter shows up on the next build.
import type { CharacterData } from '../../../sim/src/index.ts';
import type { ArenaData } from '../../../sim/src/arena/types.ts';
import * as fx from '../../../sim/src/math/fixed.ts';
import { ALL_ARENAS, ALL_CHARACTERS } from '../../../content/src/index.ts';
import { moveReferenceFor } from '../move-reference-data.ts';
import { FIGHTER_ADVICE, STAGE_NOTES } from './guide-copy.ts';
import { silhouetteSvg } from './silhouette-svg.ts';

const TICKS_PER_SECOND = 60;
const INK = 0xe8e6df;
const TITLE = 'How to play Bash Fighter: controls, fighters, moves and stages';
const DESCRIPTION =
  'Controls, every fighter with damage and speed for each move, all stages and the match rules. Bash Fighter is a free 20-player platform fighter in your browser.';

const MOVE_KEYS = ['F', 'A or D, then F', 'F in the air', 'S and F in the air', 'G'];

const CONTROLS: readonly (readonly [action: string, keys: readonly string[], pad: string, touch: string])[] = [
  ['Move', ['A', 'D'], 'Left stick', 'Stick'],
  ['Jump, twice for a second jump', ['Space'], 'A', 'Jump'],
  ['Attack', ['F'], 'B', 'Attack'],
  ['Special', ['G'], 'X', 'Special'],
  ['Shield, hold it', ['Shift'], 'Right bumper', 'Shield'],
  ['Drop through a thin platform', ['S', 'Space'], 'Down and A', 'Stick down and Jump'],
];

const key = (label: string): string => `<kbd>${label}</kbd>`;

const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export const stageName = (arena: ArenaData): string => arena.name.replace(/ \(.*\)$/, '');

function controlsTable(): string {
  const rows = CONTROLS.map(
    ([action, keys, pad, touch]) =>
      `<tr><th scope="row">${action}</th><td>${keys.map(key).join(' ')}</td><td>${pad}</td><td>${touch}</td></tr>`,
  );
  return `<table class="controls"><thead><tr><th scope="col">Action</th><th scope="col">Keyboard</th><th scope="col">Gamepad</th><th scope="col">Phone</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

function fighterSection(id: string, character: CharacterData): string {
  const moves = moveReferenceFor(character).map(
    (move, i) =>
      `<tr><th scope="row">${move.name}</th><td>${MOVE_KEYS[i] ?? ''}</td><td class="num">${move.damage}</td><td class="num">${(move.startup / TICKS_PER_SECOND).toFixed(2)} s</td></tr>`,
  );
  const [role = '', trait = ''] = (character.blurb ?? '').split(' · ');
  return `<article class="fighter" id="${character.name.toLowerCase()}">
  <div class="who">
    <div class="shape">${silhouetteSvg(character.name, INK)}</div>
    <h3>${character.name}</h3>
    <p class="role">${capitalise(role)}, ${trait}. Weight ${fx.toFloat(character.weight)}.</p>
    <p>${FIGHTER_ADVICE[id] ?? ''}</p>
  </div>
  <table><thead><tr><th scope="col">Move</th><th scope="col">Keys</th><th scope="col" class="num">Damage</th><th scope="col" class="num">Hits after</th></tr></thead><tbody>${moves.join('')}</tbody></table>
</article>`;
}

/** Side view of a stage: thick bars are solid ground, thin bars can be jumped through. */
export function stageMapSvg(arena: ArenaData): string {
  const platforms = arena.platforms.map((p) => ({
    left: fx.toFloat(p.minX),
    right: fx.toFloat(p.maxX),
    y: -fx.toFloat(p.y),
    solid: p.kind !== 'pass-through',
  }));
  const walls = (arena.walls ?? []).map((w) => ({ x: fx.toFloat(w.x), top: -fx.toFloat(w.maxY), bottom: -fx.toFloat(w.minY) }));
  const left = Math.min(...platforms.map((p) => p.left));
  const right = Math.max(...platforms.map((p) => p.right));
  const top = Math.min(...platforms.map((p) => p.y), ...walls.map((w) => w.top));
  const bottom = Math.max(...platforms.map((p) => p.y));
  const unit = (right - left) / 100;
  const bars = platforms.map(
    (p) =>
      `<rect x="${p.left}" y="${p.y}" width="${p.right - p.left}" height="${unit * (p.solid ? 2.4 : 0.9)}" class="${p.solid ? 'solid' : 'thin'}"/>`,
  );
  const wallBars = walls.map(
    (w) => `<rect x="${w.x - unit / 2}" y="${w.top}" width="${unit}" height="${w.bottom - w.top}" class="solid"/>`,
  );
  const box = [left, top - unit, right - left, bottom - top + unit * 4];
  return `<svg viewBox="${box.join(' ')}" role="img" aria-label="Side view of ${stageName(arena)}">${bars.join('')}${wallBars.join('')}</svg>`;
}

function stageSection(id: string, arena: ArenaData): string {
  return `<article class="stage"><div class="map">${stageMapSvg(arena)}</div><div><h3>${stageName(arena)}</h3><p>${STAGE_NOTES[id] ?? ''}</p></div></article>`;
}

export function renderGuidePage(stylesheet: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${TITLE}</title>
<meta name="description" content="${DESCRIPTION}">
<link rel="canonical" href="https://bashfighter.com/guide/">
<meta name="theme-color" content="#0b0d10">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Bash Fighter">
<meta property="og:url" content="https://bashfighter.com/guide/">
<meta property="og:title" content="${TITLE}">
<meta property="og:description" content="${DESCRIPTION}">
<meta property="og:image" content="https://bashfighter.com/link-preview.jpg">
<meta name="twitter:card" content="summary_large_image">
<style>
${stylesheet}</style>
</head>
<body>
<header>
<nav><a href="#controls">Controls</a><a href="#fighters">Fighters</a><a href="#stages">Stages</a><a href="#matches">Match types</a></nav>
<h1>How to play Bash&nbsp;Fighter</h1>
<p class="lead">Hit the other fighters until they fly off the arena. Every hit adds to their damage percent, and the higher it is, the further the next hit sends them.</p>
<a class="play" href="/">Play now</a>
<p class="dim">Free, in your browser. No download and no account.</p>
</header>
<main>
<section id="controls">
<h2>Controls</h2>
${controlsTable()}
<p>You can change every key under Controls on the start screen. The arrow keys also move you, and J attacks.</p>
<p>A shield wears down while it takes hits. When it breaks you cannot act for a moment, so let go of it between attacks.</p>
<p>If you are knocked off the edge, steer back toward the stage and save your second jump for the end.</p>
</section>
<section id="fighters">
<h2>Fighters</h2>
<p>Everyone has the same five attacks on the same keys. What changes is how hard they hit, how soon they hit and how far the fighter flies. A heavier fighter is harder to launch. “Hits after” is the time from pressing the key until the attack can connect.</p>
${ALL_CHARACTERS.map((c) => fighterSection(c.id, c.character)).join('\n')}
</section>
<section id="stages">
<h2>Stages</h2>
<p>The server picks the stage. Thick lines are solid ground. Thin lines are platforms you can jump up through and drop down from.</p>
${ALL_ARENAS.map((a) => stageSection(a.id, a.arena)).join('\n')}
</section>
<section id="matches">
<h2>Match types</h2>
<dl>
<dt>Timed Brawl</dt><dd>You come back after every knockout. The most knockouts when the clock runs out wins. Your first match is a short one of these with eight fighters.</dd>
<dt>Battle Royale</dt><dd>One life each. The arena shrinks and the last fighter standing wins.</dd>
<dt>Stocks</dt><dd>Two lives each. Lose both and you are out. The last fighter with a life left wins.</dd>
</dl>
<p>A full match has 20 fighters. Bots fill the empty places, so a match always starts, and you can invite a friend with a link from the start screen.</p>
</section>
<a class="play" href="/">Play now</a>
</main>
<footer><a href="https://github.com/Bash-Entertainment/bash-fighter">Bash Fighter is open source on GitHub</a></footer>
</body>
</html>
`;
}
