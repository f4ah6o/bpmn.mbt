import assert from 'node:assert/strict';
import test from 'node:test';
import { bpmn } from '@f12o/bpmn';
import { validateSchema } from '@f12o/bpmn/schema';

const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
  xmlns:di="http://www.omg.org/spec/BPMN/20100524/DI"
  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" targetNamespace="urn:test">
  <process id="P">
    <task id="A"><extensionElements><x:tag xmlns:x="urn:test" value="帳票"/></extensionElements></task>
    <task id="B"/>
    <sequenceFlow id="F" sourceRef="A" targetRef="B"/>
    <association id="C" sourceRef="A" targetRef="B"/>
  </process>
  <di:BPMNDiagram id="Diagram">
    <di:BPMNPlane id="Plane" bpmnElement="P">
      <di:BPMNShape id="Shape" bpmnElement="A">
        <dc:Bounds x="5" y="10" width="100" height="80"/>
      </di:BPMNShape>
    </di:BPMNPlane>
  </di:BPMNDiagram>
</definitions>`;

test('optional schema API validates parsed BPMN with DI and extension elements', async () => {
  assert.deepEqual(await validateSchema(bpmn.parse(xml)), { valid: true, errors: [] });
});

test('checks semantic attributes, element order and DI types', async () => {
  for (const invalid of [
    xml.replace('<association ', '<association name="unsupported" '),
    xml.replace('</process>', '<task id="Late"/></process>'),
    xml.replace('width="100"', 'width="wide"'),
  ]) {
    const { valid, errors } = await validateSchema({ xml: invalid });
    assert.equal(valid, false);
    assert.ok(errors[0]?.message);
    assert.ok(errors[0].line > 0);
  }
});

test('rejects malformed XML and DTDs, and separates invalid calls from invalid XML', async () => {
  assert.equal((await validateSchema({ xml: '<broken>' })).valid, false);
  assert.equal((await validateSchema({ xml: '<!DOCTYPE definitions>' + xml })).valid, false);
  await assert.rejects(validateSchema({ xml: null }), TypeError);
});
