/**
 * Browser-safe BPMN document inspection (summary, semantic, geometry, full).
 */

import { computeRevision } from './revision.mjs';

function attrMap(element) {
  const map = {};
  for (const attr of element.attributes ?? []) map[attr.name] = attr.value;
  return map;
}

const FLOW_TAGS = new Set([
  'sequenceFlow', 'messageFlow', 'association', 'dataInputAssociation', 'dataOutputAssociation',
]);

const STRUCTURAL_TAGS = new Set([
  'definitions', 'process', 'collaboration', 'participant', 'laneSet', 'lane',
  'BPMNDiagram', 'BPMNPlane', 'BPMNShape', 'BPMNEdge', 'BPMNLabel', 'BPMNLabelStyle',
  'Bounds', 'waypoint', 'incoming', 'outgoing', 'flowNodeRef', 'documentation',
  'conditionExpression', 'extensionElements', 'ioSpecification', 'inputSet', 'outputSet',
]);

export function collectDetailedDiagrams(api, doc, { diagramKey } = {}) {
  const detailedDiagrams = [];
  const first = diagramKey !== undefined ? api.drawDetailed(doc, diagramKey) : api.drawDetailed(doc);
  detailedDiagrams.push(first);
  if (diagramKey === undefined) {
    for (const key of first.diagram_keys ?? []) {
      if (key !== first.diagram_key) detailedDiagrams.push(api.drawDetailed(doc, key));
    }
  }
  return detailedDiagrams;
}

export function buildInspectSummary(doc, detailedDiagrams, { file = undefined, revision = undefined, elementId = undefined } = {}) {
  const elements = doc.model?.elements ?? [];
  const references = doc.model?.references ?? [];

  const byIndex = new Map();
  for (let i = 0; i < elements.length; i += 1) byIndex.set(i, elements[i]);

  const laneMembership = new Map();
  for (const ref of references) {
    if (ref.property === 'flowNodeRef' && ref.target !== undefined) {
      const owner = byIndex.get(ref.owner);
      const target = byIndex.get(ref.target);
      if (owner?.id && target?.id) laneMembership.set(target.id, owner.id);
    }
  }

  const shapeById = new Map();
  const edgeById = new Map();
  for (const entry of detailedDiagrams) {
    const shapes = entry.drawing?.shapes ?? [];
    const shapeKeys = entry.shape_keys ?? [];
    for (let i = 0; i < shapes.length; i += 1) {
      const shape = shapes[i];
      if (!shapeById.has(shape.id)) {
        shapeById.set(shape.id, { diagramKey: entry.diagram_key, diKey: shapeKeys[i], diId: shape.di_id, bounds: shape.bounds });
      }
    }
    const edges = entry.drawing?.edges ?? [];
    const edgeKeys = entry.edge_keys ?? [];
    for (let i = 0; i < edges.length; i += 1) {
      const edge = edges[i];
      if (!edgeById.has(edge.id)) {
        edgeById.set(edge.id, { diagramKey: entry.diagram_key, diKey: edgeKeys[i], waypoints: edge.points?.length ?? 0 });
      }
    }
  }

  const processes = [];
  const collaborations = [];
  const participants = [];
  const lanes = [];
  const nodes = [];
  const flows = [];

  const conditionByParent = new Map();
  for (const el of elements) {
    if (el.tag === 'conditionExpression' && el.parent !== undefined) {
      conditionByParent.set(el.parent, el.text?.trim() ?? '');
    }
  }

  for (let i = 0; i < elements.length; i += 1) {
    const el = elements[i];
    const attrs = attrMap(el);
    const parentEl = el.parent !== undefined ? byIndex.get(el.parent) : undefined;

    if (el.tag === 'process') {
      processes.push({ id: el.id ?? null, name: attrs.name ?? null, isExecutable: attrs.isExecutable ?? null });
    } else if (el.tag === 'collaboration') {
      collaborations.push({ id: el.id ?? null });
    } else if (el.tag === 'participant') {
      participants.push({ id: el.id ?? null, name: attrs.name ?? null, processRef: attrs.processRef ?? null, di: el.id ? shapeById.get(el.id) ?? null : null });
    } else if (el.tag === 'lane') {
      lanes.push({ id: el.id ?? null, name: attrs.name ?? null, parentId: parentEl?.id ?? null, di: el.id ? shapeById.get(el.id) ?? null : null });
    } else if (FLOW_TAGS.has(el.tag)) {
      const flowEntry = {
        id: el.id ?? null,
        tag: el.tag,
        name: attrs.name ?? null,
        sourceRef: attrs.sourceRef ?? null,
        targetRef: attrs.targetRef ?? null,
        parentId: parentEl?.id ?? null,
        di: el.id ? edgeById.get(el.id) ?? null : null,
      };
      if (conditionByParent.has(i)) flowEntry.condition = conditionByParent.get(i);
      flows.push(flowEntry);
    } else if (el.id && !STRUCTURAL_TAGS.has(el.tag) && !el.tag.startsWith('BPMN')) {
      nodes.push({
        id: el.id,
        tag: el.tag,
        typeName: el.type_name,
        name: attrs.name ?? null,
        parentId: parentEl?.id ?? null,
        laneId: laneMembership.get(el.id) ?? null,
        ...(attrs.attachedToRef ? { attachedToRef: attrs.attachedToRef } : {}),
        ...(attrs.default ? { defaultFlow: attrs.default } : {}),
        di: shapeById.get(el.id) ?? null,
      });
    }
  }

  const base = {
    ok: true,
    ...(file !== undefined ? { file } : {}),
    revision,
    diagramIds: doc.diagramIds ?? [],
    counts: {
      elements: elements.length,
      processes: processes.length,
      collaborations: collaborations.length,
      participants: participants.length,
      lanes: lanes.length,
      nodes: nodes.length,
      flows: flows.length,
      diagrams: detailedDiagrams.length,
    },
    processes,
    collaborations,
    participants,
    lanes,
    nodes,
    flows,
    diagnostics: doc.diagnostics ?? [],
  };

  if (elementId !== undefined) {
    const matched = nodes.find((n) => n.id === elementId)
      ?? flows.find((f) => f.id === elementId)
      ?? lanes.find((l) => l.id === elementId)
      ?? participants.find((p) => p.id === elementId)
      ?? null;
    const rawElement = elements.find((el) => el.id === elementId) ?? null;
    return {
      ok: true,
      ...(file !== undefined ? { file } : {}),
      revision,
      elementId,
      found: Boolean(rawElement),
      element: matched ?? (rawElement ? { id: rawElement.id, tag: rawElement.tag, typeName: rawElement.type_name, attributes: attrMap(rawElement) } : null),
      raw: rawElement,
    };
  }

  return base;
}

export function inspectDocument(api, doc, {
  detail = 'summary',
  diagramKey = undefined,
  elementId = undefined,
  file = undefined,
  revision = undefined,
} = {}) {
  const rev = revision ?? computeRevision(api.stringify(doc));
  const detailedDiagrams = collectDetailedDiagrams(api, doc, { diagramKey });

  if (detail === 'full') {
    return {
      ok: true,
      ...(file !== undefined ? { file } : {}),
      revision: rev,
      diagramIds: doc.diagramIds ?? [],
      diagnostics: doc.diagnostics ?? [],
      model: doc.model,
      diagrams: detailedDiagrams,
    };
  }

  if (detail === 'geometry') {
    return {
      ok: true,
      ...(file !== undefined ? { file } : {}),
      revision: rev,
      diagramIds: doc.diagramIds ?? [],
      diagrams: detailedDiagrams.map((entry) => ({
        diagramKey: entry.diagram_key,
        shapes: (entry.drawing?.shapes ?? []).map((shape, idx) => ({
          id: shape.id,
          diKey: entry.shape_keys?.[idx] ?? null,
          diId: shape.di_id ?? null,
          bounds: shape.bounds,
        })).filter((s) => elementId === undefined || s.id === elementId),
        edges: (entry.drawing?.edges ?? []).map((edge, idx) => ({
          id: edge.id,
          diKey: entry.edge_keys?.[idx] ?? null,
          points: edge.points ?? [],
        })).filter((e) => elementId === undefined || e.id === elementId),
      })),
    };
  }

  const summary = buildInspectSummary(doc, detailedDiagrams, { file, revision: rev, elementId });
  if (detail === 'semantic' && elementId === undefined) {
    return {
      ...summary,
      participants: summary.participants.map(({ di: _di, ...rest }) => rest),
      lanes: summary.lanes.map(({ di: _di, ...rest }) => rest),
      nodes: summary.nodes.map(({ di: _di, ...rest }) => rest),
      flows: summary.flows.map(({ di: _di, ...rest }) => rest),
    };
  }

  return summary;
}
