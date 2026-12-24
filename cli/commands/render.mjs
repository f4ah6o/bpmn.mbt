import { readFile } from 'node:fs/promises';
import { atomicWriteText, readBpmnSource } from '../io.mjs';
import { evaluateValidation } from '../validation.mjs';

const VALID_MODES = ['static', 'autoplay', 'interactive'];
const VALID_KINDS = ['expand-collapse', 'process-playback', 'path-highlight', 'diff', 'semantic-zoom', 'guided-tour'];

function parsePositiveNumber(flag, raw) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`Invalid numeric value for ${flag}: "${raw}".`);
  }
  return value;
}

function parseNonNegativeInt(flag, raw) {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0) {
    throw new RangeError(`Invalid integer value for ${flag}: "${raw}".`);
  }
  return value;
}

export async function runRender(api, args) {
  let filePath;
  let diagramId;
  let diagramKey;
  let outputPath;
  let profile;
  let viewConfigPath;
  let strict = false;
  let mode;
  let kind;
  let duration;
  let speed;
  let repeat;
  let reducedMotion;
  let noLinks = false;
  let collapseAll = false;
  let expandDepth;
  let dimOthers = false;
  let collapseOthers = false;
  let playback = false;
  let semanticZoom = false;
  let scenarioPath;
  let metadataPath;
  let tourPath;
  const expanded = [];
  const collapsedLanes = [];
  const collapsedPools = [];
  const focusedLanes = [];
  const focusedElements = [];

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if ((arg === '-o' || arg === '--output') && i + 1 < args.length) {
      outputPath = args[++i];
    } else if (arg === '--profile' && i + 1 < args.length) {
      profile = args[++i];
      if (profile !== 'business-flow') {
        return { exitCode: 2, error: `Unsupported --profile "${profile}" for render. Expected "business-flow".` };
      }
    } else if (arg === '--view-config' && i + 1 < args.length) {
      viewConfigPath = args[++i];
    } else if (arg === '--strict') {
      strict = true;
    } else if (arg === '--diagram-key' && i + 1 < args.length) {
      diagramKey = args[++i];
    } else if (arg === '--animation' && i + 1 < args.length) {
      mode = args[++i];
      if (!VALID_MODES.includes(mode)) {
        return { exitCode: 2, error: `Invalid --animation "${mode}". Expected one of: ${VALID_MODES.join(', ')}.` };
      }
    } else if (arg === '--kind' && i + 1 < args.length) {
      kind = args[++i];
      if (!VALID_KINDS.includes(kind)) {
        return { exitCode: 2, error: `Invalid --kind "${kind}". Expected one of: ${VALID_KINDS.join(', ')}.` };
      }
    } else if (arg === '--expand' && i + 1 < args.length) {
      expanded.push(args[++i]);
    } else if (arg === '--collapse-all') {
      collapseAll = true;
    } else if (arg === '--expand-depth' && i + 1 < args.length) {
      expandDepth = parseNonNegativeInt('--expand-depth', args[++i]);
    } else if (arg === '--collapse-lane' && i + 1 < args.length) {
      collapsedLanes.push(args[++i]);
    } else if (arg === '--collapse-pool' && i + 1 < args.length) {
      collapsedPools.push(args[++i]);
    } else if (arg === '--focus-lane' && i + 1 < args.length) {
      focusedLanes.push(args[++i]);
    } else if (arg === '--focus-element' && i + 1 < args.length) {
      focusedElements.push(args[++i]);
    } else if (arg === '--dim-others') {
      dimOthers = true;
    } else if (arg === '--collapse-others') {
      collapseOthers = true;
    } else if (arg === '--playback') {
      playback = true;
    } else if (arg === '--scenario' && i + 1 < args.length) {
      scenarioPath = args[++i];
    } else if (arg === '--metadata' && i + 1 < args.length) {
      metadataPath = args[++i];
    } else if (arg === '--tour' && i + 1 < args.length) {
      tourPath = args[++i];
    } else if (arg === '--semantic-zoom') {
      semanticZoom = true;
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
    } else if (arg === '--no-links') {
      noLinks = true;
    } else if (arg.startsWith('-')) {
      return { exitCode: 2, error: `Unknown option for render: ${arg}` };
    } else if (!filePath) {
      filePath = arg;
    } else if (!diagramId) {
      diagramId = arg;
    } else {
      return { exitCode: 2, error: `Unexpected argument for render: ${arg}` };
    }
  }

  if (!filePath) {
    return {
      exitCode: 2,
      error: 'Usage: bpmn render <file> [DIAGRAM_ID] [--profile business-flow [--view-config FILE] [--strict]] [--animation static|autoplay|interactive] [--kind ...] [-o FILE]',
    };
  }

  const { xml, revision } = await readBpmnSource(filePath);
  const doc = api.parse(xml);

  if (profile === 'business-flow') {
    const viewOptions = {};
    if (viewConfigPath) {
      viewOptions.config = JSON.parse(await readFile(viewConfigPath, 'utf8'));
    }
    if (strict) {
      const diagnostics = api.lintView(doc, viewOptions);
      const verdict = evaluateValidation(diagnostics, { strict: true });
      if (!verdict.ok) {
        return {
          exitCode: 1,
          output: {
            ok: false,
            file: filePath,
            revision,
            profile,
            strict: true,
            counts: verdict.counts,
            diagnostics,
          },
        };
      }
    }
    const svg = api.renderView(doc, viewOptions);
    if (outputPath) {
      await atomicWriteText(outputPath, svg);
      return {
        exitCode: 0,
        output: {
          ok: true,
          file: filePath,
          outputFile: outputPath,
          revision,
          profile,
          derivedArtifact: 'svg',
          bytes: Buffer.byteLength(svg, 'utf8'),
        },
      };
    }
    return { exitCode: 0, text: svg };
  }

  const hasSvgOptions = Boolean(
    mode || kind || duration !== undefined || speed !== undefined || repeat !== undefined ||
    reducedMotion !== undefined || noLinks || collapseAll || expandDepth !== undefined ||
    dimOthers || collapseOthers || playback || semanticZoom || scenarioPath || metadataPath ||
    tourPath || expanded.length || collapsedLanes.length || collapsedPools.length ||
    focusedLanes.length || focusedElements.length
  );

  let svg;
  if (diagramKey && !hasSvgOptions) {
    svg = api.renderSvgDetailed(doc, diagramKey);
  } else if (!hasSvgOptions) {
    svg = api.renderSvg(doc, diagramId);
  } else {
    const options = {};
    if (diagramId !== undefined) options.diagramId = diagramId;
    if (mode !== undefined) options.mode = mode;

    const animation = {};
    if (kind !== undefined) animation.kind = kind;
    if (duration !== undefined) animation.duration = duration;
    if (speed !== undefined) animation.speed = speed;
    if (repeat !== undefined) animation.repeat = repeat;
    if (reducedMotion !== undefined) animation.reducedMotion = reducedMotion;
    if (Object.keys(animation).length > 0) options.animation = animation;

    if (expanded.length > 0) options.expanded = expanded;
    if (collapsedLanes.length > 0) options.collapsedLanes = collapsedLanes;
    if (collapsedPools.length > 0) options.collapsedPools = collapsedPools;
    if (focusedLanes.length > 0) options.focusedLanes = focusedLanes;
    if (focusedElements.length > 0) options.focusedElements = focusedElements;
    if (collapseAll) options.collapseAll = true;
    if (expandDepth !== undefined) options.expandDepth = expandDepth;
    if (dimOthers) options.dimOthers = true;
    if (collapseOthers) options.collapseOthers = true;
    if (playback) options.playback = true;
    if (semanticZoom) options.semanticZoom = true;
    if (noLinks) {
      options.links = false;
      options.includeLinks = false;
      options.enableExternalLinks = false;
    }
    if (scenarioPath) options.scenario = JSON.parse(await readFile(scenarioPath, 'utf8'));
    if (metadataPath) options.metadata = JSON.parse(await readFile(metadataPath, 'utf8'));
    if (tourPath) options.tour = JSON.parse(await readFile(tourPath, 'utf8'));

    if (mode === 'autoplay') {
      svg = api.renderAnimatedSvg(doc, options);
    } else if (mode === 'interactive') {
      svg = api.renderInteractiveSvg(doc, options);
    } else {
      svg = api.renderSvgWithOptions(doc, options);
    }
  }

  if (outputPath) {
    await atomicWriteText(outputPath, svg);
    return {
      exitCode: 0,
      output: {
        ok: true,
        file: filePath,
        outputFile: outputPath,
        revision,
        derivedArtifact: 'svg',
        mode: mode ?? 'static',
        bytes: Buffer.byteLength(svg, 'utf8'),
      },
    };
  }
  return { exitCode: 0, text: svg };
}
