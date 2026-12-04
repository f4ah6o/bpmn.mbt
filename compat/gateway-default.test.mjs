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

const editCondition = (value, id = 'ToEscalate') =>
  ({ type: 'setProperty', id, property: 'conditionExpression', value });
const conditionField = (editor, id = 'ToEscalate') =>
  editor.properties(id).find(field => field.key === 'conditionExpression');
const withCondition = (flow, condition) =>
  flow.replace('/>', '>' + condition + '</bpmn:sequenceFlow>');
const plainCondition = '<bpmn:conditionExpression>imported</bpmn:conditionExpression>';
const decoratedCondition = '<bpmn:conditionExpression xmlns:ext="urn:preserved" xsi:type="bpmn:tFormalExpression" language="urn:example"><![CDATA[imported]]><!--keep--></bpmn:conditionExpression>';
const formalType = ' xsi:type="bpmn:tFormalExpression"';
const formalCondition = plainCondition.replace('>', formalType + '>');

for (const [backend, bpmn] of [['JS', js], ['Wasm', wasm]]) {
  test(backend + ': clear a plain formal condition using the flow namespace scope', () => {
    const scopedFlow = fallback.replace(' id=', ' xmlns:式="http://www.omg.org/spec/BPMN/20100524/MODEL" id=');
    const aliased = formalCondition.replace('xsi:type="bpmn:tFormalExpression"',
      'schema:type=" &#9;式:tFormalExpression&#13;&#10; "');
    const scoped = draft.replace(fallback, scopedFlow)
      .replace('xmlns:xsi=', 'xmlns:schema=')
      .replaceAll('xsi:type=', 'schema:type=');
    for (const [source, flow, expression, isDefault] of [
      [draft, fallback, formalCondition, false],
      [withDefault, fallback, formalCondition, true],
      [scoped, scopedFlow, aliased, false],
    ]) {
      const xml = source.replace(flow, withCondition(flow, '\n' + expression + '\n'));
      const editor = bpmn.createEditor(bpmn.parse(xml));
      try {
        const before = editor.state();
        const savedExpression = before.xml.match(/<bpmn:conditionExpression[^>]*>imported<\/bpmn:conditionExpression>/)?.[0];
        assert.ok(savedExpression);
        assert.equal(conditionField(editor).condition_edit, isDefault ? 'clear-only' : undefined);
        const cleared = editor.apply(editCondition(''));
        assert.equal(cleared.xml, before.xml.replace(savedExpression, ''));
        assert.equal(conditionField(editor).condition_edit, isDefault ? 'locked' : undefined);
        assert.equal(editor.gatewayDefaultOptions('Decision').current?.id, isDefault ? 'ToEscalate' : undefined);
        assert.equal(editor.gatewayDefaultOptions('Decision').alternatives.some(flow => flow.id === 'ToEscalate'), !isDefault);
        assert.deepEqual(editor.undo(), { ...before, canRedo: true });
        assert.deepEqual(editor.redo(), cleared);
        assert.equal(bpmn.parse(cleared.xml).xml, cleared.xml);
      } finally {
        editor.dispose();
      }
    }
  });

  test(backend + ': preserve authored and unsupported conditions on rejected clear', () => {
    const foreignDeclaration = 'xmlns:foreign="urn:foreign" ';
    const namespaced = withDefault.replace('xmlns:xsi=', foreignDeclaration + 'xmlns:xsi=');
    const rebound = fallback.replace(' id=', ' xmlns:typeName="urn:foreign" id=');
    const foreign = fallback.replace('bpmn:sequenceFlow', 'foreign:sequenceFlow xsi:type="bpmn:tSequenceFlow"');
    const cases = [
      ...['foreign:tFormalExpression', 'missing:tFormalExpression', 'tFormalExpression',
        ':tFormalExpression', 'bpmn::tFormalExpression', 'bpmn: tFormalExpression',
        'bpmn :tFormalExpression', 'bpmn:tFormalExpression:extra', '1bpmn:tFormalExpression',
        'bpmn:tFormalExpression&#xA0;', 'bpmn:tExpression', 'bpmn:tformalExpression'].map(type =>
        [type, fallback, formalCondition.replace('bpmn:tFormalExpression', type)]),
      ['foreign type attribute', fallback, formalCondition.replace('xsi:type', 'foreign:type')],
      ['unqualified type attribute', fallback, formalCondition.replace('xsi:type', 'type')],
      ['language', fallback, formalCondition.replace('>', ' language="urn:language">')],
      ['foreign attribute', fallback, formalCondition.replace('>', ' foreign:keep="true">')],
      ['local declaration', fallback, formalCondition.replace('>',
        ' xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL">')],
      ['condition rebind', fallback, formalCondition.replace('bpmn:tFormalExpression', 'typeName:tFormalExpression')
        .replace('>', ' xmlns:typeName="urn:foreign">')],
      ['flow rebind', rebound, formalCondition.replace('bpmn:tFormalExpression', 'typeName:tFormalExpression')],
      ['comment', fallback, formalCondition.replace('imported', '<!-- retained -->imported')],
      ['CDATA', fallback, formalCondition.replace('imported', '<![CDATA[imported]]>')],
      ['mixed content', fallback, formalCondition.replace('imported', 'imported<foreign:detail/>')],
      ['processing instruction', fallback, formalCondition.replace('imported', '<?keep imported?>imported')],
      ['duplicate', fallback, formalCondition + plainCondition, 'ambiguous-condition'],
      ['foreign flow typed as SequenceFlow', foreign, formalCondition],
    ];
    for (const [reason, flow, expression, code = 'decorated-condition'] of cases) {
      const decorated = withCondition(flow, expression);
      const xml = namespaced
        .replace('xmlns:xsi=', 'xmlns:typeName="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:xsi=')
        .replace(fallback, flow === foreign ? decorated.replace('</bpmn:sequenceFlow>', '</foreign:sequenceFlow>') : decorated);
      const editor = bpmn.createEditor(bpmn.parse(xml));
      try {
        editor.apply({ type: 'setName', id: 'Approved', name: 'Changed' });
        const before = editor.undo();
        assert.equal(conditionField(editor).condition_edit, flow === foreign ? undefined : 'locked', reason);
        reject(() => editor.apply(editCondition('')), code);
        reject(() => editor.applyBatch([
          { type: 'setName', id: 'Approved', name: 'Uncommitted' }, editCondition(''),
        ]), code);
        assert.deepEqual(editor.state(), before, reason);
      } finally {
        editor.dispose();
      }
    }

    const unsupportedSlot = formalCondition.replaceAll('bpmn:conditionExpression', 'bpmn:formalExpression');
    const editor = bpmn.createEditor(bpmn.parse(withDefault.replace(fallback, withCondition(fallback, unsupportedSlot))));
    try {
      const before = editor.state();
      assert.equal(conditionField(editor).condition_edit, 'locked');
      assert.equal(editor.apply(editCondition('')).xml, before.xml);
    } finally {
      editor.dispose();
    }
  });

  test(backend + ': block only nonempty condition writes on the active default', () => {
    const padded = fallback.replace('local:Decision', ' &#9;local:Decision&#13; ')
      .replace('local:Escalate', ' &#10;local:Escalate ');
    const source = bpmn.layout(bpmn.parse(withDefault.replace(fallback, fallback + alternative))).xml
      .replace(oldDefault, ' default=" &#9;local:ToEscalate&#13; "')
      .replace(fallback, padded);
    for (const [imported, mode] of [
      ['', 'locked'],
      [plainCondition, 'clear-only'],
      ['<bpmn:conditionExpression/>', 'clear-only'],
      [decoratedCondition, 'locked'],
      [plainCondition.repeat(2), 'locked'],
    ]) {
      const xml = imported ? source.replace(padded, withCondition(padded, imported)) : source;
      const editor = bpmn.createEditor(bpmn.parse(xml));
      try {
        assert.equal(editor.state().xml, xml);
        assert.equal(conditionField(editor).condition_edit, mode);
        assert.equal(conditionField(editor).value, imported.includes('imported') ? 'imported' : '');
        const renamed = editor.apply({ type: 'setName', id: 'Approved', name: 'Changed' });
        const before = editor.undo();
        for (const value of ['new expression', ' \t']) {
          reject(() => editor.applyBatch([setDefault(null), setDefault('Other'), editCondition(value, 'Other')]),
            'conditioned-default-flow');
          reject(() => editor.applyBatch([{ type: 'setName', id: 'Approved', name: 'Uncommitted' }, editCondition(value)]),
            imported === plainCondition.repeat(2) ? 'ambiguous-condition' : 'conditioned-default-flow');
          assert.deepEqual(editor.state(), before);
        }
        assert.equal(editor.redo().xml, renamed.xml);
        editor.undo();
        if (imported === plainCondition || imported === decoratedCondition) {
          assert.deepEqual(editor.apply(editCondition('imported')), { ...before, canUndo: true, canRedo: false });
          assert.equal(editor.undo().xml, xml);
        }
        if (mode === 'clear-only') {
          const cleared = editor.apply(editCondition(''));
          assert.equal(cleared.xml, source);
          assert.equal(conditionField(editor).condition_edit, 'locked');
          assert.equal(editor.undo().xml, xml);
          assert.equal(editor.redo().xml, source);
          editor.undo();
        } else if (imported) {
          const checkpoint = editor.state();
          reject(() => editor.apply(editCondition('')), imported === decoratedCondition ? 'decorated-condition' : 'ambiguous-condition');
          assert.deepEqual(editor.state(), checkpoint);
        } else {
          assert.equal(editor.apply(editCondition('')).xml, xml);
          editor.undo();
        }
        if (imported !== plainCondition.repeat(2)) {
          const edited = editor.applyBatch([setDefault('Other'), editCondition('changed')]);
          assert.equal(conditionField(editor).value, 'changed');
          assert.equal(conditionField(editor).condition_edit, undefined);
          assert.equal(conditionField(editor, 'Other').condition_edit, 'locked');
          assert.equal(editor.undo().xml, xml);
          assert.equal(editor.redo().xml, edited.xml);
        }
      } finally {
        editor.dispose();
      }
    }
  });

  test(backend + ': honor only unique scoped defaults with valid topology', () => {
    const namespace = withDefault.replace('xmlns:local=', 'xmlns:ext="urn:external" xmlns:local=');
    const cases = [
      ['nondefault', draft],
      ['other gateway kind', withDefault.replace('exclusiveGateway', 'inclusiveGateway')],
      ['foreign declaration', namespace.replace(' default=', ' ext:default=')],
      ['ambiguous declaration', withDefault.replace(oldDefault, oldDefault + ' bpmn:default="ToApprove"')],
      ['multiple tokens', withDefault.replace(oldDefault, ' default="ToEscalate ToApprove"')],
      ['external default', namespace.replace('local:ToEscalate', 'ext:ToEscalate')],
      ['unresolved default', namespace.replace('local:ToEscalate', 'missing:ToEscalate')],
      ['non-XML padding', withDefault.replace('local:ToEscalate', 'local:ToEscalate&#xA0;')],
      ['mismatched source', withDefault.replace(fallback, fallback.replace('local:Decision', 'local:Submitted'))],
      ['external source', namespace.replace(fallback, fallback.replace('local:Decision', 'ext:Decision'))],
      ['unresolved target', withDefault.replace(fallback, fallback.replace('local:Escalate', 'local:Missing'))],
      ['ambiguous owner', withDefault.replace(fallback, fallback + '<bpmn:exclusiveGateway id="Decision"/>')],
      ['ambiguous target', withDefault.replace(fallback, fallback + '<bpmn:task id="Escalate"/>')],
      ['edge in another scope', withDefault.replace(fallback, '<bpmn:subProcess id="Nested">' + fallback + '</bpmn:subProcess>')],
      ['target in another scope', withDefault.replace('</bpmn:process>', '</bpmn:process><bpmn:process id="OtherProcess"><bpmn:task id="Outside"/></bpmn:process>')
        .replace(fallback, fallback.replace('local:Escalate', 'Outside'))],
      ['start target', withDefault.replace(fallback, fallback.replace('local:Escalate', 'local:Submitted'))],
      ['boundary target', withDefault.replace('<bpmn:userTask id="Escalate"', '<bpmn:boundaryEvent id="Escalate"')],
      ['event subprocess target', withDefault.replace('<bpmn:userTask id="Escalate"', '<bpmn:subProcess triggeredByEvent="true" id="Escalate"')],
      ['foreign gateway', namespace.replace('<bpmn:exclusiveGateway', '<ext:exclusiveGateway xsi:type="bpmn:tExclusiveGateway"')],
      ['foreign edge', namespace.replace(fallback, fallback.replace('<bpmn:sequenceFlow', '<ext:sequenceFlow xsi:type="bpmn:tSequenceFlow"'))],
    ];
    for (const [reason, xml] of cases) {
      const editor = bpmn.createEditor(bpmn.parse(xml));
      try {
        const before = editor.state().xml;
        assert.equal(conditionField(editor).condition_edit, undefined, reason);
        assert.equal(editor.apply(editCondition('allowed')).xml.includes('>allowed</bpmn:conditionExpression>'), true, reason);
        assert.equal(editor.undo().xml, before, reason);
      } finally {
        editor.dispose();
      }
    }
    const editor = bpmn.createEditor(bpmn.parse(withDefault.replace(fallback, fallback.repeat(2))));
    try {
      const before = editor.state();
      reject(() => editor.apply(editCondition('blocked by existing ID validation')), 'duplicate-id');
      assert.deepEqual(editor.state(), before);
    } finally {
      editor.dispose();
    }
  });
}
