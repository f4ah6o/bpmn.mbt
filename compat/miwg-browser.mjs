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
      if (edit) {
        const element = modeler.get('elementRegistry').get(edit.id);
        if (element.businessObject.name !== edit.previous) throw Error('Library edit was lost');
        modeler.get('modeling').updateProperties(element, { name: edit.name });
      }
      const diagrams = modeler.getDefinitions().diagrams;
      for (const diagram of diagrams.slice(1)) {
        const result = await modeler.open(diagram);
        warnings.push(...result.warnings.map(w => w.message));
      }
      const output = await modeler.saveXML({ format: true });
      return { xml: output.xml, warnings, visible, diagrams: diagrams.length };
    } finally {
      modeler.destroy();
    }
  }, { xml, edit });
}
