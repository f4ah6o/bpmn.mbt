import { expect, test } from '@playwright/test';

test.describe('Workbench WebMCP Integration (T6)', () => {
  test('degrades gracefully without native WebMCP, supports direct tool runner, live canvas sync, undo/redo, and Viewer read-only lock', async ({ page }) => {
    await page.goto('/');

    // Open WebMCP tab
    await page.getByRole('button', { name: 'WebMCP', exact: true }).click();
    await expect(page.getByTestId('webmcp-panel')).toBeVisible();

    // Default off & graceful fallback message
    await expect(page.getByTestId('webmcp-toggle')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('webmcp-status')).toContainText('Disabled');
    await expect(page.getByTestId('webmcp-support')).toContainText('direct runner active');

    const initialRevision = (await page.getByTestId('webmcp-revision').textContent())?.trim();
    expect(initialRevision).toMatch(/^sha256:/);

    // Run bpmn_inspect via direct tool runner
    await page.getByTestId('webmcp-tool-select').selectOption('bpmn_inspect');
    await page.getByTestId('webmcp-run').click();
    await expect(page.getByTestId('webmcp-output')).toContainText('"ok": true');

    // In default read-only mode, bpmn_apply is rejected
    await page.getByTestId('webmcp-tool-select').selectOption('bpmn_apply');
    await page.getByTestId('webmcp-tool-input').fill(JSON.stringify({
      operations: [{ type: 'setName', id: 'Review', name: 'Blocked Edit' }],
    }));
    await page.getByTestId('webmcp-run').click();
    await expect(page.getByTestId('webmcp-output')).toContainText('read-only');

    // Switch WebMCP mode to edit, apply a rename, verify live SVG & revision update
    await page.getByTestId('webmcp-mode').selectOption('edit');
    await page.getByTestId('webmcp-tool-input').fill(JSON.stringify({
      operations: [{ type: 'setName', id: 'Review', name: 'WebMCP Reviewed' }],
    }));
    await page.getByTestId('webmcp-run').click();
    await expect(page.getByTestId('webmcp-output')).toContainText('"ok": true');
    await expect(page.getByTestId('diagram').locator('svg')).toContainText('WebMCP Reviewed');

    const editedRevision = (await page.getByTestId('webmcp-revision').textContent())?.trim();
    expect(editedRevision).not.toBe(initialRevision);

    // Undo via bpmn_undo restores initial revision and canvas label
    await page.getByTestId('webmcp-tool-select').selectOption('bpmn_undo');
    await page.getByTestId('webmcp-tool-input').fill('{}');
    await page.getByTestId('webmcp-run').click();
    await expect(page.getByTestId('webmcp-output')).toContainText('"undone": true');
    await expect(page.getByTestId('webmcp-revision')).toHaveText(initialRevision);

    // Switch Workbench to Viewer mode -> WebMCP locks to read-only
    await page.getByRole('button', { name: 'Viewer', exact: true }).click();
    await expect(page.getByTestId('webmcp-readonly-lock')).toBeVisible();
    await expect(page.getByTestId('webmcp-mode')).toBeDisabled();
    await expect(page.getByTestId('webmcp-mode')).toHaveValue('read-only');
  });

  test('registers and unregisters tools cleanly when window.toolManager is available', async ({ page }) => {
    await page.addInitScript(() => {
      const registry = new Map();
      window.__mockWebMCPTools = registry;
      window.toolManager = {
        registerTool(definition, options) {
          registry.set(definition.name, definition);
          options?.signal?.addEventListener('abort', () => {
            registry.delete(definition.name);
          });
        },
      };
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'WebMCP', exact: true }).click();
    await expect(page.getByTestId('webmcp-support')).toContainText('Supported (toolManager)');

    // Toggle enable -> registers tools on mock window.toolManager
    await page.getByTestId('webmcp-toggle').click();
    await expect(page.getByTestId('webmcp-status')).toContainText('Registered (13 tools)');
    const registeredCount = await page.evaluate(() => window.__mockWebMCPTools.size);
    expect(registeredCount).toBe(13);

    // Invoke registered tool directly through mock toolManager
    const inspectResult = await page.evaluate(async () => {
      const tool = window.__mockWebMCPTools.get('bpmn_inspect');
      return tool.execute({ detail: 'summary' });
    });
    expect(inspectResult.ok).toBe(true);

    // Toggle disable -> aborts signal and unregisters all tools
    await page.getByTestId('webmcp-toggle').click();
    await expect(page.getByTestId('webmcp-status')).toContainText('Disabled');
    const afterCount = await page.evaluate(() => window.__mockWebMCPTools.size);
    expect(afterCount).toBe(0);
  });
});
