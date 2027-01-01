// "Play with friends" hides the title screen with its button focused, so the
// waiting room has to take the focus (#511). It goes to Copy link, never to
// Start now: a stray Space or Enter there would start the match before the
// friend arrives. "Play online" leaves the focus alone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WaitingScreen } from '../src/ui/waiting-screen.ts';
import { hostPrivateLobby } from '../src/flow/invite-links.ts';
import { gamepadMenuLayers, type GamepadMenuDeps } from '../src/flow/gamepad-menu.ts';
import type { OnlineMatchFlow } from '../src/flow/online-match.ts';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

const LINK = 'https://bashfighter.example/?join=ABCD';

interface Env {
  screen: WaitingScreen;
  copyBtn: FakeElement;
  body: FakeElement;
  active: () => unknown;
}

function withScreen(run: (env: Env) => void): void {
  const dom = installFakeDom();
  Object.assign(globalThis.window, { setInterval: () => 1, clearInterval: () => {} });
  try {
    const doc = globalThis.document as unknown as { body: FakeElement; activeElement: unknown };
    const parent = new FakeElement('div');
    const screen = new WaitingScreen(parent as unknown as HTMLElement, () => false, () => {});
    run({ screen, copyBtn: parent.querySelector('#waiting-share-copy')!, body: doc.body, active: () => doc.activeElement });
  } finally {
    dom.restore();
  }
}

/** What OnlineMatchFlow.onLobby does on every lobby message. */
function lobbyMessage(screen: WaitingScreen, link: string | null): void {
  screen.setShareLink(link);
  screen.setCount(1, 20, -1);
  screen.show();
}

test('a hosted lobby focuses Copy link once the link is on screen', () => {
  withScreen(({ screen, copyBtn, body, active }) => {
    screen.focusCopyLinkOnOpen();
    screen.showConnecting();
    assert.equal(active(), body, 'the link is not on screen while connecting');
    lobbyMessage(screen, LINK);
    assert.equal(active(), copyBtn);
  });
});

test('later lobby messages do not take the focus back', () => {
  withScreen(({ screen, body, copyBtn, active }) => {
    screen.focusCopyLinkOnOpen();
    lobbyMessage(screen, LINK);
    copyBtn.blur();
    lobbyMessage(screen, LINK);
    assert.equal(active(), body);
  });
});

test('a lobby the player did not host from the title leaves the focus alone', () => {
  withScreen(({ screen, body, active }) => {
    screen.showConnecting();
    lobbyMessage(screen, null);
    lobbyMessage(screen, LINK);
    assert.equal(active(), body);
  });
});

test('the focus is not taken from a control the player already moved to', () => {
  withScreen(({ screen, active }) => {
    const closeBtn = new FakeElement('button');
    screen.focusCopyLinkOnOpen();
    screen.showConnecting();
    closeBtn.focus();
    lobbyMessage(screen, LINK);
    assert.equal(active(), closeBtn);
  });
});

test('the focus moves on from a button that was hidden with the title screen', () => {
  withScreen(({ screen, copyBtn, active }) => {
    const title = new FakeElement('div');
    const friendsBtn = title.appendChild(new FakeElement('button'));
    friendsBtn.focus();
    title.classList.add('hidden');
    screen.focusCopyLinkOnOpen();
    lobbyMessage(screen, LINK);
    assert.equal(active(), copyBtn);
  });
});

test('a failed connection drops the request, so a later Play online is unaffected', () => {
  withScreen(({ screen, body, active }) => {
    screen.focusCopyLinkOnOpen();
    screen.showConnecting();
    screen.hide();
    lobbyMessage(screen, LINK);
    assert.equal(active(), body);
  });
});

test('a gamepad presses the focused Copy link in a hosted lobby, and Start now in any other', () => {
  withScreen(({ screen, copyBtn }) => {
    const other = { root: new FakeElement('div') };
    const deps = new Proxy({ waitingScreen: screen }, {
      get: (target, key) => (key === 'waitingScreen' ? target.waitingScreen : key === 'endScreens' ? { winScreen: other, timedBrawlEndScreen: other } : other),
    }) as unknown as GamepadMenuDeps;
    const waiting = gamepadMenuLayers(deps).find((layer) => layer.key === 'waiting');
    lobbyMessage(screen, null);
    assert.equal(waiting?.primary?.()?.id, 'waiting-start-btn');
    screen.focusCopyLinkOnOpen();
    lobbyMessage(screen, LINK);
    assert.equal(waiting?.primary?.(), copyBtn as unknown as HTMLElement);
  });
});

test('hostPrivateLobby asks for the focus before it starts the lobby', () => {
  const keys = ['history', 'location', 'sessionStorage'] as const;
  const saved = keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
  const define = (key: string, value: unknown): void => {
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  };
  define('history', { replaceState: () => {} });
  define('location', { pathname: '/', search: '', hash: '' });
  define('sessionStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  const calls: string[] = [];
  try {
    hostPrivateLobby(
      { begin: () => { calls.push('begin'); return Promise.resolve(); } } as unknown as OnlineMatchFlow,
      { focusCopyLinkOnOpen: () => { calls.push('focus'); } },
    );
  } finally {
    for (const [key, descriptor] of saved) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Record<string, unknown>)[key];
    }
  }
  assert.deepEqual(calls, ['focus', 'begin']);
});
