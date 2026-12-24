import { readBpmnSource } from '../io.mjs';

function indexElementsById(doc) {
  const map = new Map();
  for (const el of doc.model?.elements ?? []) {
    if (!el.id) continue;
    const nameAttr = (el.attributes ?? []).find((a) => a.name === 'name')?.value ?? null;
    map.set(el.id, {
      id: el.id,
      tag: el.tag,
      typeName: el.type_name,
      name: nameAttr,
    });
  }
  return map;
}

export async function runDiff(api, args) {
  let beforePath;
  let afterPath;
  let mode = 'standard';

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--summary') {
      mode = 'summary';
    } else if (arg === '--di-identity') {
      mode = 'di-identity';
    } else if (arg === '--xml') {
      mode = 'xml';
    } else if (arg === '--format' && i + 1 < args.length) {
      const fmt = args[++i];
      if (fmt !== 'json') {
        return { exitCode: 2, error: `Unsupported --format "${fmt}" for diff in M1B. Expected "json".` };
      }
    } else if (arg.startsWith('-')) {
      return { exitCode: 2, error: `Unknown option for diff: ${arg}` };
    } else if (!beforePath) {
      beforePath = arg;
    } else if (!afterPath) {
      afterPath = arg;
    } else {
      return { exitCode: 2, error: `Unexpected argument for diff: ${arg}` };
    }
  }

  if (!beforePath || !afterPath) {
    return { exitCode: 2, error: 'Usage: bpmn diff <before> <after> [--summary|--di-identity|--xml]' };
  }

  const [beforeSrc, afterSrc] = await Promise.all([
    readBpmnSource(beforePath),
    readBpmnSource(afterPath),
  ]);

  if (mode === 'xml') {
    const lines = api.diffXml(beforeSrc.xml, afterSrc.xml);
    return { exitCode: 0, text: lines.join('\n') };
  }

  const beforeDoc = api.parse(beforeSrc.xml);
  const afterDoc = api.parse(afterSrc.xml);

  if (mode === 'di-identity') {
    const detailed = api.diffDetailed(beforeDoc, afterDoc);
    return { exitCode: 0, output: detailed };
  }

  if (mode === 'summary') {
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
    return {
      exitCode: 0,
      output: {
        ok: true,
        before: { file: beforePath, revision: beforeSrc.revision },
        after: { file: afterPath, revision: afterSrc.revision },
        changed,
        counts: {
          added: added.length,
          removed: removed.length,
          semantic: semantic.length,
          geometry: geometry.length,
        },
        added,
        removed,
        semantic,
        geometry,
      },
    };
  }

  const standard = api.diff(beforeDoc, afterDoc);
  return { exitCode: 0, output: standard };
}
