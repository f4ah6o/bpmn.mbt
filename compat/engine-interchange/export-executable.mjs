import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bpmn } from '../../dist/bindings/js.mjs';

const draft = readFileSync(new URL('./fixture.bpmn', import.meta.url), 'utf8');
const editor = bpmn.createEditor(bpmn.parse(draft));
const enable = xml => {
  const disabled = 'isExecutable="false"';
  assert.equal(xml.split(disabled).length, 2, 'expected one authored non-executable process');
  return xml.replace(disabled, 'isExecutable="true"');
};
try {
  const before = editor.state();
  const interoperableBefore = bpmn.stringifyInteroperable(before);
  assert.equal(interoperableBefore + '\n', readFileSync(process.argv[2], 'utf8'), 'CLI and editor normalization agree');
  const after = editor.apply({ type: 'setProperty', id: 'InterchangeProcess', property: 'isExecutable', value: 'true' });
  assert.equal(after.xml, enable(before.xml), 'the BPMN download changes only isExecutable');
  const exported = bpmn.stringifyInteroperable(after);
  assert.equal(exported, enable(interoperableBefore), 'the interoperable download changes only isExecutable');
  process.stdout.write(exported);
} finally {
  editor.dispose();
}
