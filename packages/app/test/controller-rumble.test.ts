// Unit tests for controller rumble (#308): verifies direct playControllerRumble
// behavior and EffectsAudioBridge.consume routing with a fake pad covering hit
// landed, hit taken, knocked out, other fighters' hits, missing actuator,
// disabled setting, and non-gamepad input source.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixed as fx, FighterStateId, type FighterSnapshot } from '@bash-fighter/sim';
import type { AudioManager } from '@bash-fighter/audio';
import type { InputSourceKind } from '@bash-fighter/input';
import {
  playControllerRumble,
  type RumbleGamepad,
  type RumbleParams,
} from '../src/controller-rumble.ts';
import { EffectsAudioBridge } from '../src/effects-audio.ts';
import type { EffectEvent } from '../src/effects-events.ts';

interface RecordedRumble {
  type: string;
  params: RumbleParams;
}

function createFakePad(mode: 'ok' | 'reject' | 'throw' = 'ok'): {
  pad: RumbleGamepad;
  calls: RecordedRumble[];
} {
  const calls: RecordedRumble[] = [];
  const pad: RumbleGamepad = {
    connected: true,
    vibrationActuator: {
      playEffect(type, params) {
        calls.push({ type, params });
        if (mode === 'reject') return Promise.reject(new Error('not supported'));
        if (mode === 'throw') throw new Error('actuator disconnected');
        return Promise.resolve('complete');
      },
    },
  };
  return { pad, calls };
}

function createNoopAudio(): AudioManager {
  return {
    playHit() {},
    playElimination() {},
    playKnockout() {},
    playItemSpawn() {},
    playItemPickup() {},
    playItemUse() {},
    playJump() {},
    playFinalTwo() {},
    playVictory() {},
  } as unknown as AudioManager;
}

function baseFighter(): FighterSnapshot {
  return {
    posX: fx.fromFloat(0),
    posY: fx.fromFloat(0),
    velX: fx.fromFloat(0),
    velY: fx.fromFloat(0),
    state: FighterStateId.IDLE,
    facing: 1,
    grounded: true,
    moveId: -1,
    moveFrame: 0,
    hitstopTicks: 0,
    percent: fx.fromFloat(0),
    stocks: 3,
    shieldHealth: fx.fromFloat(100),
    shieldStun: 0,
    hitstun: 0,
    koCount: 0,
    deathCount: 0,
    invulnTicks: 0,
    eliminated: false,
    eliminatedTick: -1,
    placement: 0,
    jumpsUsed: 0,
    inRingDanger: false,
    lastAttacker: -1,
  };
}

function createBridgeWithPad(
  localFighterIndex: number,
  state: { enabled: boolean; inputSource: InputSourceKind; gamepadIndex: number | null },
  pads: Array<RumbleGamepad | null>,
): EffectsAudioBridge {
  return createTwoSlotBridge([{ slot: localFighterIndex, state }], pads, localFighterIndex);
}

interface SlotRumbleState {
  slot: number;
  state: { enabled: boolean; inputSource: InputSourceKind; gamepadIndex: number | null };
}

function createTwoSlotBridge(
  slots: SlotRumbleState[],
  pads: Array<RumbleGamepad | null>,
  localFighterIndex = 0,
): EffectsAudioBridge {
  const bridge = new EffectsAudioBridge(createNoopAudio(), {
    isEnabled: () => slots.some((s) => s.state.enabled),
    localSlots: () =>
      slots.map((s) => ({
        fighterIndex: s.slot,
        getInputSource: () => s.state.inputSource,
        getGamepadIndex: () => s.state.gamepadIndex,
      })),
    getGamepads: () => pads,
  });
  bridge.setContext([], localFighterIndex);
  return bridge;
}

test('controller rumble: hit landed gives a light short pulse, hit taken is stronger, knockout is strongest', () => {
  const { pad, calls } = createFakePad();
  const bridge = createBridgeWithPad(
    0,
    { enabled: true, inputSource: 'gamepad', gamepadIndex: 0 },
    [pad],
  );
  const fighters = [baseFighter(), baseFighter(), baseFighter()];

  const events: EffectEvent[] = [
    { type: 'hit', fighterIndex: 1, strength: 0.6, strong: false, medium: true, damage: 12, dirX: 1, dirY: 0, attackerIndex: 0 },
    { type: 'hit', fighterIndex: 0, strength: 0.6, strong: false, medium: true, damage: 12, dirX: -1, dirY: 0, attackerIndex: 2 },
    { type: 'eliminated', fighterIndex: 0, worldX: -200, worldY: 10 },
  ];
  bridge.consume(events, fighters);

  assert.equal(calls.length, 3);
  assert.equal(calls[0]!.type, 'dual-rumble');
  assert.equal(calls[1]!.type, 'dual-rumble');
  assert.equal(calls[2]!.type, 'dual-rumble');

  const landed = calls[0]!.params;
  const taken = calls[1]!.params;
  const ko = calls[2]!.params;

  assert.ok(landed.weakMagnitude > 0 && landed.strongMagnitude > 0 && landed.duration > 0);
  assert.ok(taken.weakMagnitude > landed.weakMagnitude, 'taken weakMagnitude should exceed landed');
  assert.ok(taken.strongMagnitude > landed.strongMagnitude, 'taken strongMagnitude should exceed landed');
  assert.ok(taken.duration > landed.duration, 'taken duration should exceed landed');
  assert.ok(ko.weakMagnitude >= taken.weakMagnitude && ko.weakMagnitude === 1, 'knockout should use max weakMagnitude');
  assert.ok(ko.strongMagnitude >= taken.strongMagnitude && ko.strongMagnitude === 1, 'knockout should use max strongMagnitude');
  assert.ok(ko.duration > taken.duration, 'knockout duration should exceed taken');
});

test("controller rumble: someone else's hit and someone else's KO stay silent", () => {
  const { pad, calls } = createFakePad();
  const bridge = createBridgeWithPad(
    0,
    { enabled: true, inputSource: 'gamepad', gamepadIndex: 0 },
    [pad],
  );
  const fighters = [baseFighter(), baseFighter(), baseFighter()];

  bridge.consume(
    [
      { type: 'hit', fighterIndex: 2, strength: 0.9, strong: true, medium: false, damage: 22, dirX: 1, dirY: 0, attackerIndex: 1 },
      { type: 'eliminated', fighterIndex: 1, worldX: 200, worldY: 0 },
    ],
    fighters,
  );

  assert.deepEqual(calls, []);
});

test('controller rumble: stays silent when setting is off or keyboard/touch is in use', () => {
  const { pad, calls } = createFakePad();
  const state: { enabled: boolean; inputSource: InputSourceKind; gamepadIndex: number | null } = {
    enabled: false,
    inputSource: 'gamepad',
    gamepadIndex: 0,
  };
  const bridge = createBridgeWithPad(0, state, [pad]);
  const fighters = [baseFighter(), baseFighter()];
  const hitTaken: EffectEvent = {
    type: 'hit',
    fighterIndex: 0,
    strength: 0.8,
    strong: true,
    medium: false,
    damage: 20,
    dirX: -1,
    dirY: 0,
    attackerIndex: 1,
  };

  // Setting off -> silent.
  bridge.consume([hitTaken], fighters);
  assert.deepEqual(calls, []);

  // Re-enabled, but keyboard or touch owns the slot -> desk pad stays silent.
  state.enabled = true;
  state.inputSource = 'keyboard';
  bridge.consume([hitTaken], fighters);
  assert.deepEqual(calls, []);

  state.inputSource = 'touch';
  bridge.consume([hitTaken], fighters);
  assert.deepEqual(calls, []);

  // Only when gamepad is actually the active source does it rumble.
  state.inputSource = 'gamepad';
  bridge.consume([hitTaken], fighters);
  assert.equal(calls.length, 1);
});

test('controller rumble: no actuator, missing/disconnected pad, or rejected playEffect does not throw', () => {
  const noActuatorPad: RumbleGamepad = { connected: true };
  const nullActuatorPad: RumbleGamepad = { connected: true, vibrationActuator: null };
  const disconnectedPad = createFakePad('ok');
  disconnectedPad.pad.connected = false;
  const throwingPad = createFakePad('throw').pad;
  const rejectingPad = createFakePad('reject').pad;

  for (const pad of [noActuatorPad, nullActuatorPad, disconnectedPad.pad, throwingPad, rejectingPad, null]) {
    assert.doesNotThrow(() => {
      playControllerRumble(
        'taken',
        { enabled: true, inputSource: 'gamepad', gamepadIndex: 0, getGamepads: () => [pad] },
        0.7,
        false,
      );
    });
  }
  assert.deepEqual(disconnectedPad.calls, []);
});

test('controller rumble: two local players each rumble only their own pad (#386)', () => {
  const pad1 = createFakePad();
  const pad2 = createFakePad();
  const slot1: SlotRumbleState = { slot: 0, state: { enabled: true, inputSource: 'gamepad', gamepadIndex: 0 } };
  const slot2: SlotRumbleState = { slot: 1, state: { enabled: true, inputSource: 'gamepad', gamepadIndex: 1 } };
  const bridge = createTwoSlotBridge([slot1, slot2], [pad1.pad, pad2.pad]);
  const fighters = [baseFighter(), baseFighter(), baseFighter()];

  // Player 2 is hit by a bot: only pad 2 vibrates.
  bridge.consume(
    [{ type: 'hit', fighterIndex: 1, strength: 0.6, strong: false, medium: true, damage: 12, dirX: 1, dirY: 0, attackerIndex: 2 }],
    fighters,
  );
  assert.equal(pad1.calls.length, 0);
  assert.equal(pad2.calls.length, 1);

  // Player 1 is hit: only pad 1 vibrates.
  pad2.calls.length = 0;
  bridge.consume(
    [{ type: 'hit', fighterIndex: 0, strength: 0.6, strong: false, medium: true, damage: 12, dirX: -1, dirY: 0, attackerIndex: 2 }],
    fighters,
  );
  assert.equal(pad1.calls.length, 1);
  assert.equal(pad2.calls.length, 0);

  // Player 1 hits player 2: pad 1 rumbles for landed, pad 2 for taken.
  pad1.calls.length = 0;
  bridge.consume(
    [{ type: 'hit', fighterIndex: 1, strength: 0.6, strong: false, medium: true, damage: 12, dirX: 1, dirY: 0, attackerIndex: 0 }],
    fighters,
  );
  assert.equal(pad1.calls.length, 1);
  assert.equal(pad2.calls.length, 1);

  // Controller vibration setting off silences both.
  pad1.calls.length = 0;
  pad2.calls.length = 0;
  slot1.state.enabled = false;
  slot2.state.enabled = false;
  bridge.consume(
    [
      { type: 'hit', fighterIndex: 0, strength: 0.6, strong: false, medium: true, damage: 12, dirX: -1, dirY: 0, attackerIndex: 2 },
      { type: 'hit', fighterIndex: 1, strength: 0.6, strong: false, medium: true, damage: 12, dirX: 1, dirY: 0, attackerIndex: 2 },
    ],
    fighters,
  );
  assert.equal(pad1.calls.length, 0);
  assert.equal(pad2.calls.length, 0);
});

test('controller rumble: no human players means no vibration (#386)', () => {
  const pad = createFakePad();
  const bridge = createTwoSlotBridge([], [pad.pad]);
  bridge.consume(
    [
      { type: 'hit', fighterIndex: 0, strength: 0.9, strong: true, medium: false, damage: 22, dirX: 1, dirY: 0, attackerIndex: 1 },
      { type: 'eliminated', fighterIndex: 0, worldX: 200, worldY: 0 },
      { type: 'hit', fighterIndex: 1, strength: 0.9, strong: true, medium: false, damage: 22, dirX: 1, dirY: 0, attackerIndex: 0 },
    ],
    [baseFighter(), baseFighter()],
  );
  assert.deepEqual(pad.calls, []);
});
