import type { Bounds, Point, Shape } from '../../dist/bindings/api.mjs';

// Keep these dimensions in step with the modeler's default activity shape and
// the renderer's white-box pool label divider.
const taskWidth = 120;
const taskHeight = 76;
const poolTitleSize = 28;

function finiteBounds({ x, y, width, height }: Bounds) {
  const right = x + width, bottom = y + height;
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(right) &&
    Number.isFinite(bottom) && right > x && bottom > y;
}

/** Find a top-left free position without changing any existing geometry. */
export function poolTaskPosition(pool: Shape, shapes: Shape[]): Point | undefined {
  if (!finiteBounds(pool.bounds)) return;
  const { x, y, width, height } = pool.bounds;
  const left = x + (pool.horizontal ? poolTitleSize : 0);
  const top = y + (pool.horizontal ? 0 : poolTitleSize);
  const right = x + width, bottom = y + height;
  const obstacles = shapes.filter(shape => shape !== pool).flatMap(shape => {
    // A Group is a transparent overlay; only its authored label takes space.
    const boxes = shape.kind === 'group' ? [] : [shape.bounds];
    if (shape.label_bounds) boxes.push(shape.label_bounds);
    return boxes;
  })
    .filter(bounds => finiteBounds(bounds) && bounds.x < right && bounds.x + bounds.width > left &&
      bounds.y < bottom && bounds.y + bounds.height > top)
    .sort((a, b) => a.x - b.x);

  // Prefer a small margin for editing. Retry without it so exact or tight fits
  // are not reported as full. Touching an outline is not an overlap.
  for (const margin of [8, 0]) {
    const minX = left + margin, minY = top + margin;
    const maxX = right - margin - taskWidth, maxY = bottom - margin - taskHeight;
    if (minX > maxX || minY > maxY) continue;
    // A first free row begins at the top or directly below an obstacle. At
    // each row, skip the blocking horizontal intervals in left-to-right order.
    const rows = [...new Set([minY, ...obstacles.map(box => box.y + box.height + margin)])]
      .filter(row => row >= minY && row <= maxY).sort((a, b) => a - b);
    for (const row of rows) {
      let column = minX;
      for (const box of obstacles) {
        const blockedLeft = box.x - margin;
        if (column + taskWidth <= blockedLeft) break;
        if (row + taskHeight <= box.y - margin || row >= box.y + box.height + margin) continue;
        column = Math.max(column, box.x + box.width + margin);
        if (column > maxX) break;
      }
      if (column <= maxX) return { x: column, y: row };
    }
  }
}
