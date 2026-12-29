// Bridges detected EffectEvents to (a) renderer-facing PendingHitEffect/
// PendingEliminationEffect/PendingExplosionEffect queues in world space, and (b) AudioManager
// playback. One instance per Match/NetMatch. Presentation-only: consumes
// events, never mutates sim state.
import { fixed as fx, type CharacterData, type FighterSnapshot } from '@bash-fighter/sim';
import type { PendingHitEffect, PendingEliminationEffect, PendingExplosionEffect, PendingHazardImpactEffect } from '@bash-fighter/render';
import { BASH_FIGHTER_HAZARD_HALF_WIDTH } from '@bash-fighter/content';
import { AudioManager } from '@bash-fighter/audio';
import type { InputSourceKind } from '@bash-fighter/input';
import { playControllerRumble, type RumbleGamepad, type RumbleKind } from './controller-rumble.ts';
import { PhoneVibrationThrottle, type PhoneVibrationKind } from './phone-vibration.ts';
import type { EffectEvent } from './effects-events.ts';
import { showKoPop } from './ui/ko-pop.ts';

/** One local human's controller rumble source: which fighter slot they
 *  control and how to find their active pad. */
export interface RumbleSlotContext {
  fighterIndex: number;
  getInputSource: () => InputSourceKind;
  getGamepadIndex: () => number | null;
}

export interface EffectsRumbleContext {
  isEnabled: () => boolean;
  isPhoneEnabled?: () => boolean;
  /** One entry per local human fighter slot; empty (e.g. the title-screen
   *  demo, or a spectator) means nothing may vibrate. */
  localSlots: () => readonly RumbleSlotContext[];
  getGamepads?: () => ArrayLike<RumbleGamepad | null> | null | undefined;
  phoneVibrate?: ((ms: number) => unknown) | null;
  phoneNow?: () => number;
}

export class EffectsAudioBridge {
  /** One entry per fighter slot, used only to look up weight for "a hit
   * should sound like what it was" -- never read for anything that
   * could affect what's drawn or simulated. Mutable via setContext()
   * because NetMatch doesn't know its character roster or slot until
   * the server confirms them, after this bridge is constructed. */
  private characters: readonly CharacterData[] = [];
  /** Which fighter slot is the local player, for own-vs-other audio
   * treatment. -1 (e.g. a pure spectator) means every event is treated
   * as "other". */
  private localFighterIndex = 0;

  private readonly audio: AudioManager;
  private rumble: EffectsRumbleContext | null;
  private readonly phoneVibration = new PhoneVibrationThrottle();

  constructor(audio: AudioManager, rumble: EffectsRumbleContext | null = null) {
    this.audio = audio;
    this.rumble = rumble;
  }

  /** Configures how this bridge checks haptics preferences and resolves the
   *  active input source/pad (safe to omit in headless or non-haptic tests). */
  setRumbleContext(rumble: EffectsRumbleContext | null): void {
    this.rumble = rumble;
  }

  private triggerRumble(kind: RumbleKind, slot: RumbleSlotContext, strength?: number, strong?: boolean): void {
    if (!this.rumble) return;
    playControllerRumble(
      kind,
      {
        enabled: this.rumble.isEnabled(),
        inputSource: slot.getInputSource(),
        gamepadIndex: slot.getGamepadIndex(),
        getGamepads: this.rumble.getGamepads,
      },
      strength,
      strong,
    );
  }

  private triggerHitRumble(attackerIndex: number, victimIndex: number, strength?: number, strong?: boolean): void {
    if (!this.rumble) return;
    for (const slot of this.rumble.localSlots()) {
      if (slot.fighterIndex === victimIndex) this.triggerRumble('taken', slot, strength, strong);
      else if (slot.fighterIndex === attackerIndex) this.triggerRumble('landed', slot, strength, strong);
    }
  }

  private triggerEliminationRumble(fighterIndex: number): void {
    if (!this.rumble) return;
    for (const slot of this.rumble.localSlots()) {
      if (slot.fighterIndex === fighterIndex) this.triggerRumble('knockout', slot);
    }
  }

  private triggerPhoneVibration(kind: PhoneVibrationKind): void {
    if (!this.rumble) return;
    const slot = this.rumble.localSlots().find((s) => s.fighterIndex === this.localFighterIndex);
    if (!slot) return;
    this.phoneVibration.trigger(kind, {
      enabled: this.rumble.isPhoneEnabled?.() ?? false,
      inputSource: slot.getInputSource(),
      nowMs: this.rumble.phoneNow?.(),
      vibrate: this.rumble.phoneVibrate,
    });
  }

  /** Called once the caller knows its character roster / local slot
   * (immediately for a local Match; on server confirmation for
   * NetMatch). Safe to call more than once as the roster/slot change. */
  setContext(characters: readonly CharacterData[], localFighterIndex: number): void {
    this.characters = characters;
    this.localFighterIndex = localFighterIndex;
  }

  private weightOf(fighterIndex: number): number | undefined {
    const c = this.characters[fighterIndex];
    return c ? fx.toFloat(c.weight) : undefined;
  }

  private landedByLocal(attackerIndex: number, victimIndex: number): boolean {
    return this.localFighterIndex >= 0 && attackerIndex === this.localFighterIndex && victimIndex !== this.localFighterIndex;
  }

  private isOwn(fighterIndex: number): boolean {
    return this.localFighterIndex >= 0 && fighterIndex === this.localFighterIndex;
  }

  /** Consumes this tick/snapshot's events against the *current* fighter
   * snapshots (for world position) and returns what the renderer should
   * draw. Also fires the matching sounds, each event exactly once. */
  consume(
    events: readonly EffectEvent[],
    currFighters: readonly FighterSnapshot[],
  ): {
    hitEffects: PendingHitEffect[];
    eliminationEffects: PendingEliminationEffect[];
    explosionEffects: PendingExplosionEffect[];
    hazardImpactEffects: PendingHazardImpactEffect[];
  } {
    const hitEffects: PendingHitEffect[] = [];
    const eliminationEffects: PendingEliminationEffect[] = [];
    const explosionEffects: PendingExplosionEffect[] = [];
    const hazardImpactEffects: PendingHazardImpactEffect[] = [];

    for (const ev of events) {
      if (ev.type === 'hit') {
        const f = currFighters[ev.fighterIndex];
        if (!f) continue;
        const landed = this.landedByLocal(ev.attackerIndex, ev.fighterIndex);
        const own = this.isOwn(ev.fighterIndex);
        hitEffects.push({
          fighterIndex: ev.fighterIndex,
          worldX: fx.toFloat(f.posX),
          worldY: fx.toFloat(f.posY),
          dirX: ev.dirX,
          dirY: ev.dirY,
          strength: ev.strength,
          strong: ev.strong,
          landed,
          ...(ev.part && { part: ev.part }),
        });
        if (ev.part === 'launch') continue;
        this.audio.playHit({
          damage: ev.damage,
          strength: ev.strength,
          weight: this.weightOf(ev.fighterIndex),
          isOwn: own || landed,
          landed,
          // Deterministic per-event seed from data the sim already gives
          // us (fighter index + this tick's damage), never Math.random().
          seed: ev.fighterIndex * 7919 + ev.damage * 1000,
        });
        this.triggerHitRumble(ev.attackerIndex, ev.fighterIndex, ev.strength, ev.strong);
        if (own) {
          if (ev.strong) this.triggerPhoneVibration('strongTaken');
        } else if (landed) {
          this.triggerPhoneVibration('landed');
        }
      } else if (ev.type === 'block') {
        this.audio.playHit({
          damage: 0,
          strength: 0.5,
          isShield: true,
          isOwn: this.isOwn(ev.fighterIndex),
          seed: ev.fighterIndex * 104729,
        });
      } else if (ev.type === 'eliminated') {
        const own = this.isOwn(ev.fighterIndex);
        eliminationEffects.push({ worldX: ev.worldX, worldY: ev.worldY });
        this.audio.playElimination(own);
        this.triggerEliminationRumble(ev.fighterIndex);
        if (own) {
          this.triggerPhoneVibration('knockout');
        }
      } else if (ev.type === 'knockout') {
        if (this.isOwn(ev.fighterIndex)) {
          this.audio.playKnockout();
          showKoPop();
        }
      } else if (ev.type === 'itemSpawn') {
        this.audio.playItemSpawn();
      } else if (ev.type === 'itemPickup') {
        this.audio.playItemPickup(this.isOwn(ev.fighterIndex));
      } else if (ev.type === 'itemUse') {
        explosionEffects.push({ worldX: ev.worldX, worldY: ev.worldY });
        this.audio.playItemUse(this.isOwn(ev.fighterIndex));
      } else if (ev.type === 'hazardImpact') {
        hazardImpactEffects.push({
          worldX: ev.worldX,
          worldY: ev.worldY,
          halfWidth: BASH_FIGHTER_HAZARD_HALF_WIDTH,
        });
      } else if (ev.type === 'jump') {
        this.audio.playJump(this.isOwn(ev.fighterIndex));
      } else if (ev.type === 'finalTwo') {
        this.audio.playFinalTwo();
      } else if (ev.type === 'victory') {
        this.audio.playVictory();
      }
    }

    return { hitEffects, eliminationEffects, explosionEffects, hazardImpactEffects };
  }
}
