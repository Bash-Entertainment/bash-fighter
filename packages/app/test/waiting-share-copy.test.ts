// Copy link button feedback and focus restoration (#521): when copying fails,
// selects #waiting-share-link, prompts the player ('Press Ctrl+C' on desktop,
// 'Copy it by hand' on touch), restores 'Copy link' after 2 seconds, and keeps
// keyboard focus on the button in both success and failure cases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WaitingScreen } from '../src/ui/waiting-screen.ts';
import { copyToClipboard } from '../src/join-link.ts';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

const LINK = 'https://bashfighter.example/?join=ABCD';

interface SelectionSpy {
  selectedNodes: unknown[];
  removedCount: number;
}

interface Env {
  root: FakeElement;
  copyBtn: FakeElement;
  linkEl: FakeElement;
  screen: WaitingScreen;
  selection: SelectionSpy;
  active: () => unknown;
  timers: Map<number, () => void>;
  restore: () => void;
}

function setup(opts: {
  touchCapable?: boolean;
  clipboardOk?: boolean;
  execCommandOk?: boolean;
} = {}): Env {
  const dom = installFakeDom();
  const g = globalThis as Record<string, unknown>;
  const prevNav = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: opts.clipboardOk
      ? { clipboard: { writeText: () => Promise.resolve() } }
      : { clipboard: { writeText: () => Promise.reject(new Error('denied')) } },
  });

  const selection: SelectionSpy = { selectedNodes: [], removedCount: 0 };
  const doc = globalThis.document as unknown as Record<string, unknown>;
  const origCreateElement = doc.createElement as (tag: string) => FakeElement;
  doc.createElement = (tag: string) => {
    const el = origCreateElement(tag) as FakeElement & { value?: string; select?: () => void };
    el.select = () => {};
    return el;
  };
  doc.execCommand = (cmd: string) => {
    assert.equal(cmd, 'copy');
    return opts.execCommandOk ?? false;
  };
  doc.createRange = () => ({
    selectNodeContents: (node: unknown) => {
      selection.selectedNodes.push(node);
    },
  });

  let nextId = 1;
  const timers = new Map<number, () => void>();
  Object.assign(globalThis.window as unknown as Record<string, unknown>, {
    setTimeout: (fn: () => void) => {
      const id = nextId++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout: (id: number) => {
      timers.delete(id);
    },
    getSelection: () => ({
      removeAllRanges: () => {
        selection.removedCount++;
      },
      addRange: () => {},
    }),
  });

  const parent = new FakeElement('div');
  const screen = new WaitingScreen(
    parent as unknown as HTMLElement,
    () => opts.touchCapable ?? false,
    () => {},
  );
  screen.setShareLink(LINK);
  const copyBtn = parent.querySelector('#waiting-share-copy')!;
  const linkEl = parent.querySelector('#waiting-share-link')!;

  return {
    root: parent,
    copyBtn,
    linkEl,
    screen,
    selection,
    active: () => (globalThis.document as unknown as { activeElement: unknown }).activeElement,
    timers,
    restore: () => {
      if (prevNav) Object.defineProperty(globalThis, 'navigator', prevNav);
      else delete g.navigator;
      dom.restore();
    },
  };
}

function flushMicrotasks(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

test('successful clipboard copy shows Copied without selecting link and resets after 2s', async () => {
  const env = setup({ clipboardOk: true });
  try {
    env.copyBtn.focus();
    env.copyBtn.dispatchEvent(new Event('click'));
    await flushMicrotasks();
    assert.equal(env.copyBtn.textContent, 'Copied');
    assert.deepEqual(env.selection.selectedNodes, []);
    assert.equal(env.active(), env.copyBtn);
    for (const fn of env.timers.values()) fn();
    assert.equal(env.copyBtn.textContent, 'Copy link');
  } finally {
    env.restore();
  }
});

test('failed copy on desktop selects #waiting-share-link, shows Press Ctrl+C, resets, and keeps focus', async () => {
  const env = setup({ touchCapable: false, clipboardOk: false, execCommandOk: false });
  try {
    env.copyBtn.focus();
    env.copyBtn.dispatchEvent(new Event('click'));
    await flushMicrotasks();
    assert.equal(env.copyBtn.textContent, 'Press Ctrl+C');
    assert.deepEqual(env.selection.selectedNodes, [env.linkEl]);
    assert.equal(env.selection.removedCount, 1);
    assert.equal(env.active(), env.copyBtn, 'focus returns to Copy link after textarea fallback fails');
    for (const fn of env.timers.values()) fn();
    assert.equal(env.copyBtn.textContent, 'Copy link');
  } finally {
    env.restore();
  }
});

test('failed copy on touch shows Copy it by hand and keeps focus', async () => {
  const env = setup({ touchCapable: true, clipboardOk: false, execCommandOk: false });
  try {
    env.copyBtn.focus();
    env.copyBtn.dispatchEvent(new Event('click'));
    await flushMicrotasks();
    assert.equal(env.copyBtn.textContent, 'Copy it by hand');
    assert.deepEqual(env.selection.selectedNodes, [env.linkEl]);
    assert.equal(env.active(), env.copyBtn);
  } finally {
    env.restore();
  }
});

test('copyToClipboard fallback restores focus even when execCommand succeeds', async () => {
  const env = setup({ clipboardOk: false, execCommandOk: true });
  try {
    env.copyBtn.focus();
    const ok = await copyToClipboard(LINK);
    assert.equal(ok, true);
    assert.equal(env.active(), env.copyBtn, 'focus returns to Copy link after textarea fallback succeeds');
  } finally {
    env.restore();
  }
});

test('a lobby update with the same link leaves the link text alone, so the selection survives', () => {
  const env = setup();
  try {
    let writes = 0;
    Object.defineProperty(env.linkEl, 'textContent', {
      get: () => LINK,
      set: () => {
        writes++;
      },
    });
    env.screen.setShareLink(LINK);
    assert.equal(writes, 0);
    env.screen.setShareLink(`${LINK}2`);
    assert.equal(writes, 1);
  } finally {
    env.restore();
  }
});
