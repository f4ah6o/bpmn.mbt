import { atomicWriteText, readBpmnSource } from '../io.mjs';

const VALID_MODES = ['static', 'autoplay', 'interactive'];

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

function parsePositiveNumber(flag, raw) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`Invalid numeric value for ${flag}: "${raw}".`);
  }
  return value;
}

export async function runDiff(api, args) {
  let beforePath;
  let afterPath;
  let mode = 'standard';
  let format = 'json';
  let outputPath;
  let animationMode;
  let duration;
  let speed;
  let repeat;
  let reducedMotion;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--summary') {
      mode = 'summary';
    } else if (arg === '--di-identity') {
      mode = 'di-identity';
    } else if (arg === '--xml') {
      mode = 'xml';
    } else if (arg === '--format' && i + 1 < args.length) {
      format = args[++i];
      if (!['json', 'svg'].includes(format)) {
        return { exitCode: 2, error: `Unsupported --format "${format}" for diff. Expected "json" or "svg".` };
      }
    } else if ((arg === '-o' || arg === '--output') && i + 1 < args.length) {
      outputPath = args[++i];
    } else if (arg === '--animation' && i + 1 < args.length) {
      animationMode = args[++i];
      if (!VALID_MODES.includes(animationMode)) {
        return { exitCode: 2, error: `Invalid --animation "${animationMode}". Expected one of: ${VALID_MODES.join(', ')}.` };
      }
    } else if (arg === '--duration' && i + 1 < args.length) {
      duration = parsePositiveNumber('--duration', args[++i]);
    } else if (arg === '--speed' && i + 1 < args.length) {
      speed = parsePositiveNumber('--speed', args[++i]);
    } else if (arg === '--repeat') {
      repeat = true;
    } else if (arg === '--no-repeat') {
      repeat = false;
    } else if (arg === '--reduced-motion') {
      reducedMotion = true;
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
    return {
      exitCode: 2,
      error: 'Usage: bpmn diff <before> <after> [--summary|--di-identity|--xml|--format json|svg] [--animation static|autoplay|interactive] [--duration MS] [--speed N] [--repeat|--no-repeat] [--reduced-motion] [-o FILE]',
    };
  }

  const [beforeSrc, afterSrc] = await Promise.all([
    readBpmnSource(beforePath),
    readBpmnSource(afterPath),
  ]);

  if (mode === 'xml') {
    const lines = api.diffXml(beforeSrc.xml, afterSrc.xml);
    const text = lines.join('\n');
    if (outputPath) {
      await atomicWriteText(outputPath, `${text}\n`);
    }
    return { exitCode: 0, text };
  }

  const beforeDoc = api.parse(beforeSrc.xml);
  const afterDoc = api.parse(afterSrc.xml);

  if (format === 'svg') {
    const options = {};
    if (animationMode !== undefined) options.mode = animationMode;
    const animation = {};
    if (duration !== undefined) animation.duration = duration;
    if (speed !== undefined) animation.speed = speed;
    if (repeat !== undefined) animation.repeat = repeat;
    if (reducedMotion !== undefined) animation.reducedMotion = reducedMotion;
    if (Object.keys(animation).length > 0) options.animation = animation;

    const svg = api.renderDiffSvg(beforeDoc, afterDoc, options);
    if (outputPath) {
      await atomicWriteText(outputPath, svg);
      return {
        exitCode: 0,
        output: {
          ok: true,
          before: { file: beforePath, revision: beforeSrc.revision },
          after: { file: afterPath, revision: afterSrc.revision },
          format: 'svg',
          derivedArtifact: 'svg',
          outputFile: outputPath,
          bytes: Buffer.byteLength(svg, 'utf8'),
        },
      };
    }
    return { exitCode: 0, text: svg };
  }

  async function jsonResult(output) {
    if (outputPath) await atomicWriteText(outputPath, JSON.stringify(output, null, 2) + '\n');
    return { exitCode: 0, output };
  }

  if (mode === 'di-identity') {
    const detailed = api.diffDetailed(beforeDoc, afterDoc);
    return jsonResult(detailed);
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
    return jsonResult({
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
    });
  }

  const standard = api.diff(beforeDoc, afterDoc);
  return jsonResult(standard);
}
