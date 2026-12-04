import type { Bounds, Point, Shape } from '../../dist/bindings/api.mjs';

// Keep these dimensions in step with the modeler's default activity shape and
// the renderer's white-box pool label divider.
type Size = Pick<Bounds, 'width' | 'height'>;
const taskSize: Size = { width: 120, height: 76 };
const eventSize: Size = { width: 36, height: 36 };
const gatewaySize: Size = { width: 54, height: 54 };
const SVG = 'http://www.w3.org/2000/svg';
// Select the visible lettering, not the geometry of an edge's route.
const externalLabelKinds = ['start', 'end', 'intermediate', 'gateway', 'boundary', 'data', 'store', 'edge'];

export function poolPaletteSize(type: string): Size | undefined {
  switch (type) {
    case 'Task': case 'UserTask': case 'ServiceTask': return taskSize;
    case 'StartEvent': case 'EndEvent': case 'IntermediateCatchEvent': return eventSize;
    case 'ExclusiveGateway': case 'ParallelGateway': return gatewaySize;
  }
}
const poolTitleSize = 28;

function finiteBounds({ x, y, width, height }: Bounds) {
  const right = x + width, bottom = y + height;
  return Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(right) &&
    Number.isFinite(bottom) && right > x && bottom > y;
}

function textBounds(text: SVGTextElement) {
  const box = text.getBBox();
  return finiteBounds(box) ? { x: box.x, y: box.y, width: box.width, height: box.height } : undefined;
}

function existingExternalLabels(svg: SVGSVGElement | null | undefined): Bounds[] {
  const selector = externalLabelKinds.map(kind => `g[data-kind="${kind}"] > text`).join(',');
  return Array.from(svg?.querySelectorAll<SVGTextElement>(selector) ?? []).flatMap(text => {
    const box = textBounds(text);
    return box ? [box] : [];
  });
}

function newExternalLabel(svg: SVGSVGElement, label: string, size: Size) {
  // These palette labels are one line in the renderer. Measure it in the live
  // SVG with the same font, alignment and baseline, without adding model DI.
  const text = svg.ownerDocument.createElementNS(SVG, 'text');
  text.setAttribute('x', String(size.width / 2));
  text.setAttribute('y', String(size.height + 17));
  text.setAttribute('text-anchor', 'middle');
  text.setAttribute('visibility', 'hidden');
  text.setAttribute('aria-hidden', 'true');
  text.textContent = label;
  svg.append(text);
  try { return textBounds(text); } finally { text.remove(); }
}

type Limits = { left: number; top: number; right: number; bottom: number };

function overlaps(a: Bounds, b: Bounds) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function relevant(boxes: Bounds[], { left, top, right, bottom }: Limits) {
  return boxes.filter(bounds => finiteBounds(bounds) && bounds.x < right && bounds.x + bounds.width > left &&
    bounds.y < bottom && bounds.y + bounds.height > top).sort((a, b) => a.x - b.x);
}

function freeBodyPosition({ left, top, right, bottom }: Limits, obstacles: Bounds[], { width, height }: Size): Point | undefined {
  // Prefer a small margin for editing. Retry without it so exact or tight fits
  // are not reported as full. Touching an outline is not an overlap.
  for (const margin of [8, 0]) {
    const minX = left + margin, minY = top + margin;
    const maxX = right - margin - width, maxY = bottom - margin - height;
    if (minX > maxX || minY > maxY) continue;
    // A first free row begins at the top or directly below an obstacle. At
    // each row, skip the blocking horizontal intervals in left-to-right order.
    const rows = [...new Set([minY, ...obstacles.map(box => box.y + box.height + margin)])]
      .filter(row => row >= minY && row <= maxY).sort((a, b) => a - b);
    for (const row of rows) {
      let column = minX;
      for (const box of obstacles) {
        const blockedLeft = box.x - margin;
        if (column + width <= blockedLeft) break;
        if (row + height <= box.y - margin || row >= box.y + box.height + margin) continue;
        column = Math.max(column, box.x + box.width + margin);
        if (column > maxX) break;
      }
      if (column <= maxX) return { x: column, y: row };
    }
  }
}


function freeLabelledPosition({ left, top, right, bottom }: Limits, obstacles: Bounds[], body: Size, label: Bounds): Point | undefined {
  const footprint = [{ x: 0, y: 0, ...body }, label];
  for (const margin of [8, 0]) {
    const minX = Math.max(...footprint.map(box => left + margin - box.x));
    const minY = Math.max(...footprint.map(box => top + margin - box.y));
    const maxX = Math.min(...footprint.map(box => right - margin - box.x - box.width));
    const maxY = Math.min(...footprint.map(box => bottom - margin - box.y - box.height));
    if (minX > maxX || minY > maxY) continue;
    // Expand obstacles into intervals of forbidden node origins. Keeping the
    // body and label separate lets a narrow/asymmetric gap still be usable.
    const blocked = obstacles.flatMap(obstacle => footprint.map(box => ({
      left: obstacle.x - margin - box.x - box.width,
      right: obstacle.x + obstacle.width + margin - box.x,
      top: obstacle.y - margin - box.y - box.height,
      bottom: obstacle.y + obstacle.height + margin - box.y,
    }))).sort((a, b) => a.left - b.left);
    const rows = [...new Set([minY, ...blocked.map(box => box.bottom)])]
      .filter(row => row >= minY && row <= maxY).sort((a, b) => a - b);
    for (const row of rows) {
      let column = minX;
      for (const box of blocked) {
        if (column <= box.left) break;
        if (row <= box.top || row >= box.bottom) continue;
        column = Math.max(column, box.right);
        if (column > maxX) break;
      }
      if (column <= maxX) return { x: column, y: row };
    }
  }
}

/** Find a free position without changing existing DI or adding label DI. */
export function poolPalettePosition(
  pool: Shape, shapes: Shape[], size: Size, label: string, svg: SVGSVGElement | null | undefined,
): Point | undefined {
  if (!finiteBounds(pool.bounds)) return;
  const { x, y, width, height } = pool.bounds;
  const limits = {
    left: x + (pool.horizontal ? poolTitleSize : 0), top: y + (pool.horizontal ? 0 : poolTitleSize),
    right: x + width, bottom: y + height,
  };
  const obstacles = relevant(shapes.filter(shape => shape !== pool).flatMap(shape => {
    // A Group is a transparent overlay; only its authored label takes space.
    const boxes = shape.kind === 'group' ? [] : [shape.bounds];
    if (shape.label_bounds) boxes.push(shape.label_bounds);
    return boxes;
  }), limits);
  const external = existingExternalLabels(svg);

  if (size === taskSize) {
    const previous = freeBodyPosition(limits, obstacles, size);
    if (!previous || !external.some(box => overlaps({ ...previous, ...size }, box))) return previous;
    // Leave the established task coordinates alone unless they cover text.
    return freeBodyPosition(limits, relevant([...obstacles, ...external], limits), size);
  }

  const labelBounds = svg && newExternalLabel(svg, label, size);
  if (!labelBounds) return;
  return freeLabelledPosition(limits, relevant([...obstacles, ...external], limits), size, labelBounds);
}
