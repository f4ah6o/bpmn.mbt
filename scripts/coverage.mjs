import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const auditDir = resolve(root, 'compat');
const source = resolve(auditDir, 'functional-coverage.json');
const target = resolve(auditDir, 'functional-coverage.md');
const statuses = new Set([
  'implemented', 'partially implemented', 'unsupported', 'intentionally different', 'unverified',
]);

function fail(message) {
  throw new Error(message);
}

function nonempty(value, label) {
  if (typeof value !== 'string' || !value.trim()) fail(label + ' must be a nonempty string');
}

function localLink(link, label) {
  const [name, anchor] = decodeURI(link).split('#');
  const path = resolve(auditDir, name || 'functional-coverage.md');
  if (isAbsolute(name) || !existsSync(path)) fail(label + ' has a broken local link: ' + link);
  const rel = relative(root, realpathSync(path));
  if (rel === '..' || rel.startsWith('../')) fail(label + ' links outside the repository: ' + link);
  const lines = anchor?.match(/^L(\d+)(?:-L(\d+))?$/);
  if (lines && (Number(lines[1]) < 1 || Number(lines[2] ?? lines[1]) > readFileSync(path, 'utf8').split('\n').length)) {
    fail(label + ' has a broken line reference: ' + link);
  }
}

function markdownLinks(markdown, label) {
  for (const [, link] of markdown.matchAll(/\[[^\]]+\]\(([^)]+)\)/g)) {
    if (!/^[a-z][a-z0-9+.-]*:/i.test(link)) localLink(link, label);
  }
}

function list(value, label, validate, optional = false) {
  if (!Array.isArray(value) || (!optional && value.length === 0)) fail(label + ' must be a list');
  for (const item of value) validate(item, label);
}

function pinned(reference, label) {
  nonempty(reference.label, label + ' reference label');
  if (!/^https:\/\/github\.com\/[^/]+\/[^/]+\/(?:blob|tree|commit)\/[a-f0-9]{40}(?:\/|$)/.test(reference.url)) {
    fail(label + ' upstream reference must pin a full source revision: ' + reference.url);
  }
}

function cell(text) {
  return text.replaceAll('|', '\\|').replaceAll('\n', ' ');
}

function linkedPaths(paths) {
  return paths.map((path) => '[' + path.split('/').at(-1) + '](' + path + ')').join(' · ');
}

function generate({ introduction, sections, capabilities, conclusion }) {
  nonempty(introduction, 'Introduction');
  nonempty(conclusion, 'Conclusion');
  markdownLinks(introduction, 'Introduction');
  markdownLinks(conclusion, 'Conclusion');
  const titles = new Map();
  list(sections, 'Sections', ({ id, title }) => {
    nonempty(id, 'Section ID');
    nonempty(title, 'Section title');
    if (titles.has(id)) fail('Duplicate section ID: ' + id);
    titles.set(id, { title, rows: [] });
  });
  const ids = new Set();
  list(capabilities, 'Capabilities', (record) => {
    const { id, section, name, status, upstream, local, evidence, issues } = record;
    if (!/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/.test(id)) fail('Invalid capability ID: ' + id);
    if (ids.has(id)) fail('Duplicate capability ID: ' + id);
    ids.add(id);
    if (!titles.has(section)) fail(id + ' has an unknown section: ' + section);
    if (!statuses.has(status)) fail(id + ' has an invalid status: ' + status);
    for (const [field, text] of Object.entries({ name, 'upstream behavior': upstream.behavior, 'local behavior': local.behavior, evidence })) {
      nonempty(text, id + ' ' + field);
      markdownLinks(text, id + ' ' + field);
    }
    list(upstream.references, id + ' references', pinned);
    list(local.paths, id + ' implementation paths', localLink);
    list(issues, id + ' linked issues', (link, label) => {
      if (!/^\.\.\/issues\/[^/]+\/[^/]+\.md$/.test(link)) fail(label + ' has an invalid issue path: ' + link);
      localLink(link, label);
    }, true);
    const references = upstream.references.map(({ label, url }) => '[' + label + '](' + url + ')').join(' · ');
    const columns = [
      name,
      upstream.behavior + ' ' + references,
      local.behavior + ' ' + linkedPaths(local.paths),
      status,
      evidence + (issues.length ? ' ' + linkedPaths(issues) : ''),
    ];
    titles.get(section).rows.push('| ' + columns.map(cell).join(' | ') + ' |');
  });
  const tables = [...titles.values()].map(({ title, rows }) => [
    '## ' + title, '',
    '| Capability | Upstream behavior | Local entry point and behavior | Status | Evidence |',
    '| --- | --- | --- | --- | --- |',
    ...rows,
  ].join('\n'));
  return [
    '<!-- Generated from functional-coverage.json by npm run generate:coverage. -->',
    introduction.trimEnd(), ...tables, conclusion.trimEnd(),
  ].join('\n\n') + '\n';
}

try {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && args[0] !== '--check')) fail('Usage: node scripts/coverage.mjs [--check]');
  const markdown = generate(JSON.parse(readFileSync(source, 'utf8')));
  if (args[0] === '--check') {
    if (readFileSync(target, 'utf8') !== markdown) fail('Coverage Markdown is stale. Run npm run generate:coverage.');
  } else {
    writeFileSync(target, markdown);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
