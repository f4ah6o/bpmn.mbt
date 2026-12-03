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

  test(backend + ': resolve XML whitespace in sequence endpoints and the gateway default without rewriting them', () => {
    const bareFallback = fallback.replaceAll('local:', '');
    const authored = bpmn.stringifyInteroperable(bpmn.layout(bpmn.parse(draft.replace(fallback, fallback + alternative))))
      .replace(bareFallback, bareFallback.replace('sourceRef="Decision"', 'sourceRef="  Decision  "').replace('targetRef="Escalate"', 'targetRef="Escalate  "'))
      .replace(alternative, alternative.replace('sourceRef="Decision" targetRef="Escalate"',
        'sourceRef=" &#9;Decision&#13; " targetRef="Escalate&#10;  "'));
    const importedDefault = ' default="  ToEscalate  "';
    const source = authored.replace('id="Decision"', 'id="Decision"' + importedDefault);
    for (const xml of [authored, source]) {
      const parsed = bpmn.parse(xml);
      const editor = bpmn.createEditor(parsed);
      try {
        const before = editor.state();
        assert.equal(before.xml, xml);
        const isImported = xml === source;
        const edge = () => editor.drawDetailed().drawing.edges.find(e => e.id === 'ToEscalate');
        assert.equal(edge().source_id, 'Decision');
        assert.equal(edge().target_id, 'Escalate');
        assert.equal(edge().marker, isImported ? 'default' : '');
        const refs = id => before.model.references
          .filter(ref => before.model.elements[ref.owner].id === id)
          .map(ref => [ref.property, ref.text, before.model.elements[ref.target]?.id]);
        assert.deepEqual(refs('ToEscalate'), [
          ['sourceRef', 'Decision', 'Decision'], ['targetRef', 'Escalate', 'Escalate'],
        ]);
        assert.deepEqual(refs('Other'), refs('ToEscalate'));
        const options = editor.gatewayDefaultOptions('Decision');
        assert.deepEqual(options.alternatives.map(flow => flow.id), isImported ? ['Other'] : ['ToEscalate', 'Other']);
        if (!isImported) {
          const updated = editor.apply(setDefault('ToEscalate'));
          assert.equal(updated.xml, xml.replace('name="Approval decision"/>', 'name="Approval decision" default="ToEscalate"/>'));
          assert.equal(edge().source_id, 'Decision');
          assert.equal(edge().marker, 'default');
          assert.equal(editor.undo().xml, xml);
          continue;
        }
        assert.deepEqual(refs('Decision'), [['default', 'ToEscalate', 'ToEscalate']]);
        assert.equal(options.reference, '  ToEscalate  ');
        assert.equal(options.current?.id, 'ToEscalate');
        reject(() => editor.apply(setDefault('ToEscalate')), 'unchanged-default-flow');
        assert.deepEqual(editor.state(), before);
        const changed = editor.apply(setDefault('Other'));
        assert.equal(changed.xml, xml.replace(importedDefault, ' default="Other"'));
        assert.deepEqual(editor.drawDetailed().drawing.edges.filter(e => e.marker === 'default').map(e => e.id), ['Other']);
        assert.deepEqual(editor.undo(), { ...before, canRedo: true });
        reject(() => editor.apply(setDefault('ToEscalate')), 'unchanged-default-flow');
        assert.deepEqual(editor.state(), { ...before, canRedo: true });
        assert.equal(edge().marker, 'default');
        assert.equal(editor.redo().xml, changed.xml);
      } finally {
        editor.dispose();
      }
    }
  });

  test(backend + ': leave non-XML whitespace unresolved in the scoped reference attributes', () => {
    const authored = bpmn.layout(bpmn.parse(draft)).xml;
    for (const [property, original, padded, owner, expectedTarget] of [
      ['sourceRef', 'local:Decision', '&#xA0;Decision', 'ToEscalate', 'Decision'],
      ['targetRef', 'local:Escalate', 'Escalate&#xA0;', 'ToEscalate', 'Escalate'],
      ['default', 'ToEscalate', 'ToEscalate&#xA0;', 'Decision', 'ToEscalate'],
    ]) {
      const xml = property === 'default'
        ? authored.replace('id="Decision"', `id="Decision" default="${padded}"`)
        : authored.replace(fallback, fallback.replace(`${property}="${original}"`, `${property}="${padded}"`));
      const editor = bpmn.createEditor(bpmn.parse(xml));
      try {
        const before = editor.state();
        const reference = before.model.references.find(ref => ref.property === property && before.model.elements[ref.owner].id === owner);
        assert.equal(reference.text.trim(), expectedTarget);
        assert.equal(reference.target, undefined);
        assert.equal(editor.gatewayDefaultOptions('Decision').current, undefined);
        const edge = editor.drawDetailed().drawing.edges.find(e => e.id === 'ToEscalate');
        assert.equal(edge.marker, '');
        if (property !== 'default') {
          assert.equal(edge[property === 'sourceRef' ? 'source_id' : 'target_id'], undefined);
          reject(() => editor.apply(setDefault('ToEscalate')), 'invalid-default-flow');
          assert.deepEqual(editor.state(), before);
        }
      } finally {
        editor.dispose();
      }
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
