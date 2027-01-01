// Regression coverage for issue #486: two places told the player to press F
// regardless of their own keys -- the moveset preview under "Choose your
// fighter" (character-select.ts) and the zero-KO tip on the Timed Brawl end
// screen (personal-best.ts / timed-brawl-end-screen.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_P1_BINDING, DEFAULT_P2_BINDING } from '@bash-fighter/input';
import { zeroKoTip } from '../src/personal-best.ts';
import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

const startScreenSrc = readFileSync(new URL('../src/ui/start-screen.ts', import.meta.url), 'utf8');
const endScreenSrc = readFileSync(new URL('../src/ui/timed-brawl-end-screen.ts', import.meta.url), 'utf8');

const firstInput = (root: FakeElement): string =>
  root.querySelector('.roster-preview-list')?.children[0]?.querySelector('.roster-preview-input')?.textContent ?? '';

async function withCharacterSelect(fn: (select: import('../src/ui/character-select.ts').CharacterSelect) => void): Promise<void> {
  const dom = installFakeDom();
  try {
    const { CharacterSelect } = await import('../src/ui/character-select.ts');
    const parent = new FakeElement('div');
    const select = new CharacterSelect(
      parent as unknown as HTMLElement,
      'placeholder',
      () => {},
      () => Promise.resolve('data:image/png;base64,AA=='),
    );
    fn(select);
  } finally {
    dom.restore();
  }
}

test('character select preview shows the default keys unchanged', async () => {
  await withCharacterSelect((select) => {
    assert.equal(
      firstInput(select.root as unknown as FakeElement),
      'F, no direction held, on the ground (touch: attack, no direction, on the ground)',
    );
  });
});

test('character select preview follows a changed key immediately', async () => {
  await withCharacterSelect((select) => {
    select.setBinding({ ...DEFAULT_P1_BINDING, attack: 'KeyJ', special: 'KeyK' });
    const list = select.root.querySelector('.roster-preview-list') as unknown as FakeElement;
    const inputs = list.children.map((row) => row.querySelector('.roster-preview-input')?.textContent ?? '');
    assert.match(inputs[0]!, /^J, no direction held/);
    assert.match(inputs[4]!, /^K, on the ground/);
  });
});

test('character select preview shows a dash for an unbound attack, as in #478', async () => {
  await withCharacterSelect((select) => {
    select.setBinding({ ...DEFAULT_P1_BINDING, attack: '' });
    assert.match(firstInput(select.root as unknown as FakeElement), /^—, no direction held/);
  });
});

test('start screen pushes binding changes into the fighter preview', () => {
  // updateBindings is called on every Controls change (main.ts); it must refresh the preview.
  assert.match(startScreenSrc, /this\.characterSelect\.setBinding\(p1\)/);
  const ctor = startScreenSrc.slice(startScreenSrc.indexOf('constructor('));
  const selectIdx = ctor.indexOf('new CharacterSelect(');
  const updateIdx = ctor.indexOf('this.updateBindings(DEFAULT_P1_BINDING, DEFAULT_P2_BINDING)');
  assert.ok(selectIdx >= 0 && updateIdx > selectIdx, 'the initial updateBindings must run after the picker exists');
});

test('zero-KO tip names the player attack key, and stays identical on defaults', () => {
  assert.equal(
    zeroKoTip('F'),
    'Tip: attack with F (or the attack button on touch) and knock rivals off the stage to score.',
  );
  assert.equal(
    zeroKoTip('J'),
    'Tip: attack with J (or the attack button on touch) and knock rivals off the stage to score.',
  );
  assert.equal(
    zeroKoTip('—'),
    'Tip: attack has no key. Set one in Controls (or use the attack button on touch) and knock rivals off the stage to score.',
  );
});

test('the zero-KO tip reads the persisted P1 binding at show time', () => {
  assert.match(endScreenSrc, /loadPersistedBindings\(\)\?\.p1 \?\? DEFAULT_P1_BINDING/);
  assert.match(endScreenSrc, /zeroKoTip\(/);
  assert.doesNotMatch(endScreenSrc, /ZERO_KO_TIP/);
});

test('Timed Brawl end screen shows the custom attack key in the zero-KO tip', async () => {
  const dom = installFakeDom();
  const g = globalThis as Record<string, unknown>;
  const prevLS = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const store = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
  });
  try {
    const { savePersistedBindings } = await import('@bash-fighter/input');
    const { TimedBrawlEndScreen } = await import('../src/ui/timed-brawl-end-screen.ts');
    const parent = new FakeElement('div');
    const screen = new TimedBrawlEndScreen(parent as unknown as HTMLElement, () => {});
    const scores = [
      { slot: 0, koCount: 0, deathCount: 1 },
      { slot: 1, koCount: 1, deathCount: 0 },
    ];

    savePersistedBindings({ ...DEFAULT_P1_BINDING, attack: 'KeyJ' }, DEFAULT_P2_BINDING);
    screen.show(1, [0, 1], scores, 0, (s) => `P${s}`);
    let next = screen.root.querySelector('#tb-next') as unknown as FakeElement | null;
    assert.match(next?.textContent ?? '', /attack with J/);
    screen.hide();

    savePersistedBindings({ ...DEFAULT_P1_BINDING, attack: '' }, DEFAULT_P2_BINDING);
    screen.show(1, [0, 1], scores, 0, (s) => `P${s}`);
    next = screen.root.querySelector('#tb-next') as unknown as FakeElement | null;
    assert.match(next?.textContent ?? '', /attack has no key/);
    assert.doesNotMatch(next?.textContent ?? '', /attack with/);
    screen.hide();
  } finally {
    if (prevLS) Object.defineProperty(globalThis, 'localStorage', prevLS);
    else delete g.localStorage;
    dom.restore();
  }
});
