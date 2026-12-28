// What each game's own page said on CHECKED_ON. Only change a line after
// reading that page again, and move the date when all of them are re-read.
export const CHECKED_ON = '28 December 2026';

export interface BrowserFighter {
  name: string;
  url: string;
  players: string;
  fighters: string;
  /** How friends get into the same match. */
  invite: string;
  oneScreen: string;
  about: readonly string[];
}

const NOT_STATED = '–';

export const RIVALS: readonly BrowserFighter[] = [
  {
    name: 'Knockfall',
    url: 'https://knockfall.com/',
    players: '8',
    fighters: '20',
    invite: 'Link',
    oneScreen: 'Yes',
    about: ['Twenty fighters and 11 stages, with matches against people online, against the computer or on a shared screen. Online matches have an invite link. No ads and no account.'],
  },
  {
    name: 'Foony Brawl',
    url: 'https://foony.com/games/platform-fighter',
    players: '50',
    fighters: '31',
    invite: 'Link',
    oneScreen: NOT_STATED,
    about: ['Rooms hold 8 by default and up to 50. It is in early access, and for now only paying Supporters can open a room. Anyone can join one free through an invite link, without an account.'],
  },
  {
    name: 'HopSmash',
    url: 'https://hoplobby.com/games/hopsmash',
    players: '4',
    fighters: NOT_STATED,
    invite: 'Link or code',
    oneScreen: NOT_STATED,
    about: ['Up to four fighters on floating islands. You share a lobby link or a six-character code, and bots fill the places left over. No account needed.'],
  },
  {
    name: 'Smoosh',
    url: 'https://www.clayvr.com/play/smoosh',
    players: '8',
    fighters: '8',
    invite: 'Code',
    oneScreen: '2 players',
    about: ['Everyone is made of clay, and you can sculpt your own fighter. Eight ready-made fighters and 7 stages, with a room code for friends. No account needed.'],
  },
  {
    name: 'Noctilume',
    url: 'https://kyrospat.itch.io/noctilume',
    players: '4',
    fighters: '32',
    invite: 'Code',
    oneScreen: NOT_STATED,
    about: ['Ranked matches, one against one or two against two, plus a story mode. Friends connect with a code. On a phone you hold it sideways. No account needed.'],
  },
  {
    name: 'Knockrift',
    url: 'https://elgodox.itch.io/knockrift',
    players: '4',
    fighters: '3',
    invite: NOT_STATED,
    oneScreen: '4 players',
    about: ['The browser version is a free demo with three fighters. The paid full game has eight. Online matches are one against one or two against two.'],
  },
  {
    name: 'Streamer Brawl',
    url: 'https://streamerbrawl.app/',
    players: '4',
    fighters: '35',
    invite: NOT_STATED,
    oneScreen: NOT_STATED,
    about: ['The fighters are streamers, 35 of them, on 11 stages. Matches are a four-player free-for-all or one against one.'],
  },
];
