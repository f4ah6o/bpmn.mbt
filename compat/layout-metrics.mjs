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
  const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const onSegment = (a, b, p) => cross(a, b, p) === 0 &&
    Math.min(a.x, b.x) <= p.x && p.x <= Math.max(a.x, b.x) &&
    Math.min(a.y, b.y) <= p.y && p.y <= Math.max(a.y, b.y);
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
      if (previous && cross(previous, a, b) !== 0) bends++;
      previous = a;
      for (const [other, c, d] of segments) {
        if (other === index) continue;
        const left = cross(a, b, c);
        const right = cross(a, b, d);
        if (left * right < 0 && cross(c, d, a) * cross(c, d, b) < 0) {
          crossings++;
        } else if (left === 0 && right === 0) {
          const axis = a.x === b.x ? 'y' : 'x';
          const overlap = Math.min(Math.max(a[axis], b[axis]), Math.max(c[axis], d[axis])) -
            Math.max(Math.min(a[axis], b[axis]), Math.min(c[axis], d[axis]));
          if (overlap > 0) overlappingSegments++;
          else if (overlap === 0) touchingSegments++;
        } else if (onSegment(a, b, c) || onSegment(a, b, d) || onSegment(c, d, a) || onSegment(c, d, b)) {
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
