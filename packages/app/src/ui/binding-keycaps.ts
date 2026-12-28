// The "Play locally" setup card lists each player's keys as keycaps, with
// the same labels as the Controls panel, so "/" is not spelled "Slash".
import type { KeyBinding } from '@bash-fighter/input';
import { codeLabel } from './settings-panel.ts';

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
