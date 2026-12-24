// No global registrations: editors may use different renderers on the same page.
export function createIconRegistry(entries = {}) {
  const icons = new Map(Object.entries(entries));
  return {
    register(key, value) {
      if (!key || value == null) throw new TypeError('Expected an icon key and value');
      icons.set(key, value);
    },
    resolve(key, fallback) {
      return icons.get(key) ?? fallback;
    },
    entries() {
      return Object.fromEntries(icons);
    },
  };
}

export function viewTarget(view, issue) {
  const id = typeof issue === 'string' ? issue : issue.element_id;
  if (!id) return null;
  const lane = view.lanes.find((l) => l.id === id);
  if (lane) return { kind: 'lane', id, source: id };
  const edge = view.edges.find((e) => e.id === id);
  const source = edge?.source ?? id;
  const node = view.nodes.find((n) => n.members.includes(source) || n.descendants?.includes(source));
  if (edge && !edge.omitted) return { kind: 'edge', id, source, node: node?.id };
  return node ? { kind: 'node', id: node.id, source, node: node.id } : null;
}

export function focusViewTarget(root, target) {
  if (!target) return false;
  const attribute = 'data-' + target.kind;
  const match = [...root.querySelectorAll('[data-node],[data-edge],[data-lane]')].find(
    (el) => el.getAttribute(attribute) === target.id,
  );
  if (!match) return false;
  match.scrollIntoView({ block: 'center', inline: 'center' });
  match.focus?.({ preventScroll: true });
  return true;
}

function indexGraph(graph) {
  const index = new Map();
  for (const node of graph.nodes) {
    if (!node.id || index.has(node.id)) throw new TypeError('Expected unique node IDs');
    index.set(node.id, node);
  }
  for (const e of graph.edges)
    if (!index.has(e.source) || !index.has(e.target)) throw new TypeError('Unknown endpoint');
  return index;
}

// Only explicit edits call this transform. The formatter never invokes it.
export function groupProcedures(graph, options = {}) {
  const nodes = indexGraph(graph);
  const blocked = new Set(),
    incoming = new Map(),
    outgoing = new Map();
  const flow = (e) => e.kind === 'sequenceFlow';
  for (const n of graph.nodes) {
    if (!['task', 'manualTask', 'userTask'].includes(n.kind) || n.independent || n.body || n.operation)
      blocked.add(n.id);
    if (n.attachedToRef) blocked.add(n.attachedToRef);
  }
  for (const e of graph.edges) {
    if (flow(e)) {
      if (incoming.has(e.target)) blocked.add(e.target);
      if (outgoing.has(e.source)) blocked.add(e.source);
      incoming.set(e.target, e);
      outgoing.set(e.source, e);
      if (!e.condition && !e.default) continue;
    } else if (e.kind !== 'messageFlow') {
      const a = nodes.get(e.source),
        b = nodes.get(e.target);
      if ([a, b].some((n) => n.kind === 'dataStoreReference')) continue;
      if (options.allowInput && ['dataObject', 'dataObjectReference'].includes(a.kind)) continue;
    }
    blocked.add(e.source);
    blocked.add(e.target);
  }
  const next = new Map(),
    previous = new Set();
  for (const [id, e] of outgoing) {
    const a = nodes.get(id),
      b = nodes.get(e.target);
    if (
      blocked.has(id) ||
      blocked.has(b.id) ||
      a.lane !== b.lane ||
      a.pool !== b.pool ||
      a.system !== b.system
    )
      continue;
    next.set(id, b);
    previous.add(b.id);
  }
  const parents = new Map(),
    reserved = new Set();
  function reserve(scope) {
    for (const item of [...scope.nodes, ...scope.edges]) {
      if (!item.id) continue;
      if (reserved.has(item.id)) throw new TypeError('Duplicate procedure element ID');
      reserved.add(item.id);
      if (item.body) reserve(item.body);
    }
  }
  reserve(graph);
  for (const start of graph.nodes) {
    if (previous.has(start.id) || !next.has(start.id)) continue;
    const steps = [];
    for (let cur = start; cur; cur = next.get(cur.id)) steps.push(cur);
    const id = options.id?.(steps) ?? 'Procedure_' + start.id;
    if (!id || reserved.has(id)) throw new TypeError('Conflicting procedure ID');
    reserved.add(id);
    const parent = {
      id,
      kind: 'subProcess',
      lane: start.lane,
      pool: start.pool,
      name: options.name?.(steps) ?? steps.map((n) => n.name || n.id).join(' – '),
      body: { nodes: steps, edges: [] },
    };
    for (const n of steps) parents.set(n.id, parent);
  }
  if (!parents.size) return graph;
  const edges = [];
  for (const e of graph.edges) {
    const a = parents.get(e.source),
      b = parents.get(e.target);
    if (a && a === b) {
      a.body.edges.push(e);
      continue;
    }
    const edge = { ...e };
    if (a) {
      edge.source = a.id;
      if (!flow(e)) edge.writer = e.source;
    }
    if (b) {
      edge.target = b.id;
      if (!flow(e)) edge.reader = e.target;
    }
    edges.push(edge);
  }
  return {
    ...graph,
    edges,
    nodes: graph.nodes.flatMap((n) => {
      const p = parents.get(n.id);
      return !p ? [n] : p.body.nodes[0] === n ? [p] : [];
    }),
  };
}

export function ungroupProcedure(graph, id) {
  const parent = indexGraph(graph).get(id);
  if (parent?.kind !== 'subProcess' || !parent.body)
    throw new TypeError('Expected an embedded procedure');
  const body = parent.body,
    inner = indexGraph(body);
  if (!inner.size || graph.nodes.some((n) => inner.has(n.id)))
    throw new TypeError('Invalid procedure IDs');
  const flows = body.edges.filter((e) => e.kind === 'sequenceFlow');
  const select = (key, ref) => {
    if (ref && inner.has(ref)) return ref;
    const candidates = body.nodes.filter(
      (n) =>
        !['dataObject', 'dataObjectReference', 'dataStoreReference'].includes(n.kind) &&
        !flows.some((e) => e[key] === n.id),
    );
    if (ref || candidates.length !== 1) throw new TypeError('Ambiguous procedure endpoint');
    return candidates[0].id;
  };
  const edges = graph.edges.map((e) => {
    if (e.kind === 'sequenceFlow' && ((e.source === id && e.writer) || (e.target === id && e.reader)))
      throw new TypeError('A sequence cannot target an internal step');
    const edge = { ...e };
    if (e.source === id) {
      edge.source = select('source', e.writer);
      delete edge.writer;
    }
    if (e.target === id) {
      edge.target = select('target', e.reader);
      delete edge.reader;
    }
    return edge;
  });
  return {
    ...graph,
    nodes: graph.nodes.flatMap((n) =>
      n === parent ? body.nodes.map((step) => ({ ...step, independent: true })) : [n],
    ),
    edges: [...edges, ...body.edges],
  };
}
