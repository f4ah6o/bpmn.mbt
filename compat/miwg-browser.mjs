import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export async function prepareModeler(page) {
  await page.setContent('<div id="canvas" style="width:1280px;height:800px"></div>');
  await page.addScriptTag({ path: require.resolve('bpmn-js/dist/bpmn-modeler.production.min.js') });
}

// Exercise the production Modeler importer, command stack and exporter. No
// public network requests or external descriptors inside the browser.
export async function modelerRoundtrip(page, xml, edit) {
  return page.evaluate(async ({ xml, edit }) => {
    const modeler = new window.BpmnJS({ container: '#canvas' });
    const warnings = [];
    try {
      const result = await modeler.importXML(xml);
      warnings.push(...result.warnings.map(w => w.message));
      const visible = modeler.get('elementRegistry').getAll().map(element => element.id);
      const edits = Array.isArray(edit) ? edit : edit ? [edit] : [];
      let applied = 0;
      const diagrams = modeler.getDefinitions().diagrams;
      for (const [index, diagram] of diagrams.entries()) {
        if (index > 0) {
          const result = await modeler.open(diagram);
          warnings.push(...result.warnings.map(w => w.message));
        }
        for (const change of edits) {
          if (change.diagramId ? change.diagramId !== diagram.id : index !== 0) continue;
          const element = modeler.get('elementRegistry').get(change.id);
          if (element?.businessObject.name !== change.previous) throw Error('Library edit was lost: ' + change.id);
          modeler.get('modeling').updateProperties(element, { name: change.name });
          applied++;
        }
      }
      if (applied !== edits.length) throw Error('Expected diagram was not opened');
      const output = await modeler.saveXML({ format: true });
      return { xml: output.xml, warnings, visible, diagrams: diagrams.length };
    } finally {
      modeler.destroy();
    }
  }, { xml, edit });
}

const adapter = readFileSync(new URL(import.meta.resolve('@f12o/bpmn/exchange')), 'utf8');

export async function prepareExchange(page) {
  await page.evaluate(async text => {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/javascript' }));
    try {
      const { prepareModelerExchange } = await import(url);
      window.prepareExchange = prepareModelerExchange;
    } finally {
      URL.revokeObjectURL(url);
    }
  }, adapter);
}
