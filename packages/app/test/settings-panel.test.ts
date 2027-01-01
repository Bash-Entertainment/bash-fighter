// Regression tests for issue #15: SettingsPanel.handleCapture has a
// deliberate, non-obvious rule with no coverage -- when a player rebinds
// an action to a key already used by another action *for the same
// player*, the old field is silently cleared ("swapped off"). This also
// covers the adjacent Escape-cancels-capture behaviour.
//
// No jsdom in this repo (npm registry access is blocked for agents --
// see "Sim Core Implementation Notes" on the wiki), so this builds the
// small slice of DOM SettingsPanel actually needs: element creation,
// className/classList, a tiny innerHTML parser for the panel's fixed
// template, querySelector(single class selector), and real Node
// EventTarget/Event for addEventListener/dispatchEvent -- following the
// hand-rolled-fake-DOM pattern in touch-controls.test.ts, extended with
// an innerHTML parser since SettingsPanel builds its shell that way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_P1_BINDING, DEFAULT_P2_BINDING, cloneBinding } from '@bash-fighter/input';

import { FakeElement, installFakeDom } from './helpers/fake-panel-dom.ts';

async function withPanel(
  fn: (ctx: {
    panel: import('../src/ui/settings-panel.ts').SettingsPanel;
    parent: FakeElement;
    calls: {
      binding: Array<[0 | 1, unknown]>;
      reducedMotion: boolean[];
      controllerVibration: boolean[];
      phoneVibration: boolean[];
      volume: number[];
      menuMusic: boolean[];
    };
    fireKeydown: (code: string) => void;
    clickKeyButton: (slot: 0 | 1, fieldIndex: number) => void;
  }) => void,
  options: { isTouchDevice?: () => boolean } = {},
): Promise<void> {
  const dom = installFakeDom();
  try {
    const { SettingsPanel } = await import('../src/ui/settings-panel.ts');
    const parent = new FakeElement('div');
    const calls: {
      binding: Array<[0 | 1, unknown]>;
      reducedMotion: boolean[];
      controllerVibration: boolean[];
      phoneVibration: boolean[];
      volume: number[];
      menuMusic: boolean[];
    } = {
      binding: [],
      reducedMotion: [],
      controllerVibration: [],
      phoneVibration: [],
      volume: [],
      menuMusic: [],
    };
    const panel = new SettingsPanel(
      parent as unknown as HTMLElement,
      {
        p1: cloneBinding(DEFAULT_P1_BINDING),
        p2: cloneBinding(DEFAULT_P2_BINDING),
        reducedMotion: false,
        controllerVibration: true,
        phoneVibration: true,
        isTouchDevice: options.isTouchDevice ?? (() => true),
        volume: 1,
        menuMusic: true,
      },
      {
        onBindingChange: (slot, binding) => calls.binding.push([slot, binding]),
        onReducedMotionChange: (reduced) => calls.reducedMotion.push(reduced),
        onControllerVibrationChange: (enabled) => calls.controllerVibration.push(enabled),
        onPhoneVibrationChange: (enabled) => calls.phoneVibration.push(enabled),
        onVolumeChange: (volume) => calls.volume.push(volume),
        onMenuMusicChange: (enabled) => calls.menuMusic.push(enabled),
      },
    );
    const fireKeydown = (code: string): void => {
      (globalThis.window as EventTarget).dispatchEvent(Object.assign(new Event('keydown'), { code }));
    };
    // Rows are rendered in BINDING_FIELDS order inside each player's group;
    // find the slot's group by index (0 = P1, 1 = P2) and click the
    // fieldIndex'th key button in it to start a capture, mirroring what a
    // real click on that row's rebind button does.
    const clickKeyButton = (slot: 0 | 1, fieldIndex: number): void => {
      const listEl = (panel as unknown as { listEl: FakeElement }).listEl;
      const group = listEl.children[slot]!;
      const row = group.children[fieldIndex + 1]!; // [0] is the group title
      const button = row.children[1]!; // [0] label, [1] key button
      button.dispatchEvent(new Event('click'));
    };
    fn({ panel, parent, calls, fireKeydown, clickKeyButton });
  } finally {
    dom.restore();
  }
}

test('rebinding to a key already used by another action for the same player swaps it off', async () => {
  await withPanel(({ clickKeyButton, fireKeydown, panel }) => {
    // P1 field index 1 is 'right' (KeyD by default). Rebind it to 'KeyA',
    // which P1's 'left' already holds.
    clickKeyButton(0, 1);
    fireKeydown('KeyA');
    const p1 = panel.current().p1;
    assert.equal(p1.right, 'KeyA', 'the field being captured should take the new key');
    assert.equal(p1.left, '', 'the other field that held that key for the same player should be cleared');
    const notice = (panel.root as unknown as FakeElement).querySelector('.settings-unbound-notice')!;
    assert.match(notice.textContent, /is now unbound\. Pick a new key/);
    assert.doesNotMatch(notice.textContent, / -- /);
  });
});

test('the same key can be bound for different players without either being cleared, and warns until resolved (#442)', async () => {
  await withPanel(({ clickKeyButton, fireKeydown, panel }) => {
    const root = panel.root as unknown as FakeElement;
    const notice = root.querySelector('.settings-unbound-notice')!;

    // P2's 'jump' is 'Slash' by default; P1's 'jump' is 'Space'. Rebind
    // P1's jump to P2's key -- keep P2's binding, and show which player
    // and action already uses it.
    clickKeyButton(0, 4); // fieldIndex 4 = 'jump' in BINDING_FIELDS order
    fireKeydown('Slash');
    let { p1, p2 } = panel.current();
    assert.equal(p1.jump, 'Slash');
    assert.equal(p2.jump, 'Slash', 'P2 binding must be unaffected by a P1 rebind using the same key');
    assert.equal(notice.classList.contains('hidden'), false);
    assert.match(notice.textContent, /Player 2 also uses \/ for Jump/);

    // Choosing a non-clashing key next clears the warning.
    clickKeyButton(0, 4);
    fireKeydown('KeyB');
    ({ p1, p2 } = panel.current());
    assert.equal(p1.jump, 'KeyB');
    assert.equal(notice.classList.contains('hidden'), true, 'non-clashing key clears the notice');

    // Reverse direction: P2 picks a key P1 uses ('KeyF' = P1's Attack).
    clickKeyButton(1, 5); // fieldIndex 5 = 'attack'
    fireKeydown('KeyF');
    ({ p1, p2 } = panel.current());
    assert.equal(p2.attack, 'KeyF');
    assert.equal(p1.attack, 'KeyF', 'P1 binding must be unaffected by a P2 rebind using the same key');
    assert.equal(notice.classList.contains('hidden'), false);
    assert.match(notice.textContent, /Player 1 also uses F for Attack/);
  });
});

test('Escape during a capture cancels it and leaves both bindings unchanged', async () => {
  await withPanel(({ clickKeyButton, fireKeydown, panel }) => {
    const before = panel.current();
    clickKeyButton(0, 1);
    fireKeydown('Escape');
    const after = panel.current();
    assert.deepEqual(after.p1, before.p1);
    assert.deepEqual(after.p2, before.p2);
  });
});

test('Reset all settings restores reduced motion and volume, not just key bindings', async () => {
  // Regression for the "Reset to defaults" button previously only
  // resetting key bindings while silently leaving the Accessibility
  // and Audio groups untouched -- see settings-panel.ts resetToDefaults.
  await withPanel(({ clickKeyButton, fireKeydown, panel, calls }) => {
    // Rebind something so we can confirm bindings also still get reset.
    clickKeyButton(0, 1);
    fireKeydown('KeyZ');
    assert.equal(panel.current().p1.right, 'KeyZ');

    // Flip reduced-motion and volume away from their defaults directly
    // on the fake checkbox/slider elements, mirroring what a user
    // interacting with the panel would do, then dispatch the events
    // SettingsPanel listens for.
    const root = panel.root as unknown as FakeElement;
    const reducedMotionCheckbox = root.querySelector('.settings-reduced-motion-checkbox')!;
    reducedMotionCheckbox.checked = true;
    reducedMotionCheckbox.dispatchEvent(new Event('change'));
    const vibrationCheckbox = root.querySelector('.settings-controller-vibration-checkbox')!;
    assert.equal(vibrationCheckbox.checked, true, 'controller vibration defaults to on');
    vibrationCheckbox.checked = false;
    vibrationCheckbox.dispatchEvent(new Event('change'));
    const phoneVibrationCheckbox = root.querySelector('.settings-phone-vibration-checkbox')!;
    assert.equal(phoneVibrationCheckbox.checked, true, 'phone vibration defaults to on');
    phoneVibrationCheckbox.checked = false;
    phoneVibrationCheckbox.dispatchEvent(new Event('change'));
    const volumeSlider = root.querySelector('.settings-volume-slider')!;
    volumeSlider.value = '40';
    volumeSlider.dispatchEvent(new Event('input'));
    const menuMusicCheckbox = root.querySelector('.settings-menu-music-checkbox')!;
    assert.equal(menuMusicCheckbox.checked, true, 'menu music defaults to on');
    menuMusicCheckbox.checked = false;
    menuMusicCheckbox.dispatchEvent(new Event('change'));
    assert.deepEqual(calls.reducedMotion, [true]);
    assert.deepEqual(calls.controllerVibration, [false]);
    assert.deepEqual(calls.phoneVibration, [false]);
    assert.deepEqual(calls.volume, [0.4]);
    assert.deepEqual(calls.menuMusic, [false]);

    const resetBtn = root.querySelector('.settings-reset-btn')!;
    resetBtn.dispatchEvent(new Event('click'));

    assert.equal(panel.current().p1.right, 'KeyD', 'bindings should be back to default');
    assert.equal(calls.reducedMotion.at(-1), false, 'reset should turn reduced motion back off');
    assert.equal(calls.controllerVibration.at(-1), true, 'reset should turn controller vibration back on');
    assert.equal(calls.phoneVibration.at(-1), true, 'reset should turn phone vibration back on');
    assert.equal(calls.volume.at(-1), 1, 'reset should restore full volume');
    assert.equal(calls.menuMusic.at(-1), true, 'reset should turn menu music back on');
    assert.equal(reducedMotionCheckbox.checked, false, 'checkbox UI should reflect the reset');
    assert.equal(vibrationCheckbox.checked, true, 'vibration checkbox UI should reflect the reset');
    assert.equal(phoneVibrationCheckbox.checked, true, 'phone vibration checkbox UI should reflect the reset');
    assert.equal(volumeSlider.value, '100', 'slider UI should reflect the reset');
    assert.equal(menuMusicCheckbox.checked, true, 'menu music checkbox UI should reflect the reset');
  });
});

test('Escape closes an open panel, but cancels a rebind capture instead when one is in flight', async () => {
  await withPanel(({ panel, clickKeyButton, fireKeydown }) => {
    panel.show();
    assert.equal(panel.isOpen, true, 'show() should open the panel');

    // With a capture in flight Escape means "cancel this rebind" -- the
    // panel must stay open so the player can pick a different key.
    clickKeyButton(0, 1);
    fireKeydown('Escape');
    assert.equal(panel.isOpen, true, 'Escape during a capture should not close the panel');
    assert.equal(panel.current().p1.right, 'KeyD', 'the cancelled rebind should leave the binding alone');

    // With no capture, Escape dismisses. Before this existed, a player who
    // scrolled down inside the panel had no reachable way out of it.
    fireKeydown('Escape');
    assert.equal(panel.isOpen, false, 'Escape with no capture in flight should close the panel');

    // Closed panels must not keep listening, or Escape elsewhere in the
    // app would keep re-running hide().
    fireKeydown('Escape');
    assert.equal(panel.isOpen, false);
  });
});

test('Phone vibration checkbox is only shown on touch devices', async () => {
  let touch = false;
  await withPanel(
    ({ panel }) => {
      const root = panel.root as unknown as FakeElement;
      const phoneRow = root.querySelector('.settings-phone-vibration-row')!;
      assert.equal(phoneRow.classList.contains('hidden'), true, 'hidden on non-touch desktop');

      touch = true;
      panel.show();
      assert.equal(phoneRow.classList.contains('hidden'), false, 'shown once touch capability is active');
    },
    { isTouchDevice: () => touch },
  );
});

test('key buttons expose player, action, and key state via aria-label (#504)', async () => {
  await withPanel(({ clickKeyButton, fireKeydown, panel }) => {
    const listEl = (panel as unknown as { listEl: FakeElement }).listEl;
    const keyButton = (slot: 0 | 1, fieldIndex: number): FakeElement =>
      listEl.children[slot]!.children[fieldIndex + 1]!.children[1]!;

    // Before capture: Player 1 & Player 2 buttons include player, action, and current key.
    assert.equal(keyButton(0, 0).getAttribute('aria-label'), 'Player 1, Move left: A');
    assert.equal(keyButton(0, 1).getAttribute('aria-label'), 'Player 1, Move right: D');
    assert.equal(keyButton(0, 4).getAttribute('aria-label'), 'Player 1, Jump: Space');
    assert.equal(keyButton(1, 0).getAttribute('aria-label'), 'Player 2, Move left: ←');

    // During capture: announces waiting for a key press.
    clickKeyButton(0, 1);
    assert.equal(keyButton(0, 1).getAttribute('aria-label'), 'Player 1, Move right: press a key');

    // Rebind Move right to KeyA: announces the new key and marks swapped-off Move left as unbound.
    fireKeydown('KeyA');
    assert.equal(keyButton(0, 1).getAttribute('aria-label'), 'Player 1, Move right: A');
    assert.equal(keyButton(0, 0).getAttribute('aria-label'), 'Player 1, Move left: unbound');
    assert.equal(keyButton(0, 0).textContent, '—');

    // Rebind Move left to KeyQ: updates back to the newly bound key.
    clickKeyButton(0, 0);
    fireKeydown('KeyQ');
    assert.equal(keyButton(0, 0).getAttribute('aria-label'), 'Player 1, Move left: Q');
  });
});
