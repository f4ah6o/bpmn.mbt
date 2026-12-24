/**
 * Browser-safe BPMN diff summary and formatting.
 */

import { computeRevision } from './revision.mjs';

function indexElementsById(doc) {
  const map = new Map();
  for (const el of doc.model?.elements ?? []) {
    if (!el.id) continue;
    const nameAttr = (el.attributes ?? []).find((a) => a.name === 'name')?.value ?? null;
    map.set(el.id, { id: el.id, tag: el.tag, typeName: el.type_name, name: nameAttr });
  }
  return map;
}

export function buildDiffSummary(api, beforeDoc, afterDoc, {
  beforeMeta = undefined,
  afterMeta = undefined,
  beforeRevision = undefined,
  afterRevision = undefined,
} = {}) {
  const detailed = api.diffDetailed(beforeDoc, afterDoc);
  const beforeIndex = indexElementsById(beforeDoc);
  const afterIndex = indexElementsById(afterDoc);

  const added = detailed.added.map((id) => afterIndex.get(id) ?? { id, tag: null, typeName: null, name: null });
  const removed = detailed.removed.map((id) => beforeIndex.get(id) ?? { id, tag: null, typeName: null, name: null });
  const semantic = detailed.semantic.map((change) => ({
    id: change.id,
    name: afterIndex.get(change.id)?.name ?? beforeIndex.get(change.id)?.name ?? null,
    property: change.property,
    before: change.before,
    after: change.after,
  }));
  const geometry = detailed.geometry.map((change) => ({
    id: change.id,
    diagramId: change.diagram_id,
    diKind: change.di_kind,
    diKey: change.di_key,
    ...(change.di_id ? { diId: change.di_id } : {}),
    property: change.property,
    before: change.before,
    after: change.after,
  }));

  const changed = added.length > 0 || removed.length > 0 || semantic.length > 0 || geometry.length > 0;
  const beforeRev = beforeRevision ?? computeRevision(api.stringify(beforeDoc));
  const afterRev = afterRevision ?? computeRevision(api.stringify(afterDoc));

  return {
    ok: true,
    before: { ...(beforeMeta ?? {}), revision: beforeRev },
    after: { ...(afterMeta ?? {}), revision: afterRev },
    changed,
    counts: { added: added.length, removed: removed.length, semantic: semantic.length, geometry: geometry.length },
    added,
    removed,
    semantic,
    geometry,
  };
}

export function diffDocuments(api, beforeDoc, afterDoc, {
  mode = 'summary',
  beforeXml = undefined,
  afterXml = undefined,
  beforeMeta = undefined,
  afterMeta = undefined,
  beforeRevision = undefined,
  afterRevision = undefined,
} = {}) {
  if (mode === 'xml') {
    const leftXml = beforeXml ?? api.stringify(beforeDoc);
    const rightXml = afterXml ?? api.stringify(afterDoc);
    const lines = api.diffXml(leftXml, rightXml);
    return { ok: true, mode: 'xml', changed: lines.some((line) => line.startsWith('+') || line.startsWith('-')), lines, text: lines.join('\n') };
  }
  if (mode === 'di-identity') return api.diffDetailed(beforeDoc, afterDoc);
  if (mode === 'standard') return api.diff(beforeDoc, afterDoc);

  const summary = buildDiffSummary(api, beforeDoc, afterDoc, { beforeMeta, afterMeta, beforeRevision, afterRevision });
  if (mode === 'semantic') {
    return {
      ...summary,
      mode: 'semantic',
      geometry: [],
      counts: { ...summary.counts, geometry: 0 },
      changed: summary.added.length > 0 || summary.removed.length > 0 || summary.semantic.length > 0,
    };
  }
  return summary;
}
