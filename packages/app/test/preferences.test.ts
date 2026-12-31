// Direct coverage for PlayerPreferences (issue #147): the reduced-motion
// default and persistence, and per-slot key-binding remapping. The class
// consults `window.matchMedia` for the OS-level preference and bare
// `localStorage` for both persisted settings, so the tests stub both on
// globalThis (same window-stub pattern as matches-played.test.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlayerPreferences } from '../src/flow/preferences.ts';
import {
  DEFAULT_P1_BINDING,
  DEFAULT_P2_BINDING,
  type KeyBinding,
} from '@bash-fighter/input';

const REDUCED_MOTION_KEY = 'bash-fighter-reduced-motion';
const CONTROLLER_VIBRATION_KEY = 'bash-fighter-controller-vibration';
const PHONE_VIBRATION_KEY = 'bash-fighter-phone-vibration';
const MENU_MUSIC_KEY = 'bash-fighter-menu-music';
const BINDINGS_KEY = 'bash-fighter:key-bindings';

interface FakeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function memoryStorage(initial: Record<string, string> = {}): FakeStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

/** A storage whose getter-level denial is simulated by throwing on every
 *  call, matching a browser that blocks storage outright. */
function throwingStorage(): FakeStorage {
  return {
    getItem: () => {
      throw new Error('storage denied');
    },
    setItem: () => {
      throw new Error('storage denied');
    },
  };
}

/** Runs `fn` with `localStorage` and `window.matchMedia` stubbed on
 *  globalThis, then restores whatever was there before. */
function withBrowser(
  storage: FakeStorage,
  matches: boolean,
  fn: (calls: { mediaQueries: string[] }) => void,
): void {
  const g = globalThis as Record<string, unknown>;
  const hadLS = 'localStorage' in g;
  const prevLS = g.localStorage;
  const hadW = 'window' in g;
  const prevW = g.window;
  const mediaQueries: string[] = [];
  g.localStorage = storage;
  g.window = {
    matchMedia: (query: string) => {
      mediaQueries.push(query);
      return { matches };
    },
  };
  try {
    fn({ mediaQueries });
  } finally {
    if (hadLS) g.localStorage = prevLS;
    else delete g.localStorage;
    if (hadW) g.window = prevW;
    else delete g.window;
  }
}

test('first visit with nothing stored follows the OS prefers-reduced-motion query', () => {
  withBrowser(memoryStorage(), true, ({ mediaQueries }) => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.reducedMotion, true);
    assert.deepEqual(mediaQueries, ['(prefers-reduced-motion: reduce)']);
  });
  withBrowser(memoryStorage(), false, ({ mediaQueries }) => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.reducedMotion, false);
    assert.deepEqual(mediaQueries, ['(prefers-reduced-motion: reduce)']);
  });
});

test('a stored true/false wins over the OS setting without consulting it', () => {
  withBrowser(memoryStorage({ [REDUCED_MOTION_KEY]: 'true' }), false, ({ mediaQueries }) => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.reducedMotion, true);
    assert.deepEqual(mediaQueries, []);
  });
  withBrowser(memoryStorage({ [REDUCED_MOTION_KEY]: 'false' }), true, ({ mediaQueries }) => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.reducedMotion, false);
    assert.deepEqual(mediaQueries, []);
  });
});

test('setReducedMotion persists the new value under the right key', () => {
  const storage = memoryStorage();
  withBrowser(storage, false, () => {
    const prefs = new PlayerPreferences();
    prefs.setReducedMotion(true);
    assert.equal(prefs.reducedMotion, true);
    assert.equal(storage.getItem(REDUCED_MOTION_KEY), 'true');
  });
});

test('blocked storage falls back to the OS query instead of failing the boot', () => {
  withBrowser(throwingStorage(), true, ({ mediaQueries }) => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.reducedMotion, true);
    assert.deepEqual(mediaQueries, ['(prefers-reduced-motion: reduce)']);
  });
});

test('blocked storage keeps an in-memory reduced-motion choice', () => {
  withBrowser(throwingStorage(), false, () => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.reducedMotion, false);
    // Must not throw, and the in-memory value still flips.
    prefs.setReducedMotion(true);
    assert.equal(prefs.reducedMotion, true);
    prefs.setReducedMotion(false);
    assert.equal(prefs.reducedMotion, false);
  });
});

test('setBinding updates the right slot and persists both bindings', () => {
  const storage = memoryStorage();
  withBrowser(storage, false, () => {
    const prefs = new PlayerPreferences();
    const customP1: KeyBinding = { ...DEFAULT_P1_BINDING, attack: 'KeyZ' };
    prefs.setBinding(0, customP1);
    assert.equal(prefs.bindings.p1.attack, 'KeyZ');
    assert.deepEqual(prefs.bindings.p2, DEFAULT_P2_BINDING);
    const saved = JSON.parse(storage.getItem(BINDINGS_KEY) as string);
    assert.deepEqual(saved.p1, customP1);
    assert.deepEqual(saved.p2, DEFAULT_P2_BINDING);

    const customP2: KeyBinding = { ...DEFAULT_P2_BINDING, jump: 'Numpad0' };
    prefs.setBinding(1, customP2);
    assert.equal(prefs.bindings.p2.jump, 'Numpad0');
    assert.equal(prefs.bindings.p1.attack, 'KeyZ');
    const saved2 = JSON.parse(storage.getItem(BINDINGS_KEY) as string);
    assert.deepEqual(saved2.p1, customP1);
    assert.deepEqual(saved2.p2, customP2);
  });
});

test('saved bindings are loaded instead of the defaults', () => {
  const customP1: KeyBinding = { ...DEFAULT_P1_BINDING, jump: 'Enter' };
  const storage = memoryStorage({
    [BINDINGS_KEY]: JSON.stringify({ p1: customP1, p2: DEFAULT_P2_BINDING }),
  });
  withBrowser(storage, false, () => {
    const prefs = new PlayerPreferences();
    assert.deepEqual(prefs.bindings.p1, customP1);
    assert.deepEqual(prefs.bindings.p2, DEFAULT_P2_BINDING);
  });
});

test('controllerVibration defaults to true and persists across reloads', () => {
  const storage = memoryStorage();
  withBrowser(storage, false, () => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.controllerVibration, true);

    prefs.setControllerVibration(false);
    assert.equal(prefs.controllerVibration, false);
    assert.equal(storage.getItem(CONTROLLER_VIBRATION_KEY), 'false');
  });

  withBrowser(storage, false, () => {
    const reloaded = new PlayerPreferences();
    assert.equal(reloaded.controllerVibration, false);
  });
});

test('blocked storage falls back to controllerVibration on by default', () => {
  withBrowser(throwingStorage(), false, () => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.controllerVibration, true);
    prefs.setControllerVibration(false);
    assert.equal(prefs.controllerVibration, false);
  });
});

test('phoneVibration defaults to true and persists across reloads', () => {
  const storage = memoryStorage();
  withBrowser(storage, false, () => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.phoneVibration, true);

    prefs.setPhoneVibration(false);
    assert.equal(prefs.phoneVibration, false);
    assert.equal(storage.getItem(PHONE_VIBRATION_KEY), 'false');
  });

  withBrowser(storage, false, () => {
    const reloaded = new PlayerPreferences();
    assert.equal(reloaded.phoneVibration, false);
  });
});

test('menuMusic defaults to true and persists across reloads (#441)', () => {
  const storage = memoryStorage();
  withBrowser(storage, false, () => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.menuMusic, true);

    prefs.setMenuMusic(false);
    assert.equal(prefs.menuMusic, false);
    assert.equal(storage.getItem(MENU_MUSIC_KEY), 'false');
  });

  withBrowser(storage, false, () => {
    const reloaded = new PlayerPreferences();
    assert.equal(reloaded.menuMusic, false);
  });
});

test('blocked storage falls back to menuMusic on by default (#441)', () => {
  withBrowser(throwingStorage(), false, () => {
    const prefs = new PlayerPreferences();
    assert.equal(prefs.menuMusic, true);
    prefs.setMenuMusic(false);
    assert.equal(prefs.menuMusic, false);
  });
});
