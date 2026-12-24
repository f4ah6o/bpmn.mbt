import { readBpmnSource } from '../io.mjs';
import { diffDocuments } from '../../shared/diff-summary.mjs';

export async function runDiff(api, args) {
  let beforePath;
  let afterPath;
  let mode = 'standard';

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--summary') mode = 'summary';
    else if (arg === '--di-identity') mode = 'di-identity';
    else if (arg === '--xml') mode = 'xml';
    else if (arg === '--format' && i + 1 < args.length) {
      const fmt = args[++i];
      if (fmt !== 'json') return { exitCode: 2, error: `Unsupported --format "${fmt}" for diff in M1B. Expected "json".` };
    } else if (arg.startsWith('-')) return { exitCode: 2, error: `Unknown option for diff: ${arg}` };
    else if (!beforePath) beforePath = arg;
    else if (!afterPath) afterPath = arg;
    else return { exitCode: 2, error: `Unexpected argument for diff: ${arg}` };
  }

  if (!beforePath || !afterPath) return { exitCode: 2, error: 'Usage: bpmn diff <before> <after> [--summary|--di-identity|--xml]' };

  const [beforeSrc, afterSrc] = await Promise.all([readBpmnSource(beforePath), readBpmnSource(afterPath)]);
  if (mode === 'xml') {
    const result = diffDocuments(api, null, null, { mode: 'xml', beforeXml: beforeSrc.xml, afterXml: afterSrc.xml });
    return { exitCode: 0, text: result.text };
  }

  const beforeDoc = api.parse(beforeSrc.xml);
  const afterDoc = api.parse(afterSrc.xml);
  const output = diffDocuments(api, beforeDoc, afterDoc, {
    mode,
    beforeMeta: { file: beforePath },
    afterMeta: { file: afterPath },
    beforeRevision: beforeSrc.revision,
    afterRevision: afterSrc.revision,
  });

  return { exitCode: 0, output };
}
