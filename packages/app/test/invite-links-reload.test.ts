// Behaviour tests for preserving a private-lobby resume token across reloads
// while still dropping stale tokens for other lobbies, public matches, or ?watch=.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { followInviteLink } from '../src/flow/invite-links.ts';
import { loadResumeToken, saveResumeToken } from '../src/net/resume-token.ts';
import type { NetStatus } from '../src/flow/net-status.ts';
import type { OnlineMatchFlow } from '../src/flow/online-match.ts';

function installFakeSessionStorage(): Map<string, string> {
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    },
  });
  return store;
}

function makeFakeDeps() {
  const beginCalls: Array<{ requeued: boolean; joinCode: string | undefined; spectate: boolean | undefined }> = [];
  const statusCalls: Array<{ state: string; detail: string | undefined }> = [];
  const online = {
    begin(requeued: boolean, joinCode?: string, spectate?: boolean) {
      beginCalls.push({ requeued, joinCode, spectate });
      return Promise.resolve();
    },
  } as unknown as OnlineMatchFlow;
  const netStatus = {
    set(state: string, detail?: string) {
      statusCalls.push({ state, detail });
    },
  } as unknown as NetStatus;
  return { online, netStatus, beginCalls, statusCalls };
}

test('followInviteLink keeps resume token when reloading the same ?join=CODE lobby', () => {
  installFakeSessionStorage();
  const { online, netStatus, beginCalls } = makeFakeDeps();
  saveResumeToken('tok-same', 'ABCD');

  followInviteLink('?join=ABCD', online, netStatus);

  assert.equal(loadResumeToken(), 'tok-same');
  assert.deepEqual(beginCalls, [{ requeued: false, joinCode: 'ABCD', spectate: undefined }]);
});

test('followInviteLink clears resume token when opening a different ?join=CODE lobby', () => {
  installFakeSessionStorage();
  const { online, netStatus, beginCalls } = makeFakeDeps();
  saveResumeToken('tok-old', 'ABCD');

  followInviteLink('?join=WXYZ', online, netStatus);

  assert.equal(loadResumeToken(), null);
  assert.deepEqual(beginCalls, [{ requeued: false, joinCode: 'WXYZ', spectate: undefined }]);
});

test('followInviteLink clears resume token when no join code was stored with it', () => {
  installFakeSessionStorage();
  const { online, netStatus, beginCalls } = makeFakeDeps();
  saveResumeToken('tok-public');

  followInviteLink('?join=ABCD', online, netStatus);

  assert.equal(loadResumeToken(), null);
  assert.deepEqual(beginCalls, [{ requeued: false, joinCode: 'ABCD', spectate: undefined }]);
});

test('followInviteLink clears resume token for ?watch=CODE even when code matches', () => {
  installFakeSessionStorage();
  const { online, netStatus, beginCalls } = makeFakeDeps();
  saveResumeToken('tok-same', 'ABCD');

  followInviteLink('?watch=ABCD', online, netStatus);

  assert.equal(loadResumeToken(), null);
  assert.deepEqual(beginCalls, [{ requeued: false, joinCode: 'ABCD', spectate: true }]);
});

test('reloading ?join=CODE after match end has no token and rejoins the lobby', () => {
  installFakeSessionStorage();
  const { online, netStatus, beginCalls } = makeFakeDeps();
  saveResumeToken('tok-ended', 'ABCD');
  saveResumeToken(null);

  followInviteLink('?join=ABCD', online, netStatus);

  assert.equal(loadResumeToken(), null);
  assert.deepEqual(beginCalls, [{ requeued: false, joinCode: 'ABCD', spectate: undefined }]);
});
