// The /play-with-friends/ page: how a private match works, for people looking
// for something a group can play right away.
import { ALL_ARENAS, ALL_CHARACTERS } from '../../../content/src/index.ts';
import { renderPage } from './page-shell.ts';
import { silhouetteSvg } from './silhouette-svg.ts';

const TITLE = 'Play Bash Fighter with friends: a browser fighting game for up to 20';
const DESCRIPTION =
  'Send one link and up to 20 of you play in the same private match. A free platform fighter that runs in the browser on phones and computers, with no download or account.';

const SEATS = 20;
const INK = 0xe8e6df;
const ACCENT = 0xe8b23c;

/** One shape for each place in a match; the first is you. */
function crowd(): string {
  const shapes = Array.from({ length: SEATS }, (_, seat) => {
    const { character } = ALL_CHARACTERS[seat % ALL_CHARACTERS.length]!;
    return silhouetteSvg(character.name, seat === 0 ? ACCENT : INK);
  });
  return `<div class="crowd" aria-hidden="true">${shapes.join('')}</div>`;
}

export function renderFriendsPage(stylesheet: string): string {
  return renderPage(
    { path: '/play-with-friends/', title: TITLE, description: DESCRIPTION, stylesheet },
    `<header>
<nav><a href="#start">Start a match</a><a href="#group">Group size</a><a href="#devices">Devices</a><a href="#questions">Questions</a></nav>
<h1>Play with friends</h1>
<p class="lead">Bash Fighter is a platform fighter for up to 20 people in one match. Send your friends a link, wait until they are in, and start knocking each other off the arena.</p>
<a class="play" href="/">Open the game</a>
<p class="dim">Free, in your browser. No download and no account.</p>
${crowd()}
</header>
<main>
<section id="start">
<h2>Start a private match</h2>
<ol>
<li>Open the game and press <b>Play with friends</b> on the start screen.</li>
<li>Copy the link and send it to everyone. Opening it puts them straight into your lobby.</li>
<li>Watch the player count. Press <b>Start now</b> when everyone is in.</li>
</ol>
<p>The match starts by itself after 3 minutes, or as soon as someone presses Start now. A friend who opens the link after that waits in the lobby, and you join them there when you press Play again.</p>
<p>Strangers never land in your match. Only people with the link can get in.</p>
</section>
<section id="group">
<h2>Two people or twenty</h2>
<p>Bots take the empty places, so two friends still get a full fight. If you are new to the game your first private match is filled up to 8 fighters and lasts one minute. Bigger groups get a place for everyone, up to 20.</p>
<p>It is every fighter for themselves. There are no teams.</p>
<p>When the match ends, Play again brings the group back to the same lobby. The game changes between three match types: most knockouts in a set time, last one standing, and two lives each.</p>
</section>
<section id="devices">
<h2>Phones and computers together</h2>
<p>Someone on a phone can fight someone on a laptop. Phones get a stick and buttons on the screen. On a computer you can use the keyboard or a gamepad.</p>
<p>Only one computer? Choose <b>Play locally on one keyboard</b> on the start screen and share it.</p>
<p>There are ${ALL_CHARACTERS.length} fighters and ${ALL_ARENAS.length} stages, and everything is open from the first match. The <a href="/guide/">guide</a> has the controls and every move.</p>
</section>
<section id="questions">
<h2>Questions</h2>
<dl>
<dt>Does everyone need an account?</dt><dd>No. Nobody signs up and nobody installs anything. You can type a name on the start screen so your friends know who hit them.</dd>
<dt>Does it cost anything?</dt><dd>No. The game is free and its code is open.</dd>
<dt>Can friends join after the match has started?</dt><dd>They wait in the lobby for the next one. A first match lasts one minute.</dd>
<dt>Can we watch without playing?</dt><dd>Yes. If you are knocked out of a last-one-standing match, press Keep spectating and follow the rest of it.</dd>
</dl>
</section>
<a class="play" href="/">Open the game</a>
</main>`,
  );
}
