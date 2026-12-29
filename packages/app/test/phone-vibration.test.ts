// Unit tests for phone vibration (#309): verifies PhoneVibrationThrottle and
// EffectsAudioBridge.consume routing with a fake navigator.vibrate covering hit
// landed, strong hit taken, knockout, someone else's hit, 100 ms rate limit,
// no vibration support (iPhone/iOS), disabled setting, and non-touch input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixed as fx, FighterStateId, type FighterSnapshot } from '@bash-fighter/sim';
import type { AudioManager } from '@bash-fighter/audio';
import type { InputSourceKind } from '@bash-fighter/input';
import {
  PHONE_VIBRATE_COOLDOWN_MS,
  PHONE_VIBRATE_LANDED_MS,
  PHONE_VIBRATE_STRONG_MS,
  PhoneVibrationThrottle,
} from '../src/phone-vibration.ts';
import { EffectsAudioBridge } from '../src/effects-audio.ts';
import type { EffectEvent } from '../src/effects-events.ts';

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

function createTouchBridge(state: {
  enabled: boolean;
  inputSource: InputSourceKind;
  nowMs: number;
  vibrate?: ((ms: number) => unknown) | null;
}): EffectsAudioBridge {
  const bridge = new EffectsAudioBridge(createNoopAudio(), {
    isEnabled: () => false,
    isPhoneEnabled: () => state.enabled,
    localSlots: () => [
      {
        fighterIndex: 0,
        getInputSource: () => state.inputSource,
        getGamepadIndex: () => null,
      },
    ],
    phoneNow: () => state.nowMs,
    phoneVibrate: state.vibrate,
  });
  bridge.setContext([], 0);
  return bridge;
}

test('phone vibration: hit landed pulses 15 ms, strong hit taken and knockout pulse 40 ms', () => {
  const pulses: number[] = [];
  const state = {
    enabled: true,
    inputSource: 'touch' as InputSourceKind,
    nowMs: 1000,
    vibrate: (ms: number) => {
      pulses.push(ms);
      return true;
    },
  };
  const bridge = createTouchBridge(state);
  const fighters = [baseFighter(), baseFighter(), baseFighter()];

  bridge.consume(
    [{ type: 'hit', fighterIndex: 1, strength: 0.4, strong: false, medium: false, damage: 6, dirX: 1, dirY: 0, attackerIndex: 0 }],
    fighters,
  );
  state.nowMs += PHONE_VIBRATE_COOLDOWN_MS;
  bridge.consume(
    [{ type: 'hit', fighterIndex: 0, strength: 0.9, strong: true, medium: false, damage: 22, dirX: -1, dirY: 0, attackerIndex: 2 }],
    fighters,
  );
  state.nowMs += PHONE_VIBRATE_COOLDOWN_MS;
  bridge.consume(
    [{ type: 'eliminated', fighterIndex: 0, worldX: -200, worldY: 0 }],
    fighters,
  );

  assert.deepEqual(pulses, [PHONE_VIBRATE_LANDED_MS, PHONE_VIBRATE_STRONG_MS, PHONE_VIBRATE_STRONG_MS]);
});

test("phone vibration: someone else's hit, non-strong hit taken, and someone else's KO stay silent", () => {
  const pulses: number[] = [];
  const bridge = createTouchBridge({
    enabled: true,
    inputSource: 'touch',
    nowMs: 1000,
    vibrate: (ms) => {
      pulses.push(ms);
      return true;
    },
  });
  const fighters = [baseFighter(), baseFighter(), baseFighter()];

  const events: EffectEvent[] = [
    { type: 'hit', fighterIndex: 2, strength: 0.9, strong: true, medium: false, damage: 20, dirX: 1, dirY: 0, attackerIndex: 1 },
    { type: 'hit', fighterIndex: 0, strength: 0.4, strong: false, medium: true, damage: 9, dirX: -1, dirY: 0, attackerIndex: 1 },
    { type: 'eliminated', fighterIndex: 1, worldX: 200, worldY: 0 },
  ];
  bridge.consume(events, fighters);

  assert.deepEqual(pulses, []);
});

test('phone vibration: limits pulses to one per 100 ms during hit flurries', () => {
  const pulses: number[] = [];
  const state = {
    enabled: true,
    inputSource: 'touch' as InputSourceKind,
    nowMs: 1000,
    vibrate: (ms: number) => {
      pulses.push(ms);
      return true;
    },
  };
  const bridge = createTouchBridge(state);
  const fighters = [baseFighter(), baseFighter()];
  const hitLanded: EffectEvent = {
    type: 'hit',
    fighterIndex: 1,
    strength: 0.5,
    strong: false,
    medium: false,
    damage: 7,
    dirX: 1,
    dirY: 0,
    attackerIndex: 0,
  };

  bridge.consume([hitLanded], fighters); // t = 1000 -> fires
  state.nowMs = 1040;
  bridge.consume([hitLanded], fighters); // t = 1040 -> dropped (< 100ms)
  state.nowMs = 1099;
  bridge.consume([hitLanded], fighters); // t = 1099 -> dropped (< 100ms)
  state.nowMs = 1100;
  bridge.consume([hitLanded], fighters); // t = 1100 -> fires

  assert.deepEqual(pulses, [PHONE_VIBRATE_LANDED_MS, PHONE_VIBRATE_LANDED_MS]);
});

test('phone vibration: stays silent when setting is off or touch is not the active source', () => {
  const pulses: number[] = [];
  const state = {
    enabled: false,
    inputSource: 'touch' as InputSourceKind,
    nowMs: 1000,
    vibrate: (ms: number) => {
      pulses.push(ms);
      return true;
    },
  };
  const bridge = createTouchBridge(state);
  const fighters = [baseFighter(), baseFighter()];
  const hitLanded: EffectEvent = {
    type: 'hit',
    fighterIndex: 1,
    strength: 0.5,
    strong: false,
    medium: false,
    damage: 7,
    dirX: 1,
    dirY: 0,
    attackerIndex: 0,
  };

  bridge.consume([hitLanded], fighters);
  assert.deepEqual(pulses, []);

  state.enabled = true;
  state.inputSource = 'keyboard';
  bridge.consume([hitLanded], fighters);
  state.inputSource = 'gamepad';
  bridge.consume([hitLanded], fighters);
  assert.deepEqual(pulses, []);

  state.inputSource = 'touch';
  bridge.consume([hitLanded], fighters);
  assert.deepEqual(pulses, [PHONE_VIBRATE_LANDED_MS]);
});

test('phone vibration: missing navigator.vibrate (iOS/desktop) or throwing vibrate does not throw', () => {
  const throttle = new PhoneVibrationThrottle();

  assert.doesNotThrow(() => {
    const okNull = throttle.trigger('landed', {
      enabled: true,
      inputSource: 'touch',
      nowMs: 1000,
      vibrate: null,
    });
    assert.equal(okNull, false);

    const okMissing = throttle.trigger('landed', {
      enabled: true,
      inputSource: 'touch',
      nowMs: 1100,
    });
    assert.equal(okMissing, false);

    const okThrow = throttle.trigger('landed', {
      enabled: true,
      inputSource: 'touch',
      nowMs: 1200,
      vibrate: () => {
        throw new Error('blocked');
      },
    });
    assert.equal(okThrow, false);
  });
});
