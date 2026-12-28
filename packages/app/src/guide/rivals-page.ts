// The /browser-platform-fighters/ page: an honest comparison of free platform
// fighters that run in a browser, ours included.
import { ALL_CHARACTERS } from '../../../content/src/index.ts';
import { CHECKED_ON, RIVALS, type BrowserFighter } from './rivals-data.ts';
import { renderPage } from './page-shell.ts';

const TITLE = 'Free browser platform fighters like Super Smash Bros., compared';
const DESCRIPTION =
  'Eight free platform fighters you can play in a browser without a download. Players per match, number of fighters, phone and gamepad support, and which one suits you.';

const BASH_FIGHTER: BrowserFighter = {
  name: 'Bash Fighter',
  url: '/',
  players: '20',
  fighters: String(ALL_CHARACTERS.length),
  invite: 'Link',
  oneScreen: '2 players',
  about: [
    'This is ours. Every match is a free-for-all with up to 20 fighters on one arena, and you can send a link to get your friends into a private one. It is open source, and several fixes in it came from players.',
    'The roster is small, there are no teams, no ranking and no story. Bots take every place that people have not, and at quiet hours that is most of them.',
  ],
};

const ALL = [...RIVALS, BASH_FIGHTER];

const anchor = (game: BrowserFighter): string => game.name.toLowerCase().replaceAll(' ', '-');

const row = (game: BrowserFighter): string =>
  `<tr><th scope="row"><a href="#${anchor(game)}">${game.name}</a></th>${[game.players, game.fighters, game.oneScreen, game.invite]
    .map((value) => `<td>${value}</td>`)
    .join('')}</tr>`;

const section = (game: BrowserFighter): string =>
  `<article class="game" id="${anchor(game)}"><h3>${game.name}</h3><div>${game.about.map((text) => `<p>${text}</p>`).join('')}<p><a href="${game.url}">Play ${game.name}</a></p></div></article>`;

export function renderRivalsPage(stylesheet: string): string {
  return renderPage(
    { path: '/browser-platform-fighters/', title: TITLE, description: DESCRIPTION, stylesheet },
    `<header>
<nav><a href="#compare">Table</a><a href="#games">The games</a><a href="#choose">Which one to pick</a></nav>
<h1>Browser platform fighters</h1>
<p class="lead">These eight games play like Super Smash Bros.: hits add up to a damage percent, and you win by knocking people off the stage. All of them run in a browser and can be played for free.</p>
<p>We make one of them, Bash Fighter, so it comes last. The facts about the others are from their own pages on ${CHECKED_ON}. We have not ranked them.</p>
</header>
<main>
<section id="compare">
<h2>Side by side</h2>
<div class="wide"><table class="compare"><thead><tr><th scope="col">Game</th><th scope="col">Online</th><th scope="col">Fighters</th><th scope="col">One screen</th><th scope="col">Join by</th></tr></thead><tbody>${ALL.map(row).join('')}</tbody></table></div>
<p class="dim">Online and One screen are the most players in a match. Join by is how friends get into yours. A dash means the game’s page does not say. All eight work on a phone and with a gamepad.</p>
</section>
<section id="games">
<h2>The games</h2>
${ALL.map(section).join('\n')}
</section>
<section id="choose">
<h2>Which one to pick</h2>
<dl>
<dt>A big roster</dt><dd>Streamer Brawl, Noctilume and Foony Brawl have more than 30 fighters each.</dd>
<dt>One against one</dt><dd>Noctilume has ranked matches. Knockrift and Streamer Brawl also have one-against-one online.</dd>
<dt>A small group on one sofa</dt><dd>Knockrift takes four players on one screen. Knockfall and Smoosh can also share one.</dd>
<dt>A large group online</dt><dd>Foony Brawl goes up to 50 if one of you pays to host. Bash Fighter takes 20 and anyone can open a <a href="/play-with-friends/">private match</a>.</dd>
<dt>The simplest start</dt><dd>HopSmash puts four players in a lobby from a link or a code, with nothing else to set up.</dd>
</dl>
</section>
</main>`,
  );
}
