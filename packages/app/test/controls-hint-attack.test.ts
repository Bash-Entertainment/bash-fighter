import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BUTTON_ATTACK, BUTTON_JUMP, BUTTON_SPECIAL, makeInputFrame } from '@bash-fighter/sim';
import { buildLocalBots, hasHumanAttackPress } from '../src/local-crowd-bots.ts';

// Real newcomers moved for 25-30s and never attacked: the hint vanished on
// the first key of any kind. Only an actual attack may dismiss it now.
const hint = readFileSync(new URL('../src/ui/controls-hint.ts', import.meta.url), 'utf8');
const keycaps = readFileSync(new URL('../src/ui/binding-keycaps.ts', import.meta.url), 'utf8');
const net = readFileSync(new URL('../src/net-match.ts', import.meta.url), 'utf8');
const localMatch = readFileSync(new URL('../src/match.ts', import.meta.url), 'utf8');

test('controls hint: movement points at attack, only the attack event acknowledges', () => {
  assert.match(hint, /onInput = \(\): void => this\.noteMovement\(\)/);
  assert.match(hint, /onAttack = \(\): void => this\.acknowledge\(\)/);
  assert.match(hint, /addEventListener\(LOCAL_ATTACK_EVENT, this\.onAttack\)/);
  assert.match(keycaps, /Now press \$\{attack\} to attack/);
  assert.match(hint, /Now tap Attack to hit/);
});

test('net match: announces the local seat\'s first attack or special press', () => {
  assert.match(net, /local\.buttons & \(BUTTON_ATTACK \| BUTTON_SPECIAL\)\) !== 0[\s\S]{0,120}dispatchEvent\(new Event\(LOCAL_ATTACK_EVENT\)\)/);
});

test('local match: announces LOCAL_ATTACK_EVENT once from computed tick inputs without re-polling', () => {
  const tickBody = localMatch.slice(localMatch.indexOf('private tick(): void'));
  assert.equal(tickBody.match(/this\.input\.poll\(\)/g)?.length, 1);
  assert.match(
    tickBody,
    /!this\.attackAnnounced && hasHumanAttackPress\(inputs, this\.bots\)[\s\S]{0,140}this\.attackAnnounced = true;[\s\S]{0,120}dispatchEvent\(new Event\(LOCAL_ATTACK_EVENT\)\)/,
  );
});

test('hasHumanAttackPress: detects P1 or P2 attack/special and ignores bots or non-attack inputs', () => {
  const twoHumanBots = buildLocalBots(1, 2, 2);
  assert.equal(
    hasHumanAttackPress([makeInputFrame(BUTTON_JUMP, 1, 0), makeInputFrame(0, 0, 0)], twoHumanBots),
    false,
  );
  assert.equal(
    hasHumanAttackPress([makeInputFrame(BUTTON_ATTACK, 0, 0), makeInputFrame(0, 0, 0)], twoHumanBots),
    true,
  );
  assert.equal(
    hasHumanAttackPress([makeInputFrame(0, 0, 0), makeInputFrame(BUTTON_SPECIAL, 0, 0)], twoHumanBots),
    true,
  );

  // Bot-only slots must not count as a human attack.
  const oneHumanBots = buildLocalBots(1, 2, 1);
  assert.equal(
    hasHumanAttackPress([makeInputFrame(0, 0, 0), makeInputFrame(BUTTON_ATTACK, 0, 0)], oneHumanBots),
    false,
  );
  const attractBots = buildLocalBots(1, 2, 0);
  assert.equal(
    hasHumanAttackPress([makeInputFrame(BUTTON_ATTACK, 0, 0), makeInputFrame(BUTTON_SPECIAL, 0, 0)], attractBots),
    false,
  );
});
