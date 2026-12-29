// The "Play locally" setup card lists each player's keys as keycaps, with
// the same labels as the Controls panel, so "/" is not spelled "Slash".
import type { KeyBinding } from '@bash-fighter/input';
import { codeLabel } from './settings-panel.ts';

export interface KeyHintTexts {
  chips: Array<{ key: string; action: string }>;
  waitingHint: string;
  controlsText: string;
  controlsUrgent: string;
  controlsAttackNext: string;
}

function keyOrDash(code: string): string {
  return code ? codeLabel(code) : '—';
}

/** Builds all player-facing keyboard hint strings from player 1's active
 *  KeyBinding so the start screen, waiting room, and in-match controls hint
 *  follow rebound keys cleanly (#384). */
export function formatKeyHints(b: KeyBinding): KeyHintTexts {
  const move = `${keyOrDash(b.left)}/${keyOrDash(b.right)}`;
  const jump = keyOrDash(b.jump);
  const attack = keyOrDash(b.attack);
  const special = keyOrDash(b.special);
  const shield = keyOrDash(b.shield);
  return {
    chips: [
      { key: move, action: 'move' },
      { key: jump, action: 'jump' },
      { key: attack, action: 'attack' },
      { key: special, action: 'special' },
      { key: shield, action: 'shield' },
    ],
    waitingHint: `Move with ${move}, jump with ${jump}, attack with ${attack}, special with ${special}, shield with ${shield}. Press M any time for the full move list.`,
    controlsText: `${move} move · ${jump} jump · ${attack} attack · ${special} special · ${shield} shield`,
    controlsUrgent: `You are in the match. ${move} to move, ${jump} to jump, ${attack} to attack`,
    controlsAttackNext: `Now press ${attack} to attack`,
  };
}

export function renderHeroControlChips(container: HTMLElement, binding: KeyBinding): void {
  const { chips } = formatKeyHints(binding);
  const nodes = chips.map(({ key, action }) => {
    const span = document.createElement('span');
    const bold = document.createElement('b');
    bold.textContent = key;
    span.appendChild(bold);
    span.appendChild(document.createTextNode(` ${action}`));
    return span;
  });
  if (typeof container.replaceChildren === 'function') {
    container.replaceChildren(...nodes);
  } else {
    container.textContent = '';
    for (const node of nodes) container.appendChild(node);
  }
}

export interface BindingRow {
  action: string;
  keys: string[];
}

export function bindingRows(b: KeyBinding): BindingRow[] {
  return [
    { action: 'Move', keys: [b.left, b.right, b.up, b.down].map(codeLabel) },
    { action: 'Jump', keys: [codeLabel(b.jump)] },
    { action: 'Attack', keys: [codeLabel(b.attack)] },
    { action: 'Special', keys: [codeLabel(b.special)] },
    { action: 'Shield', keys: [codeLabel(b.shield)] },
  ];
}

export function renderBindingRows(container: HTMLElement, binding: KeyBinding): void {
  container.replaceChildren(
    ...bindingRows(binding).flatMap(({ action, keys }) => {
      const label = document.createElement('span');
      label.textContent = action;
      const caps = document.createElement('span');
      caps.className = 'binding-keys';
      caps.append(
        ...keys.map((key) => {
          const cap = document.createElement('kbd');
          cap.textContent = key;
          return cap;
        }),
      );
      return [label, caps];
    }),
  );
}
