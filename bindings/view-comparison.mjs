// A snapshot separates semantic identity from the row chosen by the formatter.
const normalize = (value) => (value ?? '').normalize('NFKC').trim().replace(/\s+/gu, ' ');
const isTask = (e) => e.category === 'task';
const material = (e) => e && !isTask(e);

function match(left, right, matches = []) {
  const pairs = new Map(),
    used = new Set();
  if (!Array.isArray(matches)) throw new TypeError('Expected a matches array');
  const tasks = (elements) => new Map(elements.filter(isTask).map(e => [e.id, e]));
  const lTasks = tasks(left), rTasks = tasks(right);
  for (const pair of matches) {
    const a = lTasks.get(pair?.before), b = rTasks.get(pair?.after);
    if (!a || !b || typeof pair.before !== 'string' || typeof pair.after !== 'string' ||
        Object.keys(pair).length !== 2)
      throw new TypeError('Expected before and after task IDs from the current comparison');
    if (pairs.has(a) || used.has(b)) throw new TypeError('Task matches must be one-to-one');
    pairs.set(a, b);
    used.add(b);
  }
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

export function compareViewModels(before, after, options = {}) {
  const pairs = match(before.elements, after.elements, options.matches);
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
  const summary = {};
  for (const { category, status } of changes) {
    if (!['task', 'paper', 'store', 'electronic', 'unknown'].includes(category))
      throw new TypeError('Invalid view category');
    const counts = (summary[category] ??= { added: 0, removed: 0, modified: 0 });
    counts[status]++;
  }
  const groups = [before, after].map((side, i) =>
    side.rows
      .filter((row) => row.members.length > 1 || row.kind === 'subProcess')
      .map((row) => {
        const ids = new Set(row.members);
        const entries = changes.filter((c) => ids.has(i ? c.after : c.before));
        return { members: row.members, changes: entries, y: row.y };
      }),
  );
  const procedures = [];
  const titles = [before, after].map((s) => new Map(s.elements.map((e) => [e.id, e.name || e.id])));
  for (const a of groups[0]) {
    const ids = new Set(a.members.map((id) => partners.get(id)).filter(Boolean));
    const targets = groups[1].filter((b) => b.members.some((id) => ids.has(id)));
    if (targets.length !== 1) continue;
    const b = targets[0];
    if (
      groups[0].some(
        (other) => other !== a && other.members.some((id) => b.members.includes(partners.get(id))),
      )
    )
      continue;
    const rows = (g) => ({ rows: g.members.map((id, i) => ({ members: [id], y: 80 + i * 146 })) });
    const layout = align(rows(a), rows(b), pairs);
    const steps = [a, b].map((g, i) =>
      g.members.map((id, j) => ({
        id,
        name: titles[i].get(id) ?? id,
        y: mapViewY(layout.shifts[i], 80 + j * 146),
        status: g.changes.find((c) => (i ? c.after : c.before) === id)?.status ?? null,
      })),
    );
    procedures.push({ before: a.members, after: b.members, steps, ...layout });
  }
  return { changes, summary, groups, procedures, matches: [...partners], ...align(before, after, pairs) };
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
      (e) =>
        ['dataInputAssociation', 'dataOutputAssociation', 'association'].includes(e.kind) && !e.origin.length,
    ),
  };
}

// Expand authored scopes for semantic matching, keeping one display row per parent.
function hierarchy(format, doc, config, view, flat, inheritedRole = '') {
  const input = snapshot(view, flat);
  const members = new Map();
  const aliases = new Map();
  for (const edge of flat.edges) {
    if (edge.origin.length)
      aliases.set(
        edge.origin[1],
        flat.nodes.some((n) => n.id === edge.source && n.kind === 'subProcess') ? edge.target : edge.source,
      );
  }
  const elements = [];
  for (const item of input.elements) {
    if (inheritedRole && item.category === 'task' && !flat.lanes.some((l) => !l.id.startsWith('@pool:')))
      item.role = inheritedRole;
    if (item.fields.kind !== 'subProcess') {
      elements.push(item);
      continue;
    }
    const options = { ...config, scope: item.id, collapseProcedures: false };
    const child = format(doc, options);
    const nested = hierarchy(format, doc, options, child, child, item.role);
    const tasks = nested.elements.filter(isTask);
    if (!tasks.length) elements.push(item);
    else
      members.set(
        item.id,
        tasks.map((t) => t.id),
      );
    elements.push(...nested.elements.filter((e) => !aliases.has(e.id)));
    for (const e of nested.connections)
      input.connections.push({
        ...e,
        source: aliases.get(e.source) ?? e.source,
        target: aliases.get(e.target) ?? e.target,
      });
  }
  return {
    ...input,
    elements,
    rows: view.nodes.map((n) => ({ ...n, members: members.get(n.id) ?? n.members })),
  };
}

export function viewSnapshot(format, doc, config = {}, view = format(doc, config)) {
  const flat = view.nodes.some((n) => n.members.length > 1)
    ? format(doc, { ...config, collapseProcedures: false })
    : view;
  return hierarchy(format, doc, config, view, flat);
}

export function compareViews(format, before, after, options = {}) {
  const views = [before, after].map((doc, i) => {
    const config = i ? options.after : options.before;
    const view = format(doc, config);
    return { view, input: viewSnapshot(format, doc, config, view) };
  });
  const diff = compareViewModels(views[0].input, views[1].input, options);
  const aligned = views.map(({ view }, i) => {
    const status = new Map(diff.changes.map((c) => [i ? c.after : c.before, c.status]));
    const map = (y) => (options.align === false ? y : mapViewY(diff.shifts[i], y));
    const materials = new Set(views[i].input.elements.filter(material).map((e) => e.id));
    return {
      ...view,
      height: map(view.height),
      nodes: view.nodes.map((n, j) => ({
        ...n,
        y: map(n.y),
        changes: [...new Set(views[i].input.rows[j].members.map((id) => status.get(id)).filter(Boolean))],
      })),
      edges: view.edges.map((e) => ({
        ...e,
        anchor: e.anchor.length ? [e.anchor[0], map(e.anchor[1]), e.anchor[2]] : [],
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
    overlay.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'line'),
  );
  if (!host || lines.length !== after.guides.length)
    throw new Error('Expected a mounted overlay and matching guide counts');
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
      if (y < left.top || y > left.bottom || end < right.top || end > right.bottom) return null;
      const x = Math.min(a.right, left.right);
      const target = Math.max(b.left, right.left);
      if (target <= x || x < left.left || target > right.right) return null;
      const dx = host.scrollLeft - origin.left - host.clientLeft;
      const dy = host.scrollTop - origin.top - host.clientTop;
      return { x1: x + dx, x2: target + dx, y1: y + dy, y2: end + dy };
    });
    lines.forEach((line, i) => {
      line.style.display = coords[i] ? '' : 'none';
      for (const [name, value] of Object.entries(coords[i] ?? {})) line.setAttribute(name, String(value));
    });
  };
  const observer = new ResizeObserver(update);
  observer.observe(host);
  for (const side of [before, after]) {
    observer.observe(side.viewport);
    observer.observe(side.drawing);
    side.viewport.addEventListener('scroll', update);
  }
  update();
  return () => {
    observer.disconnect();
    for (const side of [before, after]) side.viewport.removeEventListener('scroll', update);
    for (const line of lines) line.remove();
  };
}

// Resolve on each event so replacing a drawing or entering a single-pane
// mode does not require rebinding listeners.
export function connectViewScroll(root, panes, axis = 'both') {
  const last = new WeakMap();
  function sync({target: source}) {
    const [left, right] = panes();
    if (!left || !right || left === right) return;
    const peer = source === left ? right : source === right ? left : null;
    if (!peer) return;
    const [x, y] = last.get(source) ?? [0, 0];
    const w = source.scrollWidth - source.clientWidth;
    const h = source.scrollHeight - source.clientHeight;
    last.set(source, [source.scrollLeft, source.scrollTop]);
    if (axis !== 'y' && w > 0 && x !== source.scrollLeft)
      peer.scrollLeft = source.scrollLeft / w * (peer.scrollWidth - peer.clientWidth);
    if (axis !== 'x' && h > 0 && y !== source.scrollTop)
      peer.scrollTop = source.scrollTop / h * (peer.scrollHeight - peer.clientHeight);
    // Browser offsets may be rounded. Ignore the resulting reflected event.
    last.set(peer, [peer.scrollLeft, peer.scrollTop]);
  }
  root.addEventListener('scroll', sync, true);
  return () => root.removeEventListener('scroll', sync, true);
}

// One common scale for both drawings. A null current scale means auto-fit.
export function comparisonZoom(current, action, {fit = 1, min = 0.15, max = 3, step = 0.1} = {}) {
  if (![fit, min, max, step, current ?? fit].every(Number.isFinite) ||
      min <= 0 || max < min || step <= 0) throw new RangeError('Invalid zoom options');
  const clamp = n => Math.max(min, Math.min(max, n));
  const scale = clamp(current ?? fit);
  if (action === 'fit') return clamp(fit);
  if (action === 'in') return clamp(scale + step);
  if (action === 'out') return clamp(scale - step);
  throw new RangeError('Unknown zoom action');
}

// A fragment contains opaque host references and presentation preferences.
// The host resolves the references under the viewer's own access policy.
function comparisonKeys(baseKey) {
  if (!/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(baseKey) || comparisonFields.includes(baseKey))
    throw new TypeError('Invalid comparison base key');
  return [baseKey, ...comparisonFields];
}
const comparisonFields = ['bfCompare','bfZoom','bfSize','bfDiff','bfAlign','bfStandard','bfExpanded'];
function validReference(id) {
  return typeof id === 'string' && id.length <= 256 && id.trim() !== '' && !/[\x00-\x1f\x7f]/.test(id);
}
export function comparisonLink(base, state, baseKey = 'bfBase') {
  comparisonKeys(baseKey);
  const url = new URL(base);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
    throw new TypeError('Expected HTTP(S) URL without credentials');
  const {primary, secondary, zoom, fontSize, highlight, align, standard, expanded} = state;
  if (!validReference(primary) || !validReference(secondary))
    throw new TypeError('Invalid comparison reference');
  const p = new URLSearchParams([[baseKey, primary], ['bfCompare', secondary]]);
  if (zoom != null) {
    if (!Number.isFinite(zoom) || zoom < 0.1 || zoom > 3) throw new RangeError('Invalid zoom');
    p.set('bfZoom', String(Math.round(zoom*100)));
  }
  if (fontSize != null && fontSize !== 14) {
    if (!Number.isInteger(fontSize) || fontSize < 8 || fontSize > 48) throw new RangeError('Invalid font size');
    p.set('bfSize', String(fontSize));
  }
  if (highlight === false) p.set('bfDiff','0');
  if (align === false) p.set('bfAlign','0');
  if (standard?.some(Boolean)) p.set('bfStandard', [0,1].map(i=>standard[i]?'1':'0').join(''));
  if (expanded === true) p.set('bfExpanded','1');
  url.search = '';
  url.hash = p.toString();
  return url.href;
}

export function readComparisonLink(fragment, baseKey = 'bfBase') {
  const keys = comparisonKeys(baseKey);
  const p = new URLSearchParams(fragment.slice(fragment.indexOf('#') + 1));
  if (keys.some(k=>p.getAll(k).length>1)) return null;
  const primary = p.get(baseKey), secondary = p.get('bfCompare');
  if (!validReference(primary) || !validReference(secondary)) return null;
  const zoom = Number(p.get('bfZoom')), size = Number(p.get('bfSize'));
  const modes = p.get('bfStandard') ?? '';
  return {
    primary, secondary,
    zoom: Number.isInteger(zoom) && zoom >= 10 && zoom <= 300 ? zoom / 100 : undefined,
    fontSize: Number.isInteger(size) && size >= 8 && size <= 48 ? size : 14,
    highlight: p.get('bfDiff') !== '0', align: p.get('bfAlign') !== '0',
    standard: /^[01]{2}$/.test(modes) ? [modes[0]==='1',modes[1]==='1'] : [false,false],
    expanded: p.get('bfExpanded') === '1',
  };
}

export function clearComparisonLink(fragment, baseKey = 'bfBase') {
  const p = new URLSearchParams(fragment.slice(fragment.indexOf('#') + 1));
  for (const k of comparisonKeys(baseKey)) if (k !== baseKey || baseKey === 'bfBase') p.delete(k);
  return p.size ? '#' + p.toString() : '';
}
