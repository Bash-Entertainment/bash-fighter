import { ItemTypeId } from '../../sim/src/items/types.ts';

export type ItemCaptionKind = 'brick' | 'bat' | 'bomb' | 'medkit';

export const ITEM_PICKUP_CAPTION_STORAGE_KEY = 'bash-fighter:seen-item-pickup-captions';
export const ITEM_PICKUP_CAPTION_MS = 3000;
/** Using the item this long after the caption appeared shows it was understood. */
export const ITEM_PICKUP_READ_MS = 1000;

const KIND_BY_TYPE = new Map<number, ItemCaptionKind>([
  [ItemTypeId.THROWN, 'brick'],
  [ItemTypeId.BAT, 'bat'],
  [ItemTypeId.BOMB, 'bomb'],
  [ItemTypeId.HEAL, 'medkit'],
]);

const CAPTION_TEXT: Record<ItemCaptionKind, (attack: string) => string> = {
  brick: (attack) => `Brick: ${attack} to throw it`,
  bat: (attack) => `Bat: ${attack} to swing it. One swing only.`,
  bomb: (attack) => `Bomb: ${attack} to drop it, then get away`,
  medkit: (attack) => `Medkit: ${attack} to heal`,
};

export interface ItemPickupCaptionOptions {
  attackLabel: () => string;
  isTouchActive: () => boolean;
  isBlocked: () => boolean;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  durationMs?: number;
}

interface PendingCaption {
  kind: ItemCaptionKind;
  slot: number;
  fighterIndex: number;
}

function readStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return globalThis.localStorage;
  } catch {
    return null;
  }
}

function readSeen(storage: Pick<Storage, 'getItem' | 'setItem'> | null): Set<ItemCaptionKind> {
  try {
    const parsed: unknown = JSON.parse(storage?.getItem(ITEM_PICKUP_CAPTION_STORAGE_KEY) ?? '[]');
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is ItemCaptionKind =>
      value === 'brick' || value === 'bat' || value === 'bomb' || value === 'medkit'));
  } catch {
    return new Set();
  }
}

/** First-pickup item education. It owns presentation and persistence only. */
export class ItemPickupCaption {
  private readonly options: ItemPickupCaptionOptions;
  private readonly el: HTMLDivElement;
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  private readonly durationMs: number;
  private readonly seen: Set<ItemCaptionKind>;
  private readonly pending: PendingCaption[] = [];
  private active: PendingCaption | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private shownAt = 0;

  constructor(parent: HTMLElement, options: ItemPickupCaptionOptions) {
    this.options = options;
    this.storage = options.storage === undefined ? readStorage() : options.storage;
    this.durationMs = options.durationMs ?? ITEM_PICKUP_CAPTION_MS;
    this.seen = readSeen(this.storage);
    this.el = document.createElement('div');
    this.el.className = 'attack-hint item-pickup-caption hidden';
    this.el.setAttribute('aria-live', 'polite');
    parent.appendChild(this.el);
  }

  pickup(fighterIndex: number, slot: number, itemTypeId: number, localFighterIndex: number): void {
    if (fighterIndex !== localFighterIndex) return;
    const kind = KIND_BY_TYPE.get(itemTypeId);
    if (!kind || this.seen.has(kind) || this.pending.some((item) => item.kind === kind) || this.active?.kind === kind) return;
    this.pending.push({ kind, slot, fighterIndex });
    this.update();
  }

  release(fighterIndex: number, slot: number): void {
    if (this.active?.slot === slot && this.active.fighterIndex === fighterIndex) this.hideActive(Date.now() - this.shownAt >= ITEM_PICKUP_READ_MS);
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const item = this.pending[i];
      if (item?.slot === slot && item.fighterIndex === fighterIndex) this.pending.splice(i, 1);
    }
    this.update();
  }

  /** Call while the match is live so a queued caption can start after overlays close. */
  update(): void {
    if (this.options.isBlocked()) {
      if (this.active) this.hideActive();
      return;
    }
    if (this.active) return;
    const next = this.pending.shift();
    if (!next) return;
    this.active = next;
    this.shownAt = Date.now();
    const attack = this.options.isTouchActive() ? 'tap Attack' : `press ${this.options.attackLabel()}`;
    this.el.textContent = CAPTION_TEXT[next.kind]?.(attack) ?? '';
    this.el.classList.remove('hidden', 'reduced');
    this.timer = setTimeout(() => this.hideActive(true), this.durationMs);
  }

  clear(): void {
    this.pending.length = 0;
    this.hideActive();
  }

  private markSeen(kind: ItemCaptionKind): void {
    this.seen.add(kind);
    try {
      this.storage?.setItem(ITEM_PICKUP_CAPTION_STORAGE_KEY, JSON.stringify([...this.seen]));
    } catch {
      // In-memory seen state still prevents repeats for this page session.
    }
  }

  private hideActive(completed = false): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (completed && this.active) this.markSeen(this.active.kind);
    this.active = null;
    this.el.classList.add('hidden');
  }
}
