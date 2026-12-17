// Local gateway probes. No assumption that an incoming token can reach a
// gateway, no engine-specific ordering when exclusive conditions overlap.
const MODEL = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const attr = (e, name) => e.attributes.find(a => !a.uri && a.name === name)?.value;

export function branchSamples(document, location, results) {
  const { elements } = document.model;
  const active = new Set(), gateways = new Map(), flows = new Map();
  const byOwner = new Map();
  for (const result of results) {
    if (result.role === 'conditionExpression') byOwner.set(result.element_id, result);
  }
  for (const [i, e] of elements.entries()) {
    if (e.uri !== MODEL || (i && !active.has(e.parent)) ||
        ['bpmn:ExtensionElements', 'bpmn:Documentation'].includes(e.type_name)) continue;
    active.add(i);
    if (e.id && ['bpmn:ExclusiveGateway', 'bpmn:InclusiveGateway'].includes(e.type_name)) {
      gateways.set(e.id, { e, edges: [] });
    } else if (e.type_name === 'bpmn:SequenceFlow') {
      flows.set(i, { e, condition: false });
    } else if (flows.has(e.parent) && e.tag.split(':').pop() === 'conditionExpression') {
      flows.get(e.parent).condition = e.id || elements[e.parent].id || '';
    }
  }
  for (const edge of flows.values()) {
    const gateway = gateways.get(attr(edge.e, 'sourceRef'));
    if (gateway && gateway.e.parent === edge.e.parent) gateway.edges.push(edge);
  }
  const rows = [];
  for (const { e, edges } of gateways.values()) {
    if (edges.length < 2) continue;
    const fallback = attr(e, 'default');
    const matches = [];
    let unknown = false;
    for (const edge of edges) {
      if (!edge.e.id) { unknown = true; continue; }
      if (edge.e.id === fallback) continue;
      if (edge.condition === false) { matches.push(edge.e.id); continue; }
      const result = byOwner.get(edge.condition);
      if (result?.status !== 'evaluated' || typeof result.value !== 'boolean') unknown = true;
      else if (result.value) matches.push(edge.e.id);
    }
    const canDefault = fallback && edges.some(edge => edge.e.id === fallback);
    const status = unknown ? 'unknown'
      : e.type_name === 'bpmn:ExclusiveGateway' && matches.length > 1 ? 'overlap'
      : matches.length ? 'matched' : canDefault ? 'default' : 'none';
    rows.push({ location, element_id: e.id, status, matches,
      selected: status === 'default' ? [fallback] : status === 'matched' ? [...matches] : [] });
  }
  return rows;
}
