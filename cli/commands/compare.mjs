import { readFile } from 'node:fs/promises';
import { atomicWriteText, readBpmnSource } from '../io.mjs';

const VALID_FORMATS = ['json', 'md', 'svg'];

function parseFiniteNumber(flag, raw) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`Invalid numeric value for ${flag}: "${raw}".`);
  }
  return value;
}

export async function runCompare(api, args) {
  let asIsPath;
  let toBePath;
  let asIsConfigPath;
  let toBeConfigPath;
  let mappingPath;
  let effortPath;
  let monthlyVolume;
  let hourlyRate;
  let currency;
  let format = 'json';
  let matchByLabel = true;
  let outputPath;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--as-is-config' && i + 1 < args.length) {
      asIsConfigPath = args[++i];
    } else if (arg === '--to-be-config' && i + 1 < args.length) {
      toBeConfigPath = args[++i];
    } else if (arg === '--mapping' && i + 1 < args.length) {
      mappingPath = args[++i];
    } else if (arg === '--effort' && i + 1 < args.length) {
      effortPath = args[++i];
    } else if (arg === '--monthly-volume' && i + 1 < args.length) {
      monthlyVolume = parseFiniteNumber('--monthly-volume', args[++i]);
    } else if (arg === '--hourly-rate' && i + 1 < args.length) {
      hourlyRate = parseFiniteNumber('--hourly-rate', args[++i]);
    } else if (arg === '--currency' && i + 1 < args.length) {
      currency = args[++i];
    } else if (arg === '--format' && i + 1 < args.length) {
      format = args[++i];
      if (!VALID_FORMATS.includes(format)) {
        return { exitCode: 2, error: `Invalid --format "${format}" for compare. Expected one of: ${VALID_FORMATS.join(', ')}.` };
      }
    } else if (arg === '--no-label-match') {
      matchByLabel = false;
    } else if ((arg === '-o' || arg === '--output') && i + 1 < args.length) {
      outputPath = args[++i];
    } else if (arg.startsWith('-')) {
      return { exitCode: 2, error: `Unknown option for compare: ${arg}` };
    } else if (!asIsPath) {
      asIsPath = arg;
    } else if (!toBePath) {
      toBePath = arg;
    } else {
      return { exitCode: 2, error: `Unexpected argument for compare: ${arg}` };
    }
  }

  if (!asIsPath || !toBePath) {
    return {
      exitCode: 2,
      error: 'Usage: bpmn compare <as-is> <to-be> [--as-is-config FILE] [--to-be-config FILE] [--mapping FILE] [--effort FILE] [--monthly-volume N] [--hourly-rate N] [--currency CODE] [--format json|md|svg] [--no-label-match] [-o FILE]',
    };
  }

  const [asIsSrc, toBeSrc] = await Promise.all([
    readBpmnSource(asIsPath),
    readBpmnSource(toBePath),
  ]);

  const options = {};
  if (!matchByLabel) options.matchByLabel = false;
  if (asIsConfigPath) options.asIsConfig = JSON.parse(await readFile(asIsConfigPath, 'utf8'));
  if (toBeConfigPath) options.toBeConfig = JSON.parse(await readFile(toBeConfigPath, 'utf8'));
  if (mappingPath) {
    const rawMapping = JSON.parse(await readFile(mappingPath, 'utf8'));
    options.mapping = Array.isArray(rawMapping) ? rawMapping : rawMapping?.mapping;
  }

  let effort;
  if (effortPath) {
    effort = JSON.parse(await readFile(effortPath, 'utf8'));
  }
  if (monthlyVolume !== undefined || hourlyRate !== undefined || currency !== undefined) {
    effort = { ...(effort ?? {}) };
    if (monthlyVolume !== undefined) effort.monthlyVolume = monthlyVolume;
    if (hourlyRate !== undefined) effort.hourlyRate = hourlyRate;
    if (currency !== undefined) effort.currency = currency;
  }
  if (effort !== undefined) options.effort = effort;

  const asIsDoc = api.parse(asIsSrc.xml);
  const toBeDoc = api.parse(toBeSrc.xml);

  if (format === 'md') {
    const markdown = api.renderComparisonMarkdown(asIsDoc, toBeDoc, options);
    if (outputPath) {
      await atomicWriteText(outputPath, markdown);
      return {
        exitCode: 0,
        output: {
          ok: true,
          asIs: { file: asIsPath, revision: asIsSrc.revision },
          toBe: { file: toBePath, revision: toBeSrc.revision },
          format,
          outputFile: outputPath,
          bytes: Buffer.byteLength(markdown, 'utf8'),
        },
      };
    }
    return { exitCode: 0, text: markdown };
  }

  if (format === 'svg') {
    const svg = api.renderComparisonSvg(asIsDoc, toBeDoc, options);
    if (outputPath) {
      await atomicWriteText(outputPath, svg);
      return {
        exitCode: 0,
        output: {
          ok: true,
          asIs: { file: asIsPath, revision: asIsSrc.revision },
          toBe: { file: toBePath, revision: toBeSrc.revision },
          format,
          derivedArtifact: 'svg',
          outputFile: outputPath,
          bytes: Buffer.byteLength(svg, 'utf8'),
        },
      };
    }
    return { exitCode: 0, text: svg };
  }

  const comparison = api.compareProcesses(asIsDoc, toBeDoc, options);
  if (outputPath) {
    await atomicWriteText(outputPath, `${JSON.stringify(comparison, null, 2)}\n`);
  }
  return { exitCode: 0, output: comparison };
}
