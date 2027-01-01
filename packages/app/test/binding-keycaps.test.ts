import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_P1_BINDING, DEFAULT_P2_BINDING } from '@bash-fighter/input';
import { bindingRows } from '../src/ui/binding-keycaps.ts';

const keysOf = (rows: ReturnType<typeof bindingRows>) => Object.fromEntries(rows.map((r) => [r.action, r.keys.join(' ')]));

test('the local setup shows the symbols printed on the keys, not key code names', () => {
  assert.deepEqual(keysOf(bindingRows(DEFAULT_P2_BINDING)), {
    Move: '← → ↑ ↓', Jump: '/', Attack: ',', Special: '.', Shield: 'R Shift',
  });
});

test('the local setup follows a changed key', () => {
  assert.equal(keysOf(bindingRows({ ...DEFAULT_P1_BINDING, attack: 'KeyQ' })).Attack, 'Q');
});

test('an unbound action shows a dash in the keycaps and the shared key label (#478)', async () => {
  const { codeLabel } = await import('../src/ui/settings-panel.ts');
  assert.equal(codeLabel(''), '—');
  assert.equal(codeLabel('KeyF'), 'F');
  const rows = keysOf(bindingRows({ ...DEFAULT_P1_BINDING, attack: '' }));
  assert.equal(rows.Attack, '—');
  assert.equal(rows.Special, 'G');
});
