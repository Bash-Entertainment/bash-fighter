// Schema validator for community-contributed character data (Engine
// Architecture part 2 section 7): CI runs the schema validator plus
// frame-data sanity checks on every content PR before it is mergeable.
import { MoveId, type CharacterData, type FrameWindow, type MoveDef } from '../../sim/src/moves/types.ts';
import type { ArenaData } from '../../sim/src/arena/types.ts';
import type { ItemSet, ItemTypeDef } from '../../sim/src/items/types.ts';
import type { HazardConfig } from '../../sim/src/hazards/types.ts';
import { LUT_SIZE } from '../../sim/src/math/trigTable.ts';

const KNOWN_MOVE_IDS = new Set<number>(Object.values(MoveId));

export interface ValidationError {
  path: string;
  message: string;
}

function isFinitePositive(n: number): boolean {
  return isFinitePositiveInt(n);
}

function isFinitePositiveInt(n: number): boolean {
  return Number.isInteger(n) && n > 0;
}

function isFiniteNonNegativeInt(n: number): boolean {
  return Number.isInteger(n) && n >= 0;
}

function isValidAngleIdx(n: number): boolean {
  return Number.isInteger(n) && n >= 0 && n < LUT_SIZE;
}

function validateWindow(
  w: FrameWindow,
  movePath: string,
  index: number,
  seenIds: Set<number>,
  errors: ValidationError[],
): void {
  const path = movePath + '.windows[' + index + ']';
  if (w.kind !== 'startup' && w.kind !== 'active' && w.kind !== 'endlag') {
    errors.push({ path: path + '.kind', message: 'unknown window kind: ' + String(w.kind) });
  }
  if (!Number.isInteger(w.duration) || w.duration < 1) {
    errors.push({ path: path + '.duration', message: 'duration must be a positive integer, got ' + w.duration });
  }
  if (w.kind !== 'active' && w.hitboxes.length > 0) {
    errors.push({ path: path + '.hitboxes', message: 'orphaned hitboxes on a non-active window: ' + w.kind });
  }
  for (let i = 0; i < w.hitboxes.length; i++) {
    const hb = w.hitboxes[i];
    if (!hb) continue;
    const hbPath = path + '.hitboxes[' + i + ']';
    if (seenIds.has(hb.id)) {
      errors.push({ path: hbPath + '.id', message: 'duplicate hitbox id within this move: ' + hb.id });
    }
    seenIds.add(hb.id);
    if (!Number.isInteger(hb.offsetX)) {
      errors.push({ path: hbPath + '.offsetX', message: 'offsetX must be a finite integer, got ' + hb.offsetX });
    }
    if (!Number.isInteger(hb.offsetY)) {
      errors.push({ path: hbPath + '.offsetY', message: 'offsetY must be a finite integer, got ' + hb.offsetY });
    }
    if (!isFinitePositiveInt(hb.width)) {
      errors.push({ path: hbPath + '.width', message: 'hitbox width must be a finite integer > 0, got ' + hb.width });
    }
    if (!isFinitePositiveInt(hb.height)) {
      errors.push({ path: hbPath + '.height', message: 'hitbox height must be a finite integer > 0, got ' + hb.height });
    }
    if (!isFiniteNonNegativeInt(hb.damage)) {
      errors.push({ path: hbPath + '.damage', message: 'damage must be >= 0 (finite integer), got ' + hb.damage });
    }
    if (!isFiniteNonNegativeInt(hb.baseKnockback)) {
      errors.push({ path: hbPath + '.baseKnockback', message: 'baseKnockback must be a finite integer >= 0, got ' + hb.baseKnockback });
    }
    if (!isFiniteNonNegativeInt(hb.knockbackGrowth)) {
      errors.push({ path: hbPath + '.knockbackGrowth', message: 'knockbackGrowth must be a finite integer >= 0, got ' + hb.knockbackGrowth });
    }
    if (!isValidAngleIdx(hb.angleIdx)) {
      errors.push({
        path: hbPath + '.angleIdx',
        message: `angleIdx must be an integer LUT index in 0..${LUT_SIZE - 1}, got ${hb.angleIdx}`,
      });
    }
    if (!isFiniteNonNegativeInt(hb.priority)) {
      errors.push({ path: hbPath + '.priority', message: 'priority must be a finite integer >= 0, got ' + hb.priority });
    }
  }
}

function validateMove(move: MoveDef, errors: ValidationError[]): void {
  const path = 'moves[' + move.id + '](' + move.name + ')';
  if (!move.name || move.name.trim().length === 0) {
    errors.push({ path: path + '.name', message: 'move name must be non-empty' });
  }
  if (move.windows.length === 0) {
    errors.push({ path: path + '.windows', message: 'move must have at least one frame window' });
    return;
  }
  const seenIds = new Set<number>();
  move.windows.forEach((w, i) => validateWindow(w, path, i, seenIds, errors));
}

export function validateCharacter(character: CharacterData): ValidationError[] {
  const errors: ValidationError[] = [];
  if (!character.name || character.name.trim().length === 0) {
    errors.push({ path: 'name', message: 'character name must be non-empty' });
  }
  if (!isFinitePositive(character.weight)) {
    errors.push({ path: 'weight', message: 'weight must be a positive fixed-point value, got ' + character.weight });
  }
  if (!isFinitePositive(character.hurtboxWidth) || !isFinitePositive(character.hurtboxHeight)) {
    errors.push({ path: 'hurtboxWidth/hurtboxHeight', message: 'hurtbox dimensions must be > 0' });
  }
  if (character.moves.length === 0) {
    errors.push({ path: 'moves', message: 'character must define at least one move' });
  }
  const seenMoveIds = new Set<number>();
  for (const move of character.moves) {
    if (!KNOWN_MOVE_IDS.has(move.id)) {
      errors.push({ path: 'moves[' + move.id + ']', message: 'unknown move id: ' + move.id });
    }
    if (seenMoveIds.has(move.id)) {
      errors.push({ path: 'moves[' + move.id + ']', message: 'duplicate move id: ' + move.id });
    }
    seenMoveIds.add(move.id);
    validateMove(move, errors);
  }
  if (character.moves.length > 0 && !seenMoveIds.has(MoveId.JAB)) {
    errors.push({ path: 'moves', message: 'character must define a jab move (MoveId.JAB)' });
  }
  return errors;
}

export function assertValidCharacter(character: CharacterData): void {
  const errors = validateCharacter(character);
  if (errors.length > 0) {
    const detail = errors.map((e) => '  - ' + e.path + ': ' + e.message).join('\n');
    throw new Error('invalid character data for ' + character.name + ':\n' + detail);
  }
}

// --- Arena validation (this task's item 4) --------------------------------

export function validateArena(arena: ArenaData): ValidationError[] {
  const errors: ValidationError[] = [];
  if (!arena.name || arena.name.trim().length === 0) {
    errors.push({ path: 'name', message: 'arena name must be non-empty' });
  }
  if (arena.platforms.length === 0) {
    errors.push({ path: 'platforms', message: 'arena must define at least one platform' });
  }
  arena.platforms.forEach((p, i) => {
    const path = `platforms[${i}]`;
    if (p.minX >= p.maxX) {
      errors.push({ path, message: 'platform minX must be < maxX' });
    }
    if (!Number.isInteger(p.minX)) {
      errors.push({ path: `${path}.minX`, message: 'platform minX must be a finite integer, got ' + p.minX });
    }
    if (!Number.isInteger(p.maxX)) {
      errors.push({ path: `${path}.maxX`, message: 'platform maxX must be a finite integer, got ' + p.maxX });
    }
    if (!Number.isInteger(p.y)) {
      errors.push({ path: `${path}.y`, message: 'platform y must be a finite integer, got ' + p.y });
    }
    if (p.kind !== undefined && p.kind !== 'solid' && p.kind !== 'pass-through') {
      errors.push({ path: `${path}.kind`, message: `unknown platform kind: ${String(p.kind)}` });
    }
  });
  if (arena.blastMinX >= arena.blastMaxX) {
    errors.push({ path: 'blastMinX/blastMaxX', message: 'blastMinX must be < blastMaxX' });
  }
  if (arena.blastMinY >= arena.blastMaxY) {
    errors.push({ path: 'blastMinY/blastMaxY', message: 'blastMinY must be < blastMaxY' });
  }
  if (!Number.isInteger(arena.blastMinX)) {
    errors.push({ path: 'blastMinX', message: 'blastMinX must be a finite integer, got ' + arena.blastMinX });
  }
  if (!Number.isInteger(arena.blastMaxX)) {
    errors.push({ path: 'blastMaxX', message: 'blastMaxX must be a finite integer, got ' + arena.blastMaxX });
  }
  if (!Number.isInteger(arena.blastMinY)) {
    errors.push({ path: 'blastMinY', message: 'blastMinY must be a finite integer, got ' + arena.blastMinY });
  }
  if (!Number.isInteger(arena.blastMaxY)) {
    errors.push({ path: 'blastMaxY', message: 'blastMaxY must be a finite integer, got ' + arena.blastMaxY });
  }
  arena.platforms.forEach((p, i) => {
    const withinX = p.minX >= arena.blastMinX && p.maxX <= arena.blastMaxX;
    const withinY = p.y >= arena.blastMinY && p.y <= arena.blastMaxY;
    if (!withinX || !withinY) {
      const axes = [...(!withinX ? ['x'] : []), ...(!withinY ? ['y'] : [])].join(' and ');
      errors.push({
        path: `platforms[${i}]`,
        message: `platform lies outside the blast zone rectangle (${axes} range)`,
      });
    }
  });
  (arena.walls ?? []).forEach((w, i) => {
    const path = `walls[${i}]`;
    if (!Number.isInteger(w.x)) {
      errors.push({ path: `${path}.x`, message: 'wall x must be a finite integer, got ' + w.x });
    }
    if (!Number.isInteger(w.minY)) {
      errors.push({ path: `${path}.minY`, message: 'wall minY must be a finite integer, got ' + w.minY });
    }
    if (!Number.isInteger(w.maxY)) {
      errors.push({ path: `${path}.maxY`, message: 'wall maxY must be a finite integer, got ' + w.maxY });
    }
    if (w.minY >= w.maxY) {
      errors.push({ path: `${path}.maxY`, message: 'wall minY must be < maxY' });
    }
    if (!(w.x >= arena.blastMinX && w.x <= arena.blastMaxX)) {
      errors.push({ path: `${path}.x`, message: 'wall lies outside the blast zone rectangle' });
    }
    if (!(w.minY >= arena.blastMinY)) {
      errors.push({ path: `${path}.minY`, message: 'wall lies outside the blast zone rectangle' });
    }
    if (!(w.maxY <= arena.blastMaxY)) {
      errors.push({ path: `${path}.maxY`, message: 'wall lies outside the blast zone rectangle' });
    }
  });
  if (arena.spawnPoints.length === 0) {
    errors.push({ path: 'spawnPoints', message: 'arena must define at least one spawn point' });
  }
  arena.spawnPoints.forEach((sp, i) => {
    const path = `spawnPoints[${i}]`;
    if (!Number.isInteger(sp.x)) {
      errors.push({ path, message: 'spawn point x must be a finite integer, got ' + sp.x });
    }
    if (!Number.isInteger(sp.y)) {
      errors.push({ path, message: 'spawn point y must be a finite integer, got ' + sp.y });
    }
    const outsideBlastZone =
      sp.x < arena.blastMinX || sp.x > arena.blastMaxX || sp.y < arena.blastMinY || sp.y > arena.blastMaxY;
    if (outsideBlastZone) {
      errors.push({ path, message: 'spawn point lies outside the blast zone rectangle' });
    } else if (
      Number.isInteger(sp.x) &&
      Number.isInteger(sp.y) &&
      arena.platforms.length > 0 &&
      !arena.platforms.some((p) => p.minX < p.maxX && sp.x >= p.minX && sp.x <= p.maxX && sp.y === p.y)
    ) {
      errors.push({ path, message: 'spawn point does not rest on any platform' });
    }
  });
  return errors;
}

export function assertValidArena(arena: ArenaData): void {
  const errors = validateArena(arena);
  if (errors.length > 0) {
    const detail = errors.map((e) => '  - ' + e.path + ': ' + e.message).join('\n');
    throw new Error('invalid arena data for ' + arena.name + ':\n' + detail);
  }
}

// --- Item set validation (this task's item 1/3) ---------------------------

function validateItemType(item: ItemTypeDef, errors: ValidationError[]): void {
  const path = `items[${item.id}](${item.name})`;
  if (!item.name || item.name.trim().length === 0) {
    errors.push({ path: path + '.name', message: 'item name must be non-empty' });
  }
  if (!isFinitePositiveInt(item.boxWidth)) {
    errors.push({ path: path + '.boxWidth', message: 'boxWidth must be a finite integer > 0, got ' + item.boxWidth });
  }
  if (!isFinitePositiveInt(item.boxHeight)) {
    errors.push({ path: path + '.boxHeight', message: 'boxHeight must be a finite integer > 0, got ' + item.boxHeight });
  }
  if (item.kind !== 'heal') {
    for (const field of ['hitWidth', 'hitHeight'] as const) {
      if (!isFinitePositiveInt(item[field])) {
        errors.push({ path: path + '.' + field, message: field + ' must be a finite integer > 0, got ' + item[field] });
      }
    }
  }
  if (!isFiniteNonNegativeInt(item.hitOffsetX)) {
    errors.push({ path: path + '.hitOffsetX', message: 'hitOffsetX must be a finite integer >= 0, got ' + item.hitOffsetX });
  }
  if (!isFiniteNonNegativeInt(item.damage)) {
    errors.push({ path: path + '.damage', message: 'damage must be >= 0 (finite integer), got ' + item.damage });
  }
  if (!isFiniteNonNegativeInt(item.baseKnockback)) {
    errors.push({ path: path + '.baseKnockback', message: 'baseKnockback must be a finite integer >= 0, got ' + item.baseKnockback });
  }
  if (!isFiniteNonNegativeInt(item.knockbackGrowth)) {
    errors.push({ path: path + '.knockbackGrowth', message: 'knockbackGrowth must be a finite integer >= 0, got ' + item.knockbackGrowth });
  }
  if (!isValidAngleIdx(item.angleIdx)) {
    errors.push({
      path: path + '.angleIdx',
      message: `angleIdx must be an integer LUT index in 0..${LUT_SIZE - 1}, got ${item.angleIdx}`,
    });
  }
  if (item.kind === 'thrown' && !isFinitePositiveInt(item.projectileSpeed)) {
    errors.push({ path: path + '.projectileSpeed', message: 'thrown items need finite integer projectileSpeed > 0, got ' + item.projectileSpeed });
  }
  if (item.kind === 'explosive' && !isFinitePositiveInt(item.fuseTicks)) {
    errors.push({ path: path + '.fuseTicks', message: 'explosive items need fuseTicks to be a finite integer >= 1, got ' + item.fuseTicks });
  }
  if (item.kind === 'heal' && !isFinitePositiveInt(item.healAmount)) {
    errors.push({ path: path + '.healAmount', message: 'heal items need finite integer healAmount > 0, got ' + item.healAmount });
  }
  if (!Number.isInteger(item.despawnTicks) || item.despawnTicks < 1) {
    errors.push({ path: path + '.despawnTicks', message: 'despawnTicks must be a positive integer' });
  }
}

export function validateItemSet(items: ItemSet): ValidationError[] {
  const errors: ValidationError[] = [];
  const seenIds = new Set<number>();
  for (const item of items) {
    if (seenIds.has(item.id)) {
      errors.push({ path: `items[${item.id}]`, message: 'duplicate item id: ' + item.id });
    }
    seenIds.add(item.id);
    validateItemType(item, errors);
  }
  return errors;
}

export function assertValidItemSet(items: ItemSet): void {
  const errors = validateItemSet(items);
  if (errors.length > 0) {
    const detail = errors.map((e) => '  - ' + e.path + ': ' + e.message).join('\n');
    throw new Error('invalid item set:\n' + detail);
  }
}

// --- Hazard config validation (this task's item 2/3) -----------------------

export function validateHazardConfig(hazard: HazardConfig): ValidationError[] {
  const errors: ValidationError[] = [];
  if (!hazard.name || hazard.name.trim().length === 0) {
    errors.push({ path: 'name', message: 'hazard name must be non-empty' });
  }
  if (
    !Number.isInteger(hazard.spawnIntervalMaxTicks) ||
    !Number.isInteger(hazard.spawnIntervalMinTicks) ||
    hazard.spawnIntervalMinTicks < 1 ||
    hazard.spawnIntervalMaxTicks < hazard.spawnIntervalMinTicks
  ) {
    errors.push({
      path: 'spawnIntervalMaxTicks/spawnIntervalMinTicks',
      message: 'need 0 < spawnIntervalMinTicks <= spawnIntervalMaxTicks',
    });
  }
  if (!isFinitePositiveInt(hazard.boxWidth)) {
    errors.push({ path: 'boxWidth', message: 'must be a finite integer > 0, got ' + hazard.boxWidth });
  }
  if (!isFinitePositiveInt(hazard.boxHeight)) {
    errors.push({ path: 'boxHeight', message: 'must be a finite integer > 0, got ' + hazard.boxHeight });
  }
  if (!isFiniteNonNegativeInt(hazard.damage)) {
    errors.push({ path: 'damage', message: 'must be >= 0 (finite integer), got ' + hazard.damage });
  }
  if (!isFiniteNonNegativeInt(hazard.baseKnockback)) {
    errors.push({ path: 'baseKnockback', message: 'must be a finite integer >= 0, got ' + hazard.baseKnockback });
  }
  if (!isFiniteNonNegativeInt(hazard.knockbackGrowth)) {
    errors.push({ path: 'knockbackGrowth', message: 'must be a finite integer >= 0, got ' + hazard.knockbackGrowth });
  }
  if (!isValidAngleIdx(hazard.angleIdx)) {
    errors.push({
      path: 'angleIdx',
      message: `must be an integer LUT index in 0..${LUT_SIZE - 1}, got ${hazard.angleIdx}`,
    });
  }
  if (!Number.isInteger(hazard.maxLifetimeTicks) || hazard.maxLifetimeTicks < 1) {
    errors.push({ path: 'maxLifetimeTicks', message: 'must be a positive integer' });
  }
  return errors;
}

export function assertValidHazardConfig(hazard: HazardConfig): void {
  const errors = validateHazardConfig(hazard);
  if (errors.length > 0) {
    const detail = errors.map((e) => '  - ' + e.path + ': ' + e.message).join('\n');
    throw new Error('invalid hazard config for ' + hazard.name + ':\n' + detail);
  }
}
