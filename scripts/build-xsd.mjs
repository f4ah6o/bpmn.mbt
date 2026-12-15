// Generate the schema module from the same pinned XSD files used by the
// interoperability tests. Consumers need neither a filesystem nor bpmn-moddle.
import { readFile, writeFile } from 'node:fs/promises';

const files = await Promise.all(
  ['BPMN20.xsd', 'Semantic.xsd', 'BPMNDI.xsd', 'DC.xsd', 'DI.xsd'].map(async fileName => {
    const url = import.meta.resolve('bpmn-moddle/resources/bpmn/xsd/' + fileName);
    return { fileName, contents: await readFile(new URL(url), 'utf8') };
  })
);
await writeFile(new URL('../dist/bindings/xsd.mjs', import.meta.url),
  'export default ' + JSON.stringify(files) + ';\n');
