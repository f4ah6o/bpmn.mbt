# Host Adapter, Custom Palette & Usage Guide

## Basic Registration (JS ESM)

```ts
import { bpmn } from '@f12o/bpmn';
import { isWebMCPSupported, registerWebMCP } from '@f12o/bpmn/webmcp';

const editor = bpmn.createEditor(bpmn.layout(bpmn.parse(xml)));

const registration = registerWebMCP({
  api: bpmn,
  editor,
  mode: 'edit', // defaults to 'read-only'
  onChange(change) {
    renderCanvas(change.xml);
  },
});

if (!isWebMCPSupported()) {
  console.log('Browser WebMCP surface not detected; direct runner still available.');
}

// Clean up when unmounting
registration.dispose();
```

## Using with Wasm-GC

Pass the loaded Wasm-GC API into `registerWebMCP` or `createWebMCPTools`:

```ts
import { loadBpmn } from '@f12o/bpmn/wasm';
import { registerWebMCP } from '@f12o/bpmn/webmcp';

const wasmApi = await loadBpmn(wasmBytes);
const editor = wasmApi.createEditor(wasmApi.layout(wasmApi.parse(xml)));
const registration = registerWebMCP({ api: wasmApi, editor, mode: 'edit' });
```

## Host Adapter (`BpmnWebMCPHost`) & Custom Palette

Host applications can integrate their own active editor lifecycle, selection state, permission gates, approval hooks, and custom palette items with BPMN `extensionElements` round-trip support:

```ts
import { registerWebMCP, type BpmnWebMCPHost } from '@f12o/bpmn/webmcp';

const host: BpmnWebMCPHost = {
  getEditor: () => activeEditor,
  getSelection: () => selectedElementIds,
  getPermissions: () => ({ canEdit: currentUser.canEdit && !isViewerMode }),
  getPalette: () => [
    {
      id: 'acme-webhook',
      label: 'Acme Webhook',
      bpmnType: 'ServiceTask',
      extensions: [
        {
          namespace: 'https://acme.example/bpmn',
          prefix: 'acme',
          element: 'webhook',
          attributes: { method: 'POST', retries: '3' },
        },
      ],
    },
  ],
  beforeCommit: async ({ diff, validation }) => {
    if (validation && !validation.ok) return { allow: false, reason: 'Fix errors first.' };
    return { allow: true };
  },
  onChange: (event) => syncUi(event),
};

const registration = registerWebMCP({ api: bpmn, host, mode: 'edit', prefix: 'app_' });
```

Agents discover custom palette entries via `bpmn_get_capabilities` and instantiate them with `createFromPalette`, writing standards-compliant `bpmn:extensionElements` that survive BPMN 2.0 XML round-trips.

## Direct Tool Execution (Testing & Non-WebMCP Hosts)

Use `createWebMCPTools(options)` to instantiate the tool handlers independently from browser registration for unit tests, Workbench direct runners, or custom agent bridges.

## Invoice Approval Reference Example

See `examples/invoice-approval/` for an end-to-end runnable scenario demonstrating:
- Multi-lane collaboration creation (`Applicant`, `Manager`, `Accounting`), exclusive gateway loop, and data object/store associations (`create-operations.json`)
- Differential edit splicing `Store Signed PDF` into `Flow_Approved` via `insertAfter` without recreating existing elements (`insert-pdf-archive-operations.json`)
- Byte-identical revisions across WebMCP JS (`webmcp-example.mjs`), WebMCP Wasm-GC, and Node CLI (`cli-example.sh`)
- Single-step atomic `bpmn_undo` / `bpmn_redo`
