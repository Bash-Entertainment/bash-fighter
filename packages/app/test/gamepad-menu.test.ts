// Gamepad menu navigation (#507): moving focus, pressing, holding, the
// "already down when the screen appeared" rule, the end-screen grace, and
// staying out of the way while a match is running.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GamepadMenuController, GAMEPAD_FOCUS_CLASS, END_SCREEN_GRACE_MS, type GamepadMenuLayer } from '../src/ui/gamepad-menu.ts';
import type { GamepadMenuState } from '@bash-fighter/input';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

const NEUTRAL: GamepadMenuState = { up: false, down: false, left: false, right: false, a: false, b: false };
const pad = (over: Partial<GamepadMenuState>): GamepadMenuState => ({ ...NEUTRAL, ...over });

function button(root: FakeElement, id: string): FakeElement {
  const el = new FakeElement('button');
  el.id = id;
  root.appendChild(el);
  return el;
}

interface Harness {
  root: FakeElement;
  buttons: FakeElement[];
  clicks: string[];
  backCount: () => number;
  layer: GamepadMenuLayer;
  controller: GamepadMenuController;
  set: (over: Partial<GamepadMenuState>) => void;
  setLayer: (layer: GamepadMenuLayer) => void;
  hide: () => void;
  advance: (ms: number) => void;
}

function setup(options: { graceMs?: number; hidden?: boolean } = {}): Harness {
  const root = new FakeElement('div');
  if (options.hidden) root.classList.add('hidden');
  const buttons = [button(root, 'first'), button(root, 'second'), button(root, 'third')];
  const clicks: string[] = [];
  for (const b of buttons) b.addEventListener('click', () => clicks.push(b.id));

  let state: GamepadMenuState = pad({});
  let nowMs = 0;
  let backCount = 0;
  const layer: GamepadMenuLayer = {
    key: 'screen',
    root: root as unknown as HTMLElement,
    onBack: () => backCount++,
    graceMs: options.graceMs,
  };
  let current: GamepadMenuLayer | null = layer;
  const controller = new GamepadMenuController(() => (current ? [current] : []), {
    now: () => nowMs,
    readPad: () => state,
  });
  return {
    root,
    buttons,
    clicks,
    backCount: () => backCount,
    layer,
    controller,
    set: (over) => {
      state = pad(over);
    },
    setLayer: (next) => {
      current = next;
    },
    hide: () => root.classList.add('hidden'),
    advance: (ms) => {
      nowMs += ms;
    },
  };
}

test('first d-pad press highlights a button, further presses move it and wrap', () => {
  const dom = installFakeDom();
  try {
    const h = setup();
    h.controller.poll();
    assert.equal(h.root.children.some((b) => b.classList.contains(GAMEPAD_FOCUS_CLASS)), false);

    h.set({ right: true });
    h.controller.poll();
    assert.equal(h.buttons[0]!.classList.contains(GAMEPAD_FOCUS_CLASS), true, 'first move highlights a button');

    h.set({});
    h.controller.poll();
    h.set({ right: true });
    h.controller.poll();
    assert.equal(h.buttons[1]!.classList.contains(GAMEPAD_FOCUS_CLASS), true, 'next press moves focus');
    assert.equal(h.buttons[0]!.classList.contains(GAMEPAD_FOCUS_CLASS), false);

    h.set({});
    h.controller.poll();
    h.set({ left: true });
    h.controller.poll();
    assert.equal(h.buttons[0]!.classList.contains(GAMEPAD_FOCUS_CLASS), true);
  } finally {
    dom.restore();
  }
});

test('A presses the focused button once per press, not while it is held', () => {
  const dom = installFakeDom();
  try {
    const h = setup();
    h.controller.poll();

    h.set({ a: true });
    h.controller.poll();
    assert.deepEqual(h.clicks, ['first'], 'A with no focus presses the default button');

    h.controller.poll();
    h.controller.poll();
    assert.deepEqual(h.clicks, ['first'], 'holding A must not press again');

    h.set({});
    h.controller.poll();
    h.set({ a: true });
    h.controller.poll();
    assert.deepEqual(h.clicks, ['first', 'first'], 'a fresh press presses again');

    h.set({});
    h.controller.poll();
    h.set({ right: true });
    h.controller.poll();
    h.set({});
    h.controller.poll();
    h.set({ a: true });
    h.controller.poll();
    assert.deepEqual(h.clicks, ['first', 'first', 'second'], 'A presses whichever button has focus');
  } finally {
    dom.restore();
  }
});

test('B closes the screen via onBack once per press', () => {
  const dom = installFakeDom();
  try {
    const h = setup();
    h.controller.poll();
    h.set({ b: true });
    h.controller.poll();
    h.controller.poll();
    assert.equal(h.backCount(), 1);
  } finally {
    dom.restore();
  }
});

test('a button already down when the screen appears is ignored until released and pressed again', () => {
  const dom = installFakeDom();
  try {
    const h = setup();
    // A was held when the menu first saw this screen (e.g. the press that
    // ended the match, or the press that opened the panel).
    h.set({ a: true });
    h.controller.poll();
    h.controller.poll();
    assert.deepEqual(h.clicks, [], 'held A at appearance must not click');

    h.set({});
    h.controller.poll();
    h.set({ a: true });
    h.controller.poll();
    assert.deepEqual(h.clicks, ['first'], 'release then press works');
  } finally {
    dom.restore();
  }
});

test('end screens accept a press only after a full quiet second; any press restarts the wait', () => {
  const dom = installFakeDom();
  try {
    const h = setup({ graceMs: END_SCREEN_GRACE_MS });
    h.controller.poll();
    h.advance(500);
    h.set({ a: true });
    h.controller.poll();
    assert.deepEqual(h.clicks, [], 'A inside the grace is ignored');

    // That press restarted the wait: a second later is still not enough
    // because the wait restarted at the press (t=500 -> quiet until 1500).
    h.set({});
    h.advance(500); // t=1000
    h.controller.poll();
    h.set({ a: true });
    h.controller.poll();
    assert.deepEqual(h.clicks, [], 'press at t=1000 is still inside the wait restarted at t=500');

    h.set({});
    h.advance(500); // t=1500
    h.controller.poll();
    h.advance(1000); // t=2500: a full quiet second since the release
    h.set({ a: true });
    h.controller.poll();
    assert.deepEqual(h.clicks, ['first'], 'a press after a full quiet second counts');
  } finally {
    dom.restore();
  }
});

test('moving with the pad keeps restarting the end-screen wait, and holding a direction is not quiet', () => {
  const dom = installFakeDom();
  try {
    const h = setup({ graceMs: END_SCREEN_GRACE_MS });
    h.controller.poll();
    h.set({ right: true });
    h.controller.poll();
    h.advance(400);
    h.controller.poll();
    h.set({});
    h.advance(400);
    h.controller.poll();
    h.set({ right: true });
    h.controller.poll();
    h.advance(400);
    h.set({});
    h.controller.poll();
    h.set({ a: true });
    h.controller.poll();
    assert.deepEqual(h.clicks, [], 'presses within a second of earlier movement are ignored');

    h.set({});
    h.controller.poll();
    h.advance(1000);
    h.controller.poll();
    h.set({ a: true });
    h.controller.poll();
    assert.deepEqual(h.clicks, ['first'], 'after a quiet second movement works again');
  } finally {
    dom.restore();
  }
});

test('once the quiet second has passed, moving and confirming work without another wait', () => {
  const dom = installFakeDom();
  try {
    const h = setup({ graceMs: END_SCREEN_GRACE_MS });
    h.controller.poll();
    h.advance(END_SCREEN_GRACE_MS);
    for (const press of [{ right: true }, { right: true }, { a: true }]) {
      h.set(press);
      h.controller.poll();
      h.advance(100);
      h.set({});
      h.controller.poll();
      h.advance(100);
    }
    assert.deepEqual(h.clicks, ['second']);
  } finally {
    dom.restore();
  }
});

test('does nothing while the screen is hidden (during a match)', () => {
  const dom = installFakeDom();
  try {
    const h = setup();
    h.controller.poll();
    h.set({ right: true });
    h.controller.poll();
    assert.equal(h.buttons[0]!.classList.contains(GAMEPAD_FOCUS_CLASS), true);

    h.hide();
    h.set({});
    h.controller.poll();
    h.set({ a: true });
    h.controller.poll();
    assert.deepEqual(h.clicks, [], 'hidden layer gets no presses');
    assert.equal(h.root.children.some((b) => b.classList.contains(GAMEPAD_FOCUS_CLASS)), false, 'focus is cleared');
  } finally {
    dom.restore();
  }
});

test('no pad: no focus ring on a mouse-opened panel; a pad-used session keeps the ring across screens', () => {
  const dom = installFakeDom();
  try {
    const root = new FakeElement('div');
    const close = button(root, 'close');
    const doc = globalThis.document as unknown as { activeElement: unknown };
    doc.activeElement = close;
    let state: GamepadMenuState | null = null;
    let visible: 'panel' | 'next' | 'third' = 'panel';
    const nextRoot = new FakeElement('div');
    const nextClose = button(nextRoot, 'next-close');
    const thirdRoot = new FakeElement('div');
    const thirdClose = button(thirdRoot, 'third-close');
    const controller = new GamepadMenuController(
      () =>
        visible === 'panel'
          ? [{ key: 'panel', root: root as unknown as HTMLElement }]
          : visible === 'next'
            ? [{ key: 'next', root: nextRoot as unknown as HTMLElement }]
            : [{ key: 'third', root: thirdRoot as unknown as HTMLElement }],
      { now: () => 0, readPad: () => state },
    );
    controller.start(); // registers the window listeners (no rAF in Node, so no loop)
    controller.poll();
    assert.equal(close.classList.contains(GAMEPAD_FOCUS_CLASS), false, 'no pad, no class');

    // Pad used on this screen: ring appears.
    state = pad({ right: true });
    controller.poll();
    assert.equal(root.children.some((b) => b.classList.contains(GAMEPAD_FOCUS_CLASS)), true);

    // Next screen appears with the pad the last thing used: ring on its
    // dialog-focused control, without a press.
    state = pad({});
    doc.activeElement = nextClose;
    visible = 'next';
    controller.poll();
    assert.equal(nextClose.classList.contains(GAMEPAD_FOCUS_CLASS), true, 'pad was the last thing used');

    // Using the keyboard instead means the next screen shows no ring.
    (globalThis.window as EventTarget).dispatchEvent(new Event('keydown'));
    doc.activeElement = thirdClose;
    visible = 'third';
    controller.poll();
    assert.equal(thirdClose.classList.contains(GAMEPAD_FOCUS_CLASS), false, 'keyboard was the last thing used');
  } finally {
    dom.restore();
  }
});

test('the focused button shows a ring styled like :focus-visible', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  const match = css.match(/\.gamepad-focused\s*\{([^}]*)\}/);
  assert.ok(match, 'no .gamepad-focused rule');
  assert.match(match[1] ?? '', /outline:\s*2px solid var\(--accent\);/);
});

test('the pad can start the title screen\'s primary action and press the end screen\'s Play again', async () => {
  const dom = installFakeDom();
  try {
    const titleRoot = new FakeElement('div');
    const online = button(titleRoot, 'online-btn');
    online.classList.add('btn', 'btn-primary');
    const plain = button(titleRoot, 'moves-btn');
    plain.classList.add('btn', 'btn-plain');
    const titleClicks: string[] = [];
    online.addEventListener('click', () => titleClicks.push('online'));

    const winRoot = new FakeElement('div');
    const rematch = button(winRoot, 'rematch-btn');
    rematch.classList.add('btn', 'btn-primary');
    const winClicks: string[] = [];
    rematch.addEventListener('click', () => winClicks.push('rematch'));

    let state: GamepadMenuState = pad({});
    let nowMs = 0;
    let visible: 'title' | 'match' | 'win' = 'title';
    const controller = new GamepadMenuController(
      () =>
        visible === 'win'
          ? [{ key: 'win', root: winRoot as unknown as HTMLElement, graceMs: END_SCREEN_GRACE_MS }]
          : visible === 'title'
            ? [{ key: 'title', root: titleRoot as unknown as HTMLElement }]
            : [],
      { now: () => nowMs, readPad: () => state },
    );
    controller.poll();
    state = pad({ a: true });
    controller.poll();
    assert.deepEqual(titleClicks, ['online'], 'A starts the primary action on the title');

    // Match runs (no layer), then the end screen appears while A is held.
    visible = 'match';
    state = pad({});
    controller.poll();
    visible = 'win';
    state = pad({ a: true });
    nowMs = 100;
    controller.poll();
    assert.deepEqual(winClicks, [], 'grace ignores the held press at match end');
    nowMs = 5000;
    controller.poll();
    assert.deepEqual(winClicks, [], 'held A is not a fresh press after the grace either');
    state = pad({});
    controller.poll();
    nowMs = 6000;
    controller.poll();
    state = pad({ a: true });
    controller.poll();
    assert.deepEqual(winClicks, ['rematch'], 'a fresh A after a quiet second plays again');
  } finally {
    dom.restore();
  }
});

test('opening another screen while A is held does not press its focused button', () => {
  const dom = installFakeDom();
  try {
    const h = setup();
    const secondRoot = new FakeElement('div');
    const secondBtn = button(secondRoot, 'panel-close');
    const clicks: string[] = [];
    secondBtn.addEventListener('click', () => clicks.push('panel-close'));
    h.controller.poll();

    h.set({ a: true });
    h.controller.poll();
    assert.deepEqual(h.clicks, ['first']);

    // The A that opened the panel is still down as the new layer appears.
    h.setLayer({ key: 'panel', root: secondRoot as unknown as HTMLElement });
    h.controller.poll();
    h.controller.poll();
    assert.deepEqual(clicks, [], 'held A must not close the panel that just opened');

    h.set({});
    h.controller.poll();
    h.set({ a: true });
    h.controller.poll();
    assert.deepEqual(clicks, ['panel-close']);
  } finally {
    dom.restore();
  }
});

test('wiring: B closes Controls, Moves and Feedback; end screens carry the grace; title prefers Play online', async () => {
  const { gamepadMenuLayers } = await import('../src/flow/gamepad-menu.ts');
  const makeRoot = () => new FakeElement('div') as unknown as HTMLElement;
  const hidden = { hide: 0 };
  const settingsPanel = { root: makeRoot(), hide: () => hidden.hide++ };
  const movesPanel = { root: makeRoot(), hide: () => hidden.hide++ };
  const feedbackPanel = { root: makeRoot(), hide: () => hidden.hide++ };
  const matchOverlay = { root: makeRoot() };
  const winScreen = { root: makeRoot() };
  const timedBrawlEndScreen = { root: makeRoot() };
  const replayScreen = { root: makeRoot() };
  const waitingScreen = { root: makeRoot() };
  const startScreen = { root: makeRoot() };
  const spectateChip = { root: makeRoot() };
  const layers = gamepadMenuLayers({
    settingsPanel,
    movesPanel,
    feedbackPanel,
    matchOverlay,
    endScreens: { winScreen, timedBrawlEndScreen },
    replayScreen,
    waitingScreen,
    startScreen,
    spectateChip,
  } as never);
  const byKey = new Map(layers.map((l) => [l.key, l]));
  for (const key of ['settings', 'moves', 'feedback'] as const) {
    byKey.get(key)!.onBack!();
  }
  assert.equal(hidden.hide, 3);
  assert.equal(byKey.get('win')!.graceMs, END_SCREEN_GRACE_MS);
  assert.equal(byKey.get('timed-brawl')!.graceMs, END_SCREEN_GRACE_MS);
  assert.equal(byKey.get('title')!.primary!(), null, 'no online button in the fake root');
  const chipLayer = byKey.get('spectate-chip')!;
  assert.ok(chipLayer, 'the spectate chip is a pad layer');
  assert.equal(chipLayer.root, spectateChip.root);
  assert.equal(chipLayer.graceMs, END_SCREEN_GRACE_MS, 'chip needs the end-screen quiet second');
  assert.ok(
    layers.indexOf(chipLayer) > layers.findIndex((l) => l.key === 'overlay'),
    'chip sits below the overlays',
  );
});

test('the spectate chip ignores presses inside the end-screen quiet second and then plays again', () => {
  const dom = installFakeDom();
  try {
    const root = new FakeElement('div');
    const playAgain = button(root, 'play-again');
    const clicks: string[] = [];
    playAgain.addEventListener('click', () => clicks.push('play-again'));
    let state = pad({});
    let nowMs = 0;
    const controller = new GamepadMenuController(
      () => [{ key: 'spectate-chip', root: root as unknown as HTMLElement, graceMs: END_SCREEN_GRACE_MS }],
      { now: () => nowMs, readPad: () => state },
    );
    controller.poll();
    nowMs = 300;
    state = pad({ a: true });
    controller.poll();
    assert.deepEqual(clicks, [], 'leftover fight press does not press the chip');
    state = pad({});
    controller.poll();
    nowMs = 1000;
    controller.poll();
    assert.equal(clicks.length, 0, 'quiet second restarted by that press');
    nowMs = 2000;
    controller.poll();
    state = pad({ a: true });
    controller.poll();
    assert.deepEqual(clicks, ['play-again']);
  } finally {
    dom.restore();
  }
});

test('when Controls redraws its buttons the ring follows the focused key and the next A does not close the panel', async () => {
  const dom = installFakeDom();
  try {
    const { DEFAULT_P1_BINDING, DEFAULT_P2_BINDING } = await import('@bash-fighter/input');
    const { SettingsPanel } = await import('../src/ui/settings-panel.ts');
    const parent = new FakeElement('div');
    const panel = new SettingsPanel(
      parent as unknown as HTMLElement,
      { p1: DEFAULT_P1_BINDING, p2: DEFAULT_P2_BINDING, reducedMotion: false, volume: 1 },
      { onBindingChange: () => {}, onReducedMotionChange: () => {}, onVolumeChange: () => {} },
    );
    panel.show();
    let state: GamepadMenuState = pad({});
    const controller = new GamepadMenuController(
      () => [{ key: 'settings', root: panel.root, onBack: () => panel.hide() }],
      { now: () => 0, readPad: () => state },
    );
    const press = (over: Partial<GamepadMenuState>) => {
      state = pad(over);
      controller.poll();
      state = pad({});
      controller.poll();
    };
    controller.poll();
    press({ right: true }); // Close gets the ring
    press({ right: true }); // first key button
    const root = panel.root as unknown as FakeElement;
    const keyButtons = () => root.querySelectorAll('button').filter((b) => b.classList.contains('settings-key-btn'));
    const before = keyButtons()[0]!;
    assert.equal(before.classList.contains(GAMEPAD_FOCUS_CLASS), true);
    press({ a: true }); // starts capture and redraws every key button
    assert.equal(panel.isOpen, true);
    const replaced = keyButtons()[0]!;
    assert.notEqual(replaced, before, 'Controls rebuilt its buttons');
    assert.equal(replaced.classList.contains(GAMEPAD_FOCUS_CLASS), true, 'ring stays on the rebuilt key button');
    press({ a: true }); // starts capture again, must not press Close
    assert.equal(panel.isOpen, true);
    assert.equal(keyButtons()[0]!.classList.contains(GAMEPAD_FOCUS_CLASS), true);
  } finally {
    dom.restore();
  }
});

test('after typing a new key in Controls the first d-pad press keeps the ring on that row and A starts a new key choice', async () => {
  const dom = installFakeDom();
  try {
    const { DEFAULT_P1_BINDING, DEFAULT_P2_BINDING } = await import('@bash-fighter/input');
    const { SettingsPanel } = await import('../src/ui/settings-panel.ts');
    const parent = new FakeElement('div');
    const panel = new SettingsPanel(
      parent as unknown as HTMLElement,
      { p1: DEFAULT_P1_BINDING, p2: DEFAULT_P2_BINDING, reducedMotion: false, volume: 1 },
      { onBindingChange: () => {}, onReducedMotionChange: () => {}, onVolumeChange: () => {} },
    );
    panel.show();
    let state: GamepadMenuState = pad({});
    const controller = new GamepadMenuController(
      () => [{ key: 'settings', root: panel.root, onBack: () => panel.hide() }],
      { now: () => 0, readPad: () => state },
    );
    controller.start();
    const press = (over: Partial<GamepadMenuState>) => {
      state = pad(over);
      controller.poll();
      state = pad({});
      controller.poll();
    };
    controller.poll();
    press({ right: true }); // Close gets the ring
    press({ right: true }); // first key button ("Move left")
    press({ right: true }); // "Move right"
    const root = panel.root as unknown as FakeElement;
    const keyButtons = () => root.querySelectorAll('button').filter((b) => b.classList.contains('settings-key-btn'));
    assert.equal(keyButtons()[1]!.classList.contains(GAMEPAD_FOCUS_CLASS), true, 'ring on Move right');
    press({ a: true }); // starts capture and redraws the buttons
    assert.equal(panel.isOpen, true);
    assert.equal(keyButtons()[1]!.classList.contains(GAMEPAD_FOCUS_CLASS), true, 'ring stays on Move right');

    // Type the new key on the keyboard (the capture listener sits on window,
    // as in a browser).
    (globalThis.window as EventTarget).dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyH' }));
    assert.equal(panel.current().p1.right, 'KeyH');
    assert.equal(keyButtons()[1]!.classList.contains(GAMEPAD_FOCUS_CLASS), false, 'keyboard input clears the ring');

    // The next d-pad press shows the ring on the same row, not Close.
    press({ down: true });
    assert.equal(keyButtons()[1]!.classList.contains(GAMEPAD_FOCUS_CLASS), true, 'first d-pad press returns to Move right');
    assert.equal(panel.isOpen, true);
    const closeBtn = root.querySelector('.move-reference-close')!;
    assert.equal(closeBtn.classList.contains(GAMEPAD_FOCUS_CLASS), false, 'ring did not jump to Close');

    // A on that row starts a new key choice instead of closing the panel.
    press({ a: true });
    assert.equal(panel.isOpen, true);
    assert.equal(keyButtons()[1]!.classList.contains('capturing'), true, 'Move right is capturing a key again');
  } finally {
    dom.restore();
  }
});

test('on the title A still presses Play online when nothing has keyboard focus, including after using the mouse', () => {
  const dom = installFakeDom();
  try {
    const titleRoot = new FakeElement('div');
    const online = button(titleRoot, 'online-btn');
    online.classList.add('btn', 'btn-primary');
    const moves = button(titleRoot, 'moves-btn');
    moves.classList.add('btn', 'btn-plain');
    const clicks: string[] = [];
    online.addEventListener('click', () => clicks.push('online'));
    moves.addEventListener('click', () => clicks.push('moves'));
    let state: GamepadMenuState = pad({});
    const controller = new GamepadMenuController(
      () => [{ key: 'title', root: titleRoot as unknown as HTMLElement }],
      { now: () => 0, readPad: () => state },
    );
    controller.start();
    controller.poll();

    // Mouse clicks Move reference: no keyboard focus ring, so A starts from the default.
    (globalThis.window as EventTarget).dispatchEvent(new Event('pointerdown'));
    moves.focus();
    assert.equal(moves.focusVisible, false);
    state = pad({ a: true });
    controller.poll();
    assert.deepEqual(clicks, ['online']);
  } finally {
    dom.restore();
  }
});

test('gamepad keeps Play online as the first highlighted control, opens the local-play fold-out, starts a local match, and closes it (#517)', () => {
  const dom = installFakeDom();
  try {
    const titleRoot = new FakeElement('div');
    const online = button(titleRoot, 'online-btn');
    const details = new FakeElement('details') as FakeElement & { open?: boolean };
    details.open = false;
    titleRoot.appendChild(details);
    const summary = new FakeElement('summary');
    summary.tabIndex = 0;
    details.appendChild(summary);
    const startLocal = button(details, 'start-btn');

    // Mirror browser getClientRects behavior: summary is visible, controls
    // inside a collapsed <details> have no rects until opened.
    const box = [{ left: 0, top: 0, width: 100, height: 24 }] as unknown as DOMRectList;
    const empty = [] as unknown as DOMRectList;
    (online as unknown as HTMLElement).getClientRects = () => box;
    (summary as unknown as HTMLElement).getClientRects = () => box;
    (startLocal as unknown as HTMLElement).getClientRects = () => (details.open ? box : empty);

    const started: string[] = [];
    summary.addEventListener('click', () => {
      details.open = !details.open;
    });
    startLocal.addEventListener('click', () => started.push('local'));

    let state: GamepadMenuState = pad({});
    const controller = new GamepadMenuController(
      () => [{ key: 'title', root: titleRoot as unknown as HTMLElement, primary: () => online as unknown as HTMLElement }],
      { now: () => 0, readPad: () => state },
    );
    controller.start();
    const press = (over: Partial<GamepadMenuState>) => {
      state = pad(over);
      controller.poll();
      state = pad({});
      controller.poll();
    };
    controller.poll();

    // First d-pad press still highlights Play online, not the fold-out summary.
    press({ down: true });
    assert.equal(online.classList.contains(GAMEPAD_FOCUS_CLASS), true);
    assert.equal(summary.classList.contains(GAMEPAD_FOCUS_CLASS), false);

    // Move to the local-play summary (skipping the collapsed start button) and open it.
    press({ down: true });
    assert.equal(summary.classList.contains(GAMEPAD_FOCUS_CLASS), true);
    press({ a: true });
    assert.equal(details.open, true);

    // Step into the opened fold-out and start a local match.
    press({ down: true });
    assert.equal(startLocal.classList.contains(GAMEPAD_FOCUS_CLASS), true);
    press({ a: true });
    assert.deepEqual(started, ['local']);

    // Step back up to the summary and close the fold-out again.
    press({ up: true });
    assert.equal(summary.classList.contains(GAMEPAD_FOCUS_CLASS), true);
    press({ a: true });
    assert.equal(details.open, false);
  } finally {
    dom.restore();
  }
});
