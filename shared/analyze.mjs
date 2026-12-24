/**
 * Browser-safe BPMN process structure analysis.
 */

import { inspectDocument } from './inspect.mjs';
import { runValidation } from './validation.mjs';

const MANUAL_TASK_TAGS = new Set(['userTask', 'manualTask']);
const AUTOMATED_TASK_TAGS = new Set(['serviceTask', 'scriptTask', 'businessRuleTask', 'sendTask', 'receiveTask']);
const GATEWAY_TAGS = new Set(['exclusiveGateway', 'parallelGateway', 'inclusiveGateway', 'eventBasedGateway', 'complexGateway']);
const DATA_TAGS = new Set(['dataObject', 'dataObjectReference', 'dataStore', 'dataStoreReference', 'dataInput', 'dataOutput']);

function detectCycles(adjacency) {
  const visited = new Set();
  const stack = new Set();
  const path = [];
  const cycles = [];
  const seenKeys = new Set();

  function dfs(node) {
    visited.add(node);
    stack.add(node);
    path.push(node);

    for (const next of adjacency.get(node) ?? []) {
      if (!visited.has(next)) {
        dfs(next);
      } else if (stack.has(next)) {
        const idx = path.indexOf(next);
        if (idx >= 0) {
          const cycle = path.slice(idx);
          const key = [...cycle].sort().join('->');
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            cycles.push([...cycle, next]);
          }
        }
      }
    }

    path.pop();
    stack.delete(node);
  }

  for (const node of adjacency.keys()) {
    if (!visited.has(node)) dfs(node);
  }
  return cycles;
}

export async function analyzeDocument(api, doc, { preset = 'recommended', palette = [], revision = undefined } = {}) {
  const summary = inspectDocument(api, doc, { detail: 'semantic', revision });
  const validation = await runValidation(api, doc, {
    preset,
    strict: false,
    semantics: true,
    diagram: true,
    appearance: false,
    schema: false,
  });

  const nodeById = new Map(summary.nodes.map((n) => [n.id, n]));
  const adjacency = new Map();
  const incomingCount = new Map();
  const outgoingCount = new Map();

  for (const node of summary.nodes) {
    if (!DATA_TAGS.has(node.tag) && node.tag !== 'textAnnotation' && node.tag !== 'group') {
      adjacency.set(node.id, []);
      incomingCount.set(node.id, 0);
      outgoingCount.set(node.id, 0);
    }
  }

  const laneHandoffs = [];
  for (const flow of summary.flows) {
    if (flow.tag === 'sequenceFlow' && flow.sourceRef && flow.targetRef) {
      if (adjacency.has(flow.sourceRef)) {
        adjacency.get(flow.sourceRef).push(flow.targetRef);
        outgoingCount.set(flow.sourceRef, (outgoingCount.get(flow.sourceRef) ?? 0) + 1);
      }
      if (incomingCount.has(flow.targetRef)) {
        incomingCount.set(flow.targetRef, (incomingCount.get(flow.targetRef) ?? 0) + 1);
      }
      const src = nodeById.get(flow.sourceRef);
      const tgt = nodeById.get(flow.targetRef);
      if (src?.laneId && tgt?.laneId && src.laneId !== tgt.laneId) {
        laneHandoffs.push({
          flowId: flow.id,
          sourceId: src.id,
          sourceLaneId: src.laneId,
          targetId: tgt.id,
          targetLaneId: tgt.laneId,
        });
      }
    }
  }

  const startNodes = summary.nodes.filter((n) => n.tag === 'startEvent').map((n) => n.id);
  const reachable = new Set(startNodes);
  const queue = [...startNodes];
  while (queue.length > 0) {
    const cur = queue.shift();
    for (const next of adjacency.get(cur) ?? []) {
      if (!reachable.has(next)) {
        reachable.add(next);
        queue.push(next);
      }
    }
  }

  const unreachableNodes = startNodes.length > 0
    ? [...adjacency.keys()].filter((id) => !reachable.has(id) && !nodeById.get(id)?.attachedToRef)
    : [];

  const loops = detectCycles(adjacency);
  const manualTasks = summary.nodes.filter((n) => MANUAL_TASK_TAGS.has(n.tag)).map((n) => ({ id: n.id, tag: n.tag, name: n.name }));
  const automatedTasks = summary.nodes.filter((n) => AUTOMATED_TASK_TAGS.has(n.tag)).map((n) => ({ id: n.id, tag: n.tag, name: n.name }));
  const genericTasks = summary.nodes.filter((n) => n.tag === 'task').map((n) => ({ id: n.id, tag: n.tag, name: n.name }));
  const gateways = summary.nodes.filter((n) => GATEWAY_TAGS.has(n.tag)).map((n) => ({
    id: n.id,
    tag: n.tag,
    name: n.name,
    incoming: incomingCount.get(n.id) ?? 0,
    outgoing: outgoingCount.get(n.id) ?? 0,
  }));

  const dataArtifacts = summary.nodes.filter((n) => DATA_TAGS.has(n.tag)).map((n) => ({ id: n.id, tag: n.tag, name: n.name }));
  const dataAssociations = summary.flows
    .filter((f) => f.tag === 'dataInputAssociation' || f.tag === 'dataOutputAssociation')
    .map((f) => ({ id: f.id, tag: f.tag, sourceRef: f.sourceRef, targetRef: f.targetRef }));

  const customPaletteMatches = [];
  if (Array.isArray(palette) && palette.length > 0) {
    const elements = doc.model?.elements ?? [];
    for (const el of elements) {
      if (!el.id) continue;
      for (const item of palette) {
        const ns = item.extensionNamespace ?? item.extensions?.[0]?.namespace;
        if (!ns) continue;
        const hasExt = elements.some((child) => {
          if (child.parent === undefined) return false;
          const parentEl = elements[child.parent];
          if (!parentEl || parentEl.tag !== 'extensionElements') return false;
          const ownerEl = parentEl.parent !== undefined ? elements[parentEl.parent] : null;
          if (!ownerEl || ownerEl.id !== el.id) return false;
          return (child.attributes ?? []).some((a) => a.value === ns || a.value === item.id) || child.uri === ns || child.namespace === ns;
        });
        if (hasExt) {
          customPaletteMatches.push({ elementId: el.id, paletteId: item.id, label: item.label ?? item.id });
        }
      }
    }
  }

  return {
    ok: true,
    revision: summary.revision,
    metrics: {
      processes: summary.counts.processes,
      participants: summary.counts.participants,
      lanes: summary.counts.lanes,
      nodes: summary.counts.nodes,
      flows: summary.counts.flows,
      manualTasks: manualTasks.length,
      automatedTasks: automatedTasks.length,
      genericTasks: genericTasks.length,
      gateways: gateways.length,
      laneHandoffs: laneHandoffs.length,
      loops: loops.length,
      unreachableNodes: unreachableNodes.length,
      dataArtifacts: dataArtifacts.length,
      dataAssociations: dataAssociations.length,
      customPaletteMatches: customPaletteMatches.length,
    },
    laneHandoffs,
    manualTasks,
    automatedTasks,
    gateways,
    loops,
    unreachableNodes,
    dataIO: { artifacts: dataArtifacts, associations: dataAssociations },
    ...(palette.length > 0 ? { customPaletteMatches } : {}),
    diagnostics: validation.diagnostics,
    validationSummary: validation.counts,
  };
}
