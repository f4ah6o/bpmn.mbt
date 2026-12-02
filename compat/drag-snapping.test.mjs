import assert from 'node:assert/strict';
import { test } from 'node:test';
import { guideIndex, snapDrag } from '../site/src/drag-snapping.ts';

const box = { x: 13, y: 47, width: 40, height: 34 };

test('drag snap is opt-in and rounds the target top-left in diagram units', () => {
  const raw = { x: 0.5, y: -50.25 };
  assert.deepEqual(snapDrag(box, raw, { grid: false, tolerance: 5 }).delta, raw);
  assert.deepEqual(snapDrag(box, raw, { grid: true, tolerance: 5 }).delta, { x: 7, y: -47 });
});

test('snap guides take precedence per axis and include shape edges and centers', () => {
  const guides = guideIndex([{ x: 64, y: 180, width: 26, height: 40 }]);
  const { delta, guideX, guideY } = snapDrag(box, { x: 65, y: 99 }, { grid: true, guides, tolerance: 3 });
  assert.equal(guideX, 77); // moving left edge near the guide shape center
  assert.equal(guideY, 180); // moving bottom edge exactly on the guide shape top
  assert.deepEqual(delta, { x: 64, y: 99 });

  const fallback = snapDrag(box, { x: 38, y: 34 }, { grid: true, guides, tolerance: 1 });
  assert.equal(fallback.guideX, 90); // nearest target to the moving right edge
  assert.equal(fallback.guideY, undefined);
  assert.deepEqual(fallback.delta, { x: 37, y: 33 });
});

test('overlap ties resolve deterministically and tighter tolerance leaves pointer coordinates exact', () => {
  const overlapping = [{ x: 10, y: 20, width: 20, height: 20 }, { x: 16, y: 40, width: 8, height: 20 }];
  const raw = { x: 2.25, y: 2.5 };
  const guides = guideIndex(overlapping);
  const result = snapDrag(box, raw, { grid: false, guides, tolerance: 2 });
  assert.deepEqual(result, snapDrag(box, raw, { grid: false, guides: guideIndex([...overlapping].reverse()), tolerance: 2 }));
  assert.deepEqual(snapDrag(box, raw, { grid: false, guides, tolerance: 0.01 }).delta, raw);
});
