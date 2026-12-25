// Items must look as far-reaching as they are: compares what ItemSprite draws
// with the hit boxes the sim uses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BASH_FIGHTER_ITEM_SET } from '@bash-fighter/content';
import { fixed as fx } from '@bash-fighter/sim';
import { ItemSprite, RenderItemTypeId, BLAST_RING_HALF, BLAST_RING_CORNER } from '../src/item-sprite.ts';

function hitBox(typeId: number): { width: number; height: number; offsetX: number } {
  const item = BASH_FIGHTER_ITEM_SET.find((i) => i.id === typeId)!;
  return { width: fx.toFloat(item.hitWidth), height: fx.toFloat(item.hitHeight), offsetX: fx.toFloat(item.hitOffsetX) };
}

function drawnBounds(typeId: number, held: boolean, armed = false) {
  const sprite = new ItemSprite();
  sprite.draw({ typeId, held, facing: 1, armed, fuseTicks: 0 });
  return sprite.root.getLocalBounds();
}

test('the bat hit box ends where the held bat is drawn to end', () => {
  const box = hitBox(RenderItemTypeId.BAT);
  const drawn = drawnBounds(RenderItemTypeId.BAT, true);
  assert.ok(Math.abs(box.offsetX + box.width / 2 - drawn.maxX) <= 2, `drawn to ${drawn.maxX}`);
  // The slanted bat's mitred ends make its bounds a little taller than it looks.
  assert.ok(box.height <= drawn.height && box.height >= drawn.height - 4, `drawn ${drawn.height} tall`);
});

test('the brick hit box is the size of the drawn brick', () => {
  const box = hitBox(RenderItemTypeId.THROWN);
  const drawn = drawnBounds(RenderItemTypeId.THROWN, false);
  assert.ok(Math.abs(box.width - drawn.width) <= 3, `drawn ${drawn.width} wide`);
  assert.ok(Math.abs(box.height - drawn.height) <= 3, `drawn ${drawn.height} tall`);
});

test('an armed bomb ring encloses the whole blast box without overstating it', () => {
  const half = hitBox(RenderItemTypeId.BOMB).width / 2;
  const drawn = drawnBounds(RenderItemTypeId.BOMB, false, true);
  assert.ok(drawn.maxX >= half && drawn.maxX <= half + 4, `drawn to ${drawn.maxX}, blast to ${half}`);
  const ringDiagonal = (BLAST_RING_HALF - BLAST_RING_CORNER) * Math.SQRT2 + BLAST_RING_CORNER;
  assert.ok(ringDiagonal >= half * Math.SQRT2, 'the blast corner pokes outside the ring');
});
