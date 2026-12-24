import { runInspect } from './inspect.mjs';

export async function runQuery(api, args) {
  const options = new Map();
  let file;
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (!key.startsWith('-') && !file) file = key;
    else if (['--id', '--type', '--lane', '--name', '--depth', '--limit'].includes(key)
      && !options.has(key) && args[i + 1] && !args[i + 1].startsWith('-')) options.set(key, args[++i]);
    else return { exitCode: 2, error: 'Invalid query argument: ' + key };
  }
  const depth = Number(options.get('--depth') ?? 0);
  const limit = Number(options.get('--limit') ?? 50);
  if (!file || !Number.isInteger(depth) || depth < 0 || depth > 10 ||
      !Number.isInteger(limit) || limit < 1 || limit > 500)
    return { exitCode: 2, error: 'Expected a file, depth 0–10 and limit 1–500' };

  const { output: doc } = await runInspect(api, [file]);
  const nodes = new Map(doc.nodes.map(node => [node.id, node]));
  const matches = doc.nodes.filter(node =>
    (!options.has('--id') || node.id === options.get('--id')) &&
    (!options.has('--type') || node.tag === options.get('--type')) &&
    (!options.has('--lane') || node.laneId === options.get('--lane')) &&
    (!options.has('--name') || node.name?.toLowerCase().includes(options.get('--name').toLowerCase())));
  const ids = new Set(matches.slice(0, limit).map(node => node.id));
  let truncated = matches.length > limit;
  for (let step = 0; step < depth; step++) {
    const previous = new Set(ids);
    for (const { sourceRef, targetRef } of doc.flows) {
      const id = previous.has(sourceRef) ? targetRef : previous.has(targetRef) ? sourceRef : null;
      if (!nodes.has(id) || ids.has(id)) continue;
      if (ids.size === limit) truncated = true;
      else ids.add(id);
    }
    if (ids.size === previous.size) break;
  }
  const flows = doc.flows.filter(flow => ids.has(flow.sourceRef) && ids.has(flow.targetRef));
  return { exitCode: 0, output: {
    ok: true, file, revision: doc.revision, totalMatches: matches.length,
    matches: matches.slice(0, limit).map(node => node.id),
    nodes: doc.nodes.filter(node => ids.has(node.id)), flows: flows.slice(0, limit),
    truncated: truncated || flows.length > limit,
  } };
}
