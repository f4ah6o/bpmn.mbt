import { readBpmnSource } from '../io.mjs';

function attrMap(element) {
  const map = {};
  for (const attr of element.attributes ?? []) {
    map[attr.name] = attr.value;
  }
  return map;
}

function buildSummary(doc, detailedDiagrams, { file, revision }) {
  const elements = doc.model?.elements ?? [];
  const references = doc.model?.references ?? [];

  const byIndex = new Map();
  for (let i = 0; i < elements.length; i += 1) {
    byIndex.set(i, elements[i]);
  }

  const laneMembership = new Map();
  for (const ref of references) {
    if (ref.property === 'flowNodeRef' && ref.target !== undefined) {
      const owner = byIndex.get(ref.owner);
      const target = byIndex.get(ref.target);
      if (owner?.id && target?.id) {
        laneMembership.set(target.id, owner.id);
      }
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
        shapeById.set(shape.id, {
          diagramKey: entry.diagram_key,
          diKey: shapeKeys[i],
          diId: shape.di_id,
          bounds: shape.bounds,
        });
      }
    }
    const edges = entry.drawing?.edges ?? [];
    const edgeKeys = entry.edge_keys ?? [];
    for (let i = 0; i < edges.length; i += 1) {
      const edge = edges[i];
      if (!edgeById.has(edge.id)) {
        edgeById.set(edge.id, {
          diagramKey: entry.diagram_key,
          diKey: edgeKeys[i],
          waypoints: edge.points?.length ?? 0,
        });
      }
    }
  }

  const processes = [];
  const collaborations = [];
  const participants = [];
  const lanes = [];
  const nodes = [];
  const flows = [];

  const flowTags = new Set(['sequenceFlow', 'messageFlow', 'association', 'dataInputAssociation', 'dataOutputAssociation']);
  const structuralTags = new Set([
    'definitions', 'process', 'collaboration', 'participant', 'laneSet', 'lane',
    'BPMNDiagram', 'BPMNPlane', 'BPMNShape', 'BPMNEdge', 'BPMNLabel', 'BPMNLabelStyle',
    'Bounds', 'waypoint', 'incoming', 'outgoing', 'flowNodeRef', 'documentation',
    'conditionExpression', 'extensionElements', 'ioSpecification', 'inputSet', 'outputSet',
  ]);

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
      processes.push({
        id: el.id ?? null,
        name: attrs.name ?? null,
        isExecutable: attrs.isExecutable ?? null,
      });
    } else if (el.tag === 'collaboration') {
      collaborations.push({ id: el.id ?? null });
    } else if (el.tag === 'participant') {
      participants.push({
        id: el.id ?? null,
        name: attrs.name ?? null,
        processRef: attrs.processRef ?? null,
        di: el.id ? shapeById.get(el.id) ?? null : null,
      });
    } else if (el.tag === 'lane') {
      lanes.push({
        id: el.id ?? null,
        name: attrs.name ?? null,
        parentId: parentEl?.id ?? null,
        di: el.id ? shapeById.get(el.id) ?? null : null,
      });
    } else if (flowTags.has(el.tag)) {
      const flowEntry = {
        id: el.id ?? null,
        tag: el.tag,
        name: attrs.name ?? null,
        sourceRef: attrs.sourceRef ?? null,
        targetRef: attrs.targetRef ?? null,
        parentId: parentEl?.id ?? null,
        di: el.id ? edgeById.get(el.id) ?? null : null,
      };
      if (conditionByParent.has(i)) {
        flowEntry.condition = conditionByParent.get(i);
      }
      flows.push(flowEntry);
    } else if (el.id && !structuralTags.has(el.tag) && !el.tag.startsWith('BPMN')) {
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

  return {
    ok: true,
    file,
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
}

export async function runInspect(api, args) {
  let filePath;
  let mode = 'summary';

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--summary') {
      mode = 'summary';
    } else if (arg === '--full') {
      mode = 'full';
    } else if (arg === '--format' && i + 1 < args.length) {
      mode = args[++i];
      if (!['summary', 'full'].includes(mode)) {
        return { exitCode: 2, error: `Invalid --format "${mode}". Expected "summary" or "full".` };
      }
    } else if (arg.startsWith('-')) {
      return { exitCode: 2, error: `Unknown option for inspect: ${arg}` };
    } else if (!filePath) {
      filePath = arg;
    } else {
      return { exitCode: 2, error: `Unexpected argument for inspect: ${arg}` };
    }
  }

  if (!filePath) {
    return { exitCode: 2, error: 'Usage: bpmn inspect <file> [--summary|--full]' };
  }

  const { xml, revision } = await readBpmnSource(filePath);
  const parsed = api.parse(xml);

  // Use public Editor.state, Document.model, and drawDetailed (never assuming snapshot()).
  const editor = api.createEditor(parsed, { historyLimit: 0 });
  let state;
  const detailedDiagrams = [];
  try {
    state = editor.state();
    const first = api.drawDetailed(state);
    detailedDiagrams.push(first);
    const keys = first.diagram_keys ?? [];
    for (const key of keys) {
      if (key !== first.diagram_key) {
        detailedDiagrams.push(api.drawDetailed(state, key));
      }
    }
  } finally {
    editor.dispose();
  }

  if (mode === 'full') {
    return {
      exitCode: 0,
      output: {
        ok: true,
        file: filePath,
        revision,
        diagramIds: state.diagramIds,
        diagnostics: state.diagnostics,
        model: state.model,
        diagrams: detailedDiagrams,
      },
    };
  }

  return {
    exitCode: 0,
    output: buildSummary(state, detailedDiagrams, { file: filePath, revision }),
  };
}
