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
  const segments = [];
  for (const edge of drawing.edges) {
    for (const [prop, p] of [
      ['sourceRef', edge.points[0]],
      ['targetRef', edge.points.at(-1)],
    ]) {
      const ref = references.find((r) => r.owner === ids.get(edge.id) && r.property === prop);
      const shape = shapes.get(elements[ref?.target]?.id);
      if (shape && !touches(p, shape)) undocked++;
    }
    const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1],
        b = edge.points[i];
      for (const [id, c, d] of segments) {
        if (id !== edge.id && cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0)
          crossings++;
      }
      segments.push([edge.id, a, b]);
    }
  }
  return { shapes: shapes.size, edges: drawing.edges.length, overlaps, outside, undocked, crossings };
}
