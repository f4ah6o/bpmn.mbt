import { test, expect } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

const bin = fileURLToPath(new URL('../dist/cli/bpmn.mjs', import.meta.url));
const cli = (args, input) => JSON.parse(execFileSync(process.execPath, [bin, ...args], { input, encoding: 'utf8' }));

test('round trip between SVG editing and revision-checked CLI operations', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'workbench-'));
  const file = join(dir, 'a.bpmn');
  const initial = cli(['init', file]);
  const child = spawn(process.execPath, [bin, 'open', file, '--no-browser']);
  try {
    const [line] = await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(() => {
      throw new Error('Local session stopped');
    })]);
    await page.goto(line.toString().trim());
    await expect(page.getByText('Loaded from disk')).toBeVisible();
    const query = () => cli(['query', file, '--id', 'Task_1', '--depth', '1']);
    async function rename(name) {
      await page.getByTestId('diagram').locator('svg [data-element="Task_1"]').first().click();
      await page.getByRole('textbox', { name: 'Name', exact: true }).fill(name);
      await page.getByRole('button', { name: 'Save name', exact: true }).click();
    }
    const save = page.getByRole('button', { name: 'Save to disk' });
    await rename('Task A');
    await save.click();
    await expect(page.getByText('Saved to disk')).toBeVisible();
    const context = query();
    expect(context.revision).not.toBe(initial.revision);
    expect(context.nodes.find(n => n.id === 'Task_1').name).toBe('Task A');
    expect(context.flows).toHaveLength(2);
    await rename('Task B');
    const before = join(dir, 'before.bpmn');
    copyFileSync(file, before);
    const updated = cli(['apply', file, '--ops', '-', '--expect-revision', context.revision],
      JSON.stringify([{ type: 'setName', id: 'Task_1', name: 'Task C' }]));
    const bytes = readFileSync(file);
    await save.click();
    await expect(page.getByText(/File changed on disk/)).toBeVisible();
    expect(readFileSync(file).equals(bytes)).toBe(true);
    await expect(page.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Task B');
    page.once('dialog', dialog => dialog.accept());
    await page.getByRole('button', { name: 'Reload from disk' }).click();
    await expect(page.getByText('Loaded from disk')).toBeVisible();
    await expect(page.getByTestId('diagram')).toContainText('Task C');
    expect(query().revision).toBe(updated.revision);
    expect(cli(['lint', file, '--strict']).ok).toBe(true);
    expect(cli(['diff', before, file, '--summary']).counts.geometry).toBe(0);
    const svg = join(dir, 'a.svg');
    cli(['render', file, '-o', svg]);
    expect(readFileSync(svg, 'utf8')).toContain('Task C');
  } finally {
    child.kill();
    rmSync(dir, { recursive: true, force: true });
  }
});
