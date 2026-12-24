import { atomicWriteText, readBpmnSource } from '../io.mjs';
import { diffDocuments } from '../../shared/diff-summary.mjs';

const VALID_MODES = ['static', 'autoplay', 'interactive'];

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
    const result = diffDocuments(api, null, null, { mode: 'xml', beforeXml: beforeSrc.xml, afterXml: afterSrc.xml });
    if (outputPath) {
      await atomicWriteText(outputPath, `${result.text}\n`);
    }
    return { exitCode: 0, text: result.text };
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

  const output = diffDocuments(api, beforeDoc, afterDoc, {
    mode,
    beforeMeta: { file: beforePath },
    afterMeta: { file: afterPath },
    beforeRevision: beforeSrc.revision,
    afterRevision: afterSrc.revision,
  });

  if (outputPath) {
    await atomicWriteText(outputPath, `${JSON.stringify(output, null, 2)}\n`);
  }
  return { exitCode: 0, output };
}
