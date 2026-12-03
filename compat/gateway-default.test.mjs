import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bpmn as js } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const draft = readFileSync(new URL('./engine-interchange/approval-xor-draft.bpmn', import.meta.url), 'utf8');
const setDefault = (flowId, id = 'Decision') => ({ type: 'setGatewayDefault', id, flowId });
const oldDefault = ' default="local:ToEscalate"';
const withDefault = draft.replace('id="Decision"', 'id="Decision"' + oldDefault);
const fallback = '<bpmn:sequenceFlow id="ToEscalate" name="Escalate &amp; review" sourceRef="local:Decision" targetRef="local:Escalate"/>';
const alternative = '<bpmn:sequenceFlow id="Other" sourceRef="Decision" targetRef="Escalate"/>';
const reject = (action, code) => assert.throws(action, error => error.diagnostic?.code === code);

for (const [backend, bpmn] of [['JS', js], ['Wasm', wasm]]) {
  test(backend + ': change a qualified default, clear, undo and redo without altering XML or DI', () => {
    const source = withDefault.replace(fallback, fallback + alternative)
      .replace('<bpmn:startEvent', '<!-- retained -->\n    <bpmn:startEvent');
    const editor = bpmn.createEditor(bpmn.layout(bpmn.parse(source)));
    try {
      const before = editor.state();
      assert.deepEqual(editor.gatewayDefaultOptions('Decision'), {
        reference: 'local:ToEscalate',
        current: { id: 'ToEscalate', name: 'Escalate & review' },
        alternatives: [{ id: 'Other', name: '' }],
      });
      reject(() => editor.apply(setDefault('ToEscalate')), 'unchanged-default-flow');
      assert.equal(editor.state().canUndo, false);
      const after = editor.applyOnDiagram(setDefault('Other'), editor.drawDetailed().diagram_key);
      assert.equal(after.xml, before.xml.replace(oldDefault, ' default="Other"'));
      const marker = state => bpmn.drawDetailed(state).drawing.edges.filter(e => e.marker === 'default').map(e => e.id);
      assert.deepEqual(marker(before), ['ToEscalate']);
      assert.deepEqual(marker(after), ['Other']);
      assert.equal(editor.undo().xml, before.xml);
      reject(() => editor.apply(setDefault('ToEscalate')), 'unchanged-default-flow');
      assert.equal(editor.state().canRedo, true);
      assert.equal(editor.redo().xml, after.xml);
      const cleared = editor.apply(setDefault(null));
      assert.equal(cleared.xml, before.xml.replace(oldDefault, ''));
      assert.deepEqual(marker(cleared), []);
      assert.equal(editor.undo().xml, after.xml);
      assert.equal(editor.redo().xml, cleared.xml);
      const reopened = bpmn.createEditor(bpmn.parse(after.xml));
      try {
        assert.deepEqual(reopened.gatewayDefaultOptions('Decision').current, { id: 'Other', name: '' });
      } finally {
        reopened.dispose();
      }
    } finally {
      editor.dispose();
    }
  });

  test(backend + ': refuse wrong owners, unsafe references and conditioned flows atomically', () => {
    const cases = [
      [draft, setDefault('ToEscalate', 'Approve'), 'invalid-default-gateway'],
      [draft.replace('exclusiveGateway', 'inclusiveGateway'), setDefault(null), 'invalid-default-gateway'],
      [draft.replace('exclusiveGateway', 'parallelGateway'), setDefault('ToEscalate'), 'invalid-default-gateway'],
      [draft.replace('<bpmn:exclusiveGateway', '<foreign:exclusiveGateway xmlns:foreign="urn:foreign" xsi:type="bpmn:tExclusiveGateway"'),
        setDefault('ToEscalate'), 'invalid-default-gateway'],
      [draft, setDefault('ToDecision'), 'invalid-default-flow'],
      [draft, setDefault('ToApproved'), 'invalid-default-flow'],
      [draft, setDefault('ToApprove'), 'conditioned-default-flow'],
      [draft.replace(fallback, fallback.replace('/>', '><bpmn:conditionExpression/></bpmn:sequenceFlow>')),
        setDefault('ToEscalate'), 'conditioned-default-flow'],
      [draft.replace(fallback, fallback.replace('local:Escalate', 'EscalateOutside'))
        .replace('</bpmn:process>', '</bpmn:process><bpmn:process id="OtherProcess"><bpmn:task id="EscalateOutside"/></bpmn:process>'),
        setDefault('ToEscalate'), 'invalid-default-flow'],
      [draft.replace(fallback, '<bpmn:subProcess id="Nested">' + fallback + '</bpmn:subProcess>'),
        setDefault('ToEscalate'), 'invalid-default-flow'],
      [draft.replace(fallback, fallback.replace('local:Decision', 'ext:Decision'))
        .replace('xmlns:local=', 'xmlns:ext="urn:external" xmlns:local='),
        setDefault('ToEscalate'), 'invalid-default-flow'],
      [draft.replace(fallback, fallback.replace('local:Escalate', 'local:Missing')), setDefault('ToEscalate'), 'invalid-default-flow'],
      [draft.replace(fallback, fallback + '<bpmn:task id="Escalate"/>'), setDefault('ToEscalate'), 'invalid-default-flow'],
      [draft.replace(fallback, fallback + '<bpmn:task id="Decision"/>'), setDefault('ToEscalate'), 'duplicate-id'],
      [draft.replace(fallback, fallback + fallback), setDefault('ToEscalate'), 'duplicate-id'],
      [draft.replace(fallback, fallback.replace('bpmn:sequenceFlow', 'foreign:sequenceFlow xmlns:foreign="urn:foreign" xsi:type="bpmn:tSequenceFlow"')),
        setDefault('ToEscalate'), 'invalid-default-flow'],
      [draft, { type: 'setProperty', id: 'Decision', property: 'default', value: 'ToEscalate' }, 'unsupported-property'],
      [draft, setDefault(null), 'unchanged-default-flow'],
      [withDefault, { type: 'setGatewayDefault', id: 'Decision' }, 'invalid-default-flow'],
      [withDefault, setDefault(false), 'invalid-default-flow'],
    ];
    const nameChange = { type: 'setName', id: 'Approved', name: 'Rename' };
    for (const [source, command, code] of cases) {
      const editor = bpmn.createEditor(bpmn.parse(source));
      try {
        const before = editor.state().xml;
        const renamed = editor.apply(nameChange).xml;
        editor.undo();
        reject(() => editor.applyBatch([nameChange, command]), code);
        const unchanged = editor.state();
        assert.equal(unchanged.xml, before);
        assert.equal(unchanged.canUndo, false);
        assert.equal(unchanged.canRedo, true);
        assert.equal(editor.redo().xml, renamed);
      } finally {
        editor.dispose();
      }
    }
  });

  test(backend + ': preserve unusual imported defaults until explicitly cleared', () => {
    for (const reference of ['local:ToApprove', 'ext:ToEscalate', 'ToDecision', '']) {
      const source = draft.replace('id="Decision"', `id="Decision" default="${reference}"`)
        .replace('xmlns:local=', 'xmlns:ext="urn:external" xmlns:local=');
      const editor = bpmn.createEditor(bpmn.parse(source));
      try {
        assert.equal(editor.gatewayDefaultOptions('Decision').reference, reference);
        assert.equal(editor.gatewayDefaultOptions('Decision').current?.id,
          reference === 'local:ToApprove' ? 'ToApprove' : undefined);
        const renamed = editor.apply({ type: 'setName', id: 'Approved', name: 'Finished' });
        assert.equal(editor.gatewayDefaultOptions('Decision').reference, reference);
        assert.equal(editor.apply(setDefault(null)).xml, renamed.xml.replace(` default="${reference}"`, ''));
        assert.equal(editor.undo().xml, renamed.xml);
      } finally {
        editor.dispose();
      }
    }
  });
}
