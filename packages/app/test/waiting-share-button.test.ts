// Phone share button in the friends lobby (#387): shown only on touch
// devices with navigator.share, shares the same link Copy link copies, and
// a cancelled share sheet (AbortError) does nothing visible.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WaitingScreen } from '../src/ui/waiting-screen.ts';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

interface ShareCall {
  data: ShareData;
}

interface Env {
  root: FakeElement;
  restore: () => void;
}

function installEnv(opts: { share?: boolean; rejectAbort?: boolean } = {}): { env: Env; calls: ShareCall[] } {
  const dom = installFakeDom();
  const g = globalThis as Record<string, unknown>;
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const calls: ShareCall[] = [];
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value:
      opts.share === false
        ? {}
        : {
            share: (data: ShareData) => {
              calls.push({ data });
              if (opts.rejectAbort) {
                const err = new Error('Share canceled');
                err.name = 'AbortError';
                return Promise.reject(err);
              }
              return Promise.resolve();
            },
          },
  });
  const parent = new FakeElement('div');
  return {
    env: {
      root: parent,
      restore: () => {
        if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
        else delete g.navigator;
        dom.restore();
      },
    },
    calls,
  };
}

function mount(parent: FakeElement, touchCapable: boolean): WaitingScreen {
  const screen = new WaitingScreen(parent as unknown as HTMLElement, () => touchCapable, () => {});
  screen.setShareLink('https://bashfighter.example/?join=ABCD');
  return screen;
}

test('Share button is hidden when navigator.share does not exist', () => {
  const { env } = installEnv({ share: false });
  try {
    mount(env.root, true);
    assert.equal(env.root.querySelector('#waiting-share-share'), null);
    assert.ok(env.root.querySelector('#waiting-share-copy'), 'Copy link stays for everyone');
  } finally {
    env.restore();
  }
});

test('Share button is hidden on a non-touch device even when navigator.share exists', () => {
  const { env } = installEnv({ share: true });
  try {
    mount(env.root, false);
    assert.equal(env.root.querySelector('#waiting-share-share'), null);
  } finally {
    env.restore();
  }
});

test('Share button shares the same link Copy link copies, with short plain text', async () => {
  const { env, calls } = installEnv();
  try {
    mount(env.root, true);
    const btn = env.root.querySelector('#waiting-share-share');
    assert.ok(btn, 'Share button shown on touch device with navigator.share');
    btn.dispatchEvent(new Event('click'));
    await Promise.resolve();
    assert.equal(calls.length, 1);
    assert.equal(calls[0]!.data.url, 'https://bashfighter.example/?join=ABCD');
    assert.equal(calls[0]!.data.text, 'Play Bash Fighter with me');
  } finally {
    env.restore();
  }
});

test('a cancelled share (AbortError) does nothing visible', async () => {
  const { env, calls } = installEnv({ rejectAbort: true });
  try {
    mount(env.root, true);
    const btn = env.root.querySelector('#waiting-share-share')!;
    const copy = env.root.querySelector('#waiting-share-copy')!;
    const before = { shareClass: btn.className, shareText: btn.textContent, copyText: copy.textContent };
    btn.dispatchEvent(new Event('click'));
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(calls.length, 1);
    assert.deepEqual(
      { shareClass: btn.className, shareText: btn.textContent, copyText: copy.textContent },
      before,
    );
  } finally {
    env.restore();
  }
});
