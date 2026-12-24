#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bpmn } from '../../dist/bindings/js.mjs';
import { createWebMCPTools } from '../../dist/webmcp/index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const writeFixtures = process.argv.includes('--write-fixtures');

const initialXml = await readFile(resolve(HERE, 'initial.bpmn'), 'utf8');
const createOps = JSON.parse(await readFile(resolve(HERE, 'create-operations.json'), 'utf8'));
const diffOps = JSON.parse(await readFile(resolve(HERE, 'insert-pdf-archive-operations.json'), 'utf8'));

const editor = bpmn.createEditor(bpmn.parse(initialXml));
const tools = new Map(
  createWebMCPTools({
    api: bpmn,
    editor,
    mode: 'edit',
  }).map((tool) => [tool.name, tool]),
);

const run = async (name, input = {}) => {
  const tool = tools.get(name);
  if (!tool) throw new Error(`Missing tool: ${name}`);
  const result = await tool.execute(input);
  if (!result.ok) {
    throw new Error(`${name} failed: ${JSON.stringify(result, null, 2)}`);
  }
  return result;
};

// 1. Construct the full Invoice Approval workflow atomically
const initialInspect = await run('bpmn_inspect', { detail: 'summary' });
const created = await run('bpmn_apply', {
  operations: createOps.operations,
  expectedRevision: initialInspect.revision,
  layout: true,
  direction: 'LR',
  validate: true,
  strict: false,
});

const createdXml = (await run('bpmn_export', { format: 'bpmn' })).content;
const createdSvg = (await run('bpmn_export', { format: 'svg' })).content;
const createdValidation = await run('bpmn_validate', {
  preset: 'recommended',
  semantics: true,
  diagram: true,
});
const createdInspect = await run('bpmn_inspect', { detail: 'summary' });

// 2. Differential edit: insert Store Signed PDF between Approved? and Register Invoice
const updated = await run('bpmn_apply', {
  operations: diffOps.operations,
  expectedRevision: created.revision,
  layout: true,
  direction: 'LR',
  validate: true,
  strict: false,
});

const diffSummary = await run('bpmn_diff', {
  beforeXml: createdXml,
  mode: 'summary',
});

// 3. Verify single-step atomic undo & redo
const undone = await run('bpmn_undo', {});
if (undone.revision !== created.revision) {
  throw new Error(`Expected undo revision ${created.revision}, got ${undone.revision}`);
}
const redone = await run('bpmn_redo', {});
if (redone.revision !== updated.revision) {
  throw new Error(`Expected redo revision ${updated.revision}, got ${redone.revision}`);
}

const diffBody = diffSummary.summary ?? diffSummary.diff ?? diffSummary;
const summary = {
  initialRevision: initialInspect.revision,
  createdRevision: created.revision,
  updatedRevision: updated.revision,
  createdValidation: {
    valid: createdValidation.valid,
    errorCount: createdValidation.counts.error,
    warningCount: createdValidation.counts.warning,
  },
  createdCounts: createdInspect.counts,
  differentialEdit: {
    addedElements: (diffBody.added ?? []).map((e) => e.id).sort(),
    semanticChanges: (diffBody.semantic ?? []).map((e) => `${e.id}.${e.property}`).sort(),
    removedElements: (diffBody.removed ?? []).map((e) => e.id).sort(),
  },
  atomicUndoRedoVerified: true,
};

if (writeFixtures) {
  await writeFile(resolve(HERE, 'invoice-approval.bpmn'), createdXml, 'utf8');
  await writeFile(resolve(HERE, 'invoice-approval.svg'), createdSvg, 'utf8');
  await writeFile(
    resolve(HERE, 'expected-result.json'),
    `${JSON.stringify(summary, null, 2)}\n`,
    'utf8',
  );
}

console.log(JSON.stringify(summary, null, 2));
