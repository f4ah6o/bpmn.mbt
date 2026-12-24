// A snapshot separates semantic identity from the row chosen by the formatter.
const normalize = (value) => (value ?? '').normalize('NFKC').trim().replace(/\s+/gu, ' ');
const isTask = (e) => e.category === 'task';
const material = (e) => e && !isTask(e);

function match(left, right) {
  const pairs = new Map(),
    used = new Set();
  for (const key of [
    (e) => e.id,
    (e) => normalize(e.name) && JSON.stringify([normalize(e.name), e.role ?? '']),
    (e) => normalize(e.name),
  ]) {
    function index(elements) {
      const map = new Map();
      for (const e of elements) {
        const value = key(e);
        if (!value) continue;
        const k = JSON.stringify([e.category, value]);
        map.set(k, map.has(k) ? null : e);
      }
      return map;
    }
    const l = index(left.filter((e) => !pairs.has(e)));
    const r = index(right.filter((e) => !used.has(e)));
    for (const [key, a] of l) {
      const b = r.get(key);
      if (a && b) {
        pairs.set(a, b);
        used.add(b);
      }
    }
  }
  return pairs;
}

// Longest strictly increasing chain. Descending ties prevent pairing one
// collapsed row with multiple rows on the opposite side.
function align(before, after, pairs) {
  const rows = (input) => new Map(input.rows.flatMap((row) => row.members.map((id) => [id, row.y])));
  const l = rows(before),
    r = rows(after);
  const candidates = [];
  for (const [a, b] of pairs) {
    if (isTask(a) && l.has(a.id) && r.has(b.id)) candidates.push([l.get(a.id), r.get(b.id)]);
  }
  for (const kind of ['startEvent', 'endEvent']) {
    const a = before.rows.filter((n) => n.kind === kind),
      b = after.rows.filter((n) => n.kind === kind);
    if (a.length === 1 && b.length === 1) candidates.push([a[0].y, b[0].y]);
  }
  candidates.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  const tails = [],
    prev = [];
  candidates.forEach((p, i) => {
    let lo = 0,
      hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (candidates[tails[mid]][1] < p[1]) lo = mid + 1;
      else hi = mid;
    }
    if (lo < tails.length && candidates[tails[lo]][1] === p[1]) return;
    prev[i] = tails[lo - 1] ?? -1;
    tails[lo] = i;
  });
  const chain = [];
  for (let k = tails.at(-1) ?? -1; k >= 0; k = prev[k]) chain.push(candidates[k]);
  const shifts = [[], []],
    offset = [0, 0],
    guides = [];
  for (const pair of chain.reverse()) {
    const y = Math.max(pair[0] + offset[0], pair[1] + offset[1]);
    guides.push({ before: pair[0], after: pair[1], y: y + 84 });
    pair.forEach((v, k) => {
      if (v + offset[k] < y) {
        offset[k] = y - v;
        // Half the standard 46-unit gap. Never stretch a shape or its ports.
        shifts[k].push({ from: v - 23, offset: offset[k] });
      }
    });
  }
  return { guides, shifts };
}

export function mapViewY(shifts, y) {
  let lo = 0,
    hi = shifts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (shifts[mid].from <= y) lo = mid + 1;
    else hi = mid;
  }
  return y + (shifts[lo - 1]?.offset ?? 0);
}

function indexConnections(snapshot, partners) {
  const index = new Map(snapshot.elements.map((e) => [e.id, e]));
  if (index.size !== snapshot.elements.length || index.has(''))
    throw new TypeError('Expected unique nonempty element IDs');
  const links = new Map();
  for (const edge of snapshot.connections ?? []) {
    for (const [id, peer, direction] of [
      [edge.source, edge.target, 'out'],
      [edge.target, edge.source, 'in'],
    ]) {
      if (!material(index.get(id))) continue;
      const key = JSON.stringify([
        direction,
        partners ? (partners.get(peer) ?? null) : peer,
        edge.name ?? '',
      ]);
      if (!links.has(id)) links.set(id, []);
      links.get(id).push({ key, edge });
    }
  }
  return links;
}

export function compareViewModels(before, after) {
  const pairs = match(before.elements, after.elements);
  const partners = new Map([...pairs].map(([a, b]) => [a.id, b.id]));
  const used = new Set(pairs.values());
  const left = indexConnections(before, partners),
    right = indexConnections(after);
  const changes = [];
  function compare(a, b) {
    const fields = [];
    if (a && b) {
      if (normalize(a.name) !== normalize(b.name)) fields.push('name');
      if ((a.role ?? '') !== (b.role ?? '')) fields.push('role');
      const keys = new Set([...Object.keys(a.fields ?? {}), ...Object.keys(b.fields ?? {})]);
      for (const key of [...keys].sort()) {
        const get = (e) => (Object.hasOwn(e.fields ?? {}, key) ? e.fields[key] : undefined);
        if (get(a) !== get(b)) fields.push(key);
      }
    }
    const removed = [],
      pending = [...(right.get(b?.id) ?? [])];
    for (const { key, edge } of left.get(a?.id) ?? []) {
      const k = pending.findIndex((n) => n.key === key);
      if (k < 0) removed.push(edge);
      else pending.splice(k, 1);
    }
    const added = pending.map((n) => n.edge);
    if (a && b && !fields.length && !removed.length && !added.length) return;
    changes.push({
      category: (a ?? b).category,
      status: !a ? 'added' : !b ? 'removed' : 'modified',
      before: a?.id ?? null,
      after: b?.id ?? null,
      fields,
      removed,
      added,
    });
  }
  for (const a of before.elements) compare(a, pairs.get(a));
  for (const b of after.elements) if (!used.has(b)) compare(null, b);
  return { changes, matches: [...partners], ...align(before, after, pairs) };
}

function snapshot(view, flat) {
  const lanes = new Map(flat.lanes.map((l) => [l.id, l.name]));
  const elements = [];
  for (const n of flat.nodes) {
    const category =
      n.kind === 'dataStoreReference'
        ? 'store'
        : ['dataObject', 'dataObjectReference'].includes(n.kind)
          ? n.medium || 'unknown'
          : /Task$/.test(n.kind) || ['task', 'subProcess', 'callActivity'].includes(n.kind)
            ? 'task'
            : null;
    if (category)
      elements.push({
        id: n.id,
        name: n.name,
        category,
        role: category === 'task' ? lanes.get(n.lane) : '',
        fields: { kind: n.kind, steps: JSON.stringify(n.steps) },
      });
  }
  return {
    elements,
    rows: view.nodes,
    connections: flat.edges.filter(
      (e) => e.kind === 'dataInputAssociation' || e.kind === 'dataOutputAssociation',
    ),
  };
}

export function compareViews(format, before, after, options = {}) {
  const views = [before, after].map((doc, i) => {
    const config = i ? options.after : options.before;
    const view = format(doc, config);
    const flat = view.nodes.some((n) => n.members.length > 1)
      ? format(doc, { ...config, collapseProcedures: false })
      : view;
    return { view, input: snapshot(view, flat) };
  });
  const diff = compareViewModels(views[0].input, views[1].input);
  const aligned = views.map(({ view }, i) => {
    const status = new Map(diff.changes.map((c) => [i ? c.after : c.before, c.status]));
    const map = (y) => (options.align === false ? y : mapViewY(diff.shifts[i], y));
    const materials = new Set(views[i].input.elements.filter(material).map((e) => e.id));
    return {
      ...view,
      height: map(view.height),
      nodes: view.nodes.map((n) => ({
        ...n,
        y: map(n.y),
        changes: [...new Set(n.members.map((id) => status.get(id)).filter(Boolean))],
      })),
      edges: view.edges.map((e) => ({
        ...e,
        points: e.points.map(([x, y]) => [x, map(y)]),
        change: status.get([e.source, e.target].find((id) => materials.has(id))) ?? null,
      })),
    };
  });
  return { ...diff, before: aligned[0], after: aligned[1] };
}

// Measure rendered guide pairs so zoom and independent scrollports are respected.
export function connectViewGuides(overlay, before, after) {
  const host = overlay.parentElement;
  const lines = Array.from(before.guides, () =>
    overlay.ownerDocument.createElementNS("http://www.w3.org/2000/svg", "line"));
  if (!host || lines.length !== after.guides.length)
    throw new Error("Expected a mounted overlay and matching guide counts");
  overlay.replaceChildren(...lines);
  const update = () => {
    const origin = host.getBoundingClientRect();
    const left = before.viewport.getBoundingClientRect();
    const right = after.viewport.getBoundingClientRect();
    const coords = lines.map((_, i) => {
      const a = before.guides[i].getBoundingClientRect();
      const b = after.guides[i].getBoundingClientRect();
      const y = a.top + a.height / 2;
      const end = b.top + b.height / 2;
      if (y < left.top || y > left.bottom || end < right.top || end > right.bottom)
        return null;
      const x = Math.min(a.right, left.right);
      const target = Math.max(b.left, right.left);
      if (target <= x || x < left.left || target > right.right) return null;
      const dx = host.scrollLeft - origin.left - host.clientLeft;
      const dy = host.scrollTop - origin.top - host.clientTop;
      return { x1: x + dx, x2: target + dx, y1: y + dy, y2: end + dy };
    });
    lines.forEach((line, i) => {
      line.style.display = coords[i] ? "" : "none";
      for (const [name, value] of Object.entries(coords[i] ?? {}))
        line.setAttribute(name, String(value));
    });
  };
  const observer = new ResizeObserver(update);
  observer.observe(host);
  for (const side of [before, after]) {
    observer.observe(side.viewport);
    observer.observe(side.drawing);
    side.viewport.addEventListener("scroll", update);
  }
  update();
  return () => {
    observer.disconnect();
    for (const side of [before, after]) side.viewport.removeEventListener("scroll", update);
    for (const line of lines) line.remove();
  };
}
