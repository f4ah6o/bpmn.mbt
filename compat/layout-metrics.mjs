// Use a roundoff-sized allowance with the appropriate units on each axis.
// A fixed determinant epsilon would erase real turns in small diagrams.
const axisRoundoff = (...values) => 4 * Number.EPSILON * Math.max(...values.map(Math.abs));

function orientation(a, b, c) {
  const abx = b.x - a.x, aby = b.y - a.y;
  const acx = c.x - a.x, acy = c.y - a.y;
  const positive = abx * acy, negative = aby * acx;
  const det = positive - negative;
  const ex = axisRoundoff(a.x, b.x, c.x), ey = axisRoundoff(a.y, b.y, c.y);
  // Account for input coordinate roundoff and arithmetic in the area test.
  const error = ex * (Math.abs(aby) + Math.abs(acy)) + ey * (Math.abs(abx) + Math.abs(acx)) +
    2 * ex * ey + 4 * Number.EPSILON * (Math.abs(positive) + Math.abs(negative));
  return Math.abs(det) <= error ? 0 : Math.sign(det);
}

function between(a, b, value) {
  const tolerance = axisRoundoff(a, b, value);
  return value - Math.min(a, b) >= -tolerance && value - Math.max(a, b) <= tolerance;
}

export function layoutMetrics(doc, drawing) {
  const { elements, references } = doc.model;
  const ids = new Map(elements.map((e, i) => [e.id, i]));
  const shapes = new Map(drawing.shapes.map((s) => [s.id, s.bounds]));
  const owner = (id) => elements[ids.get(id)]?.parent;
  const bounds = (b) => [b.x, b.y, b.x + b.width, b.y + b.height];
  const contains = (a, b) => a[0] <= b[0] && a[1] <= b[1] && a[2] >= b[2] && a[3] >= b[3];
  let overlaps = 0,
    outside = 0,
    undocked = 0,
    crossings = 0;
  for (const [i, a] of drawing.shapes.entries()) {
    const box = bounds(a.bounds);
    const parent = shapes.get(elements[owner(a.id)]?.id);
    if (parent && !contains(bounds(parent), box)) outside++;
    for (const b of drawing.shapes.slice(i + 1)) {
      if (owner(a.id) !== owner(b.id) || [a.kind, b.kind].some((k) => ['boundary', 'group'].includes(k)))
        continue;
      const other = bounds(b.bounds);
      if (
        Math.min(box[2], other[2]) > Math.max(box[0], other[0]) &&
        Math.min(box[3], other[3]) > Math.max(box[1], other[1])
      )
        overlaps++;
    }
  }
  function touches(p, b) {
    const [x, y, r, d] = bounds(b);
    return (
      ((p.x === x || p.x === r) && y <= p.y && p.y <= d) || ((p.y === y || p.y === d) && x <= p.x && p.x <= r)
    );
  }
  let overlappingSegments = 0;
  let touchingSegments = 0;
  let routeLength = 0;
  let bends = 0;
  const segments = [];
  const onSegment = (a, b, p, side) => side === 0 && between(a.x, b.x, p.x) && between(a.y, b.y, p.y);
  for (const [index, edge] of drawing.edges.entries()) {
    for (const [prop, p] of [
      ['sourceRef', edge.points[0]],
      ['targetRef', edge.points.at(-1)],
    ]) {
      const ref = references.find((r) => r.owner === ids.get(edge.id) && r.property === prop);
      const shape = shapes.get(elements[ref?.target]?.id);
      if (shape && (!p || !touches(p, shape))) undocked++;
    }
    let previous = null;
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1];
      const b = edge.points[i];
      if (a.x === b.x && a.y === b.y) continue;
      routeLength += Math.hypot(b.x - a.x, b.y - a.y);
      if (previous && orientation(previous, a, b) !== 0) bends++;
      previous = a;
      for (const [other, c, d] of segments) {
        if (other === index) continue;
        const left = orientation(a, b, c);
        const right = orientation(a, b, d);
        const start = orientation(c, d, a);
        const end = orientation(c, d, b);
        if (left * right < 0 && start * end < 0) {
          crossings++;
        } else if (left === 0 && right === 0 && start === 0 && end === 0) {
          const axis = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y) ? 'x' : 'y';
          const overlap = Math.min(Math.max(a[axis], b[axis]), Math.max(c[axis], d[axis])) -
            Math.max(Math.min(a[axis], b[axis]), Math.min(c[axis], d[axis]));
          const tolerance = axisRoundoff(a[axis], b[axis], c[axis], d[axis]);
          if (overlap > tolerance) overlappingSegments++;
          else if (overlap >= -tolerance) touchingSegments++;
        } else if (onSegment(a, b, c, left) || onSegment(a, b, d, right) ||
          onSegment(c, d, a, start) || onSegment(c, d, b, end)) {
          touchingSegments++;
        }
      }
      segments.push([index, a, b]);
    }
  }
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  function include(x, y) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  for (const shape of drawing.shapes) {
    const [x, y, r, b] = bounds(shape.bounds);
    include(x, y);
    include(r, b);
  }
  for (const edge of drawing.edges) {
    for (const point of edge.points) include(point.x, point.y);
  }
  const round = (value) => Math.round(value * 1000) / 1000;
  return {
    shapes: shapes.size, edges: drawing.edges.length, overlaps, outside, undocked, crossings,
    overlappingSegments, touchingSegments, routeLength: round(routeLength), bends,
    area: left === Infinity ? 0 : round((right - left) * (bottom - top)),
  };
}
