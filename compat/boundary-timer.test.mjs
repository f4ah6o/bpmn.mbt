import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bpmn as js } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const draft = readFileSync(new URL('./engine-interchange/boundary-timer-draft.bpmn', import.meta.url), 'utf8');
const documentationDraft = readFileSync(new URL('./fixtures/boundary-timer-documentation.bpmn', import.meta.url), 'utf8');
const bpmnNamespace = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const boundary = '<bpmn:boundaryEvent id="Timer" name="Timeout" attachedToRef=" local:Review " cancelActivity="true" ext:note="keep">';
const closing = '</bpmn:boundaryEvent>';
const outgoing = '<bpmn:sequenceFlow id="Expired" sourceRef="local:Timer" targetRef="local:Escalate"/>';
const withBoundary = (children = '', start = boundary) => draft
  .replace('xmlns:camunda=', 'xmlns:local="urn:bpmn-mbt:boundary-timer" xmlns:ext="urn:extension" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:foreign="urn:foreign" xmlns:camunda=')
  .replace('</bpmn:process>', start + children + closing + outgoing + '</bpmn:process>');
const add = minutes => ({ type: 'addBoundaryTimer', id: 'Timer', minutes });
const update = minutes => ({ type: 'updateBoundaryTimer', id: 'Timer', minutes });
const duration = '<bpmn:timeDuration>PT15M</bpmn:timeDuration>';
const timer = (body = duration, attributes = '') => `<bpmn:timerEventDefinition${attributes}>${body}</bpmn:timerEventDefinition>`;
const reject = (editor, minutes, code) => assert.throws(() => editor.apply(add(minutes)), error => error.diagnostic?.code === code);
const processId = 'BoundaryTimerProcess';
const metadataRoutes = '<ext:routes><bpmn:complexGateway id="Metadata"/>'
  + '<bpmn:sequenceFlow id="FakeIncoming" sourceRef="Metadata" targetRef="local:Timer"/>'
  + '<bpmn:sequenceFlow id="FakeOutgoing" sourceRef="local:Timer" targetRef="Metadata"/>'
  + '</ext:routes>';
const paddedRoute = '<bpmn:sequenceFlow xmlns:q="urn:bpmn-mbt:boundary-timer" id="Expired"'
  + ' sourceRef=" &#9;q:Timer&#10; " targetRef="&#13;q:Escalate &#9;"/>';
const paddedContinuation = 'sourceRef=" &#10;Escalate " targetRef="&#9;TimeoutEnd&#13;"';

for (const [name, bpmn] of [['JS', js], ['Wasm GC', wasm]]) {
  test(name + ': updates the reopened timer text with one undo step', () => {
    const xml = withBoundary('<bpmn:outgoing>local:Expired</bpmn:outgoing>')
      .replace('targetRef="NormalEnd"/>', 'targetRef="NormalEnd"><bpmn:conditionExpression>${approved}</bpmn:conditionExpression></bpmn:sequenceFlow>');
    const draftEditor = bpmn.createEditor(bpmn.layout(bpmn.parse(xml)));
    let authored;
    try {
      assert.equal(draftEditor.boundaryTimerMinutes('Timer'), null);
      authored = draftEditor.apply(add('15'));
    } finally {
      draftEditor.dispose();
    }
    const editor = bpmn.createEditor(bpmn.parse(authored.xml));
    try {
      const before = editor.state();
      const geometry = editor.drawDetailed();
      assert.ok(before.xml.includes('<bpmn:conditionExpression>${approved}</bpmn:conditionExpression>'));
      assert.equal(editor.canAddBoundaryTimer('Timer'), false);
      assert.equal(editor.boundaryTimerMinutes('Timer'), '15');
      assert.equal(editor.boundaryTimerMinutes('Review'), null);
      assert.deepEqual(editor.applyBatchOnDiagram([update('15'), update('15')], geometry.diagram_key), before);
      assert.throws(() => editor.applyBatch([update('30'), update('030')]),
        error => error.diagnostic?.code === 'invalid-boundary-timer-minutes');
      assert.deepEqual(editor.state(), before);
      const after = editor.applyOnDiagram(update('30'), geometry.diagram_key);
      assert.equal(after.xml, before.xml.replace('>PT15M<', '>PT30M<'));
      assert.equal(editor.boundaryTimerMinutes('Timer'), '30');
      assert.deepEqual(editor.drawDetailed(), geometry);
      assert.deepEqual(editor.apply(update('30')), after);
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.state().canUndo, false);
      const undone = editor.state();
      for (const minutes of ['', '0', '030', ' 30', '30 ', '+30', '30.0', '3e1', '３０', '1441', 30, null]) {
        assert.throws(() => editor.apply(update(minutes)), error => error.diagnostic?.code === 'invalid-boundary-timer-minutes');
        assert.deepEqual(editor.state(), undone);
      }
      assert.deepEqual(editor.apply(update('15')), undone);
      assert.deepEqual(editor.redo(), after);

      const reopened = bpmn.createEditor(bpmn.parse(bpmn.stringifyInteroperable(after)));
      try {
        assert.equal(reopened.boundaryTimerMinutes('Timer'), '30');
        for (const minutes of ['1', '1440']) {
          assert.ok(reopened.apply(update(minutes)).xml.includes(`>PT${minutes}M<`));
          assert.equal(reopened.boundaryTimerMinutes('Timer'), minutes);
        }
      } finally {
        reopened.dispose();
      }
    } finally {
      editor.dispose();
    }
  });

  for (const [type, declarations] of [
    ['xsi:type="bpmn:tBoundaryEvent"', ''],
    ['schema:type="foreign:tBoundaryEvent"',
      `xmlns:schema="http://www.w3.org/2001/XMLSchema-instance" xmlns:foreign="${bpmnNamespace}"`],
    ['xsi:type="tBoundaryEvent"', `xmlns="${bpmnNamespace}"`],
  ]) {
    test(name + ': authors and edits a timer with ' + type, () => {
      const xml = withBoundary('', boundary.replace('id="Timer"', `id="Timer" ${type} ${declarations}`));
      const draftEditor = bpmn.createEditor(bpmn.parse(xml));
      let authored;
      try {
        assert.equal(draftEditor.canAddBoundaryTimer('Timer'), true);
        authored = draftEditor.apply(add('15'));
        assert.ok(authored.xml.includes(type));
        assert.ok(authored.xml.includes('>PT15M</bpmn:timeDuration>'));
      } finally {
        draftEditor.dispose();
      }

      const editor = bpmn.createEditor(bpmn.parse(authored.xml));
      try {
        const before = editor.state();
        assert.equal(editor.boundaryTimerMinutes('Timer'), '15');
        const after = editor.apply(update('30'));
        assert.equal(after.xml, before.xml.replace('>PT15M<', '>PT30M<'));
        assert.ok(after.xml.includes(type));
        assert.equal(editor.boundaryTimerMinutes('Timer'), '30');
      } finally {
        editor.dispose();
      }
    });
  }

  test(name + ': retains timer creation on a Boundary Event with a registry type alias', () => {
    const xml = withBoundary('', boundary.replace('id="Timer"', 'id="Timer" xsi:type="bpmn:BoundaryEvent"'));
    const editor = bpmn.createEditor(bpmn.parse(xml));
    try {
      assert.equal(editor.canAddBoundaryTimer('Timer'), true);
      assert.ok(editor.apply(add('15')).xml.includes('>PT15M</bpmn:timeDuration>'));
    } finally {
      editor.dispose();
    }
  });

  test(name + ': rejects ambiguous and decorated timers without changing XML or history', () => {
    const withTimer = withBoundary(timer());
    const unsupported = [
      ['blank event', withBoundary()],
      ['two definitions', withBoundary(timer() + timer())],
      ['competing definition', withBoundary(timer() + '<bpmn:messageEventDefinition/>')],
      ['reference', withBoundary('<bpmn:eventDefinitionRef>local:Shared</bpmn:eventDefinitionRef>' + timer())],
      ['reference attribute', withTimer.replace('id="Timer"', 'id="Timer" eventDefinitionRef="local:Shared"')],
      ['shared definition', withBoundary('<bpmn:eventDefinitionRef>local:Shared</bpmn:eventDefinitionRef>')
        .replace('</bpmn:definitions>', timer(duration, ' id="Shared"') + '</bpmn:definitions>')],
      ['foreign definition', withBoundary(timer().replaceAll('bpmn:timerEventDefinition', 'foreign:timerEventDefinition'))],
      ['definition id', withBoundary(timer(duration, ' id="Shared"'))],
      ['definition type alias', withBoundary(timer(duration, ' xsi:type="bpmn:tTimerEventDefinition"'))],
      ['foreign type on event', withTimer.replace('id="Timer"', 'id="Timer" xsi:type="foreign:tBoundaryEvent"')],
      ['wrong standard type on event', withTimer.replace('id="Timer"', 'id="Timer" xsi:type="bpmn:tStartEvent"')],
      ...[
        ['registry type alias', 'xsi:type="bpmn:BoundaryEvent"'],
        ['registry type with alternate prefixes',
          `xmlns:schema="http://www.w3.org/2001/XMLSchema-instance" xmlns:foreign="${bpmnNamespace}" schema:type="foreign:BoundaryEvent"`],
        ['unprefixed registry type', `xmlns="${bpmnNamespace}" xsi:type="BoundaryEvent"`],
        ['unprefixed type with foreign default namespace', 'xmlns="urn:foreign" xsi:type="tBoundaryEvent"'],
        ['undeclared type prefix', 'xsi:type="unbound:tBoundaryEvent"'],
        ['empty type prefix', `xmlns="${bpmnNamespace}" xsi:type=":tBoundaryEvent"`],
      ].map(([label, attrs]) => [label, withTimer.replace('id="Timer"', `id="Timer" ${attrs}`)]),
      ['locally shadowed type prefix', withTimer
        .replace('xmlns:foreign="urn:foreign"', `xmlns:foreign="${bpmnNamespace}"`)
        .replace('id="Timer"', 'id="Timer" xmlns:foreign="urn:shadow" xsi:type="foreign:tBoundaryEvent"')],
      ['vendor definition attribute', withBoundary(timer(duration, ' ext:note="keep"'))],
      ['definition comment', withBoundary(timer('<!-- keep -->' + duration))],
      ['definition CDATA', withBoundary(timer('<![CDATA[ ]]>' + duration))],
      ['definition mixed text', withBoundary(timer('opaque' + duration))],
      ['definition extension', withBoundary(timer('<bpmn:extensionElements><ext:note/></bpmn:extensionElements>' + duration))],
      ['definition documentation', withBoundary(timer('<bpmn:documentation>Keep</bpmn:documentation>' + duration))],
      ['two durations', withBoundary(timer(duration + duration))],
      ['timeCycle', withBoundary(timer(duration.replaceAll('timeDuration', 'timeCycle')))],
      ['timeDate', withBoundary(timer(duration.replaceAll('timeDuration', 'timeDate')))],
      ['foreign duration', withBoundary(timer(duration.replaceAll('bpmn:timeDuration', 'foreign:timeDuration')))],
      ...['id="Duration"', 'xsi:type="bpmn:tFormalExpression"', 'xsi:nil="true"', 'ext:format="iso"', 'format="iso"', 'xml:space="preserve"']
        .map(attr => [attr, withBoundary(timer(duration.replace('timeDuration>', `timeDuration ${attr}>`)))]),
      ...['', 'PT0M', 'PT015M', 'PT1441M', 'PT0H15M', 'PT15.0M', 'pt15m', 'PT１５M', ' PT15M', 'PT15M ',
        '<![CDATA[PT15M]]>', 'PT<!-- comment -->15M', '<?example keep?>PT15M', '<ext:value/>PT15M']
        .map(value => [value, withBoundary(timer(duration.replace('PT15M', value)))]),
      ['noninterrupting', withTimer.replace('cancelActivity="true"', 'cancelActivity="false"')],
      ['foreign attachment', withTimer.replace('local:Review', 'foreign:Review')],
      ['other host type', withTimer.replace('<bpmn:userTask id="Review"', '<bpmn:task id="Review"')],
      ['cross-scope host', withTimer.replace('<bpmn:userTask id="Review" name="Review"/>',
        '<bpmn:subProcess id="Nested"><bpmn:userTask id="Review"/></bpmn:subProcess>')],
      ['incoming route', withTimer.replace('targetRef="Review"', 'targetRef="Timer"')],
      ['unresolved route', withTimer.replace('targetRef="local:Escalate"', 'targetRef="Missing"')],
    ];
    for (const [label, xml] of unsupported) {
      const editor = bpmn.createEditor(bpmn.parse(xml));
      try {
        const before = editor.state();
        assert.equal(editor.boundaryTimerMinutes('Timer'), null, label);
        assert.throws(() => editor.apply(update('30')), error => error.diagnostic?.code === 'unsupported-boundary-timer', label);
        assert.deepEqual(editor.state(), before, label);
      } finally {
        editor.dispose();
      }
    }
  });

  test(name + ': appends only the timer definition, retaining qualified refs, extensions and DI', () => {
    const xml = withBoundary('<bpmn:documentation>Keep</bpmn:documentation><bpmn:extensionElements><ext:note>Opaque</ext:note></bpmn:extensionElements><!-- keep --><bpmn:outgoing>local:Expired</bpmn:outgoing>');
    const editor = bpmn.createEditor(bpmn.layout(bpmn.parse(xml)));
    try {
      const before = editor.state();
      const geometry = editor.drawDetailed();
      assert.equal(editor.canAddBoundaryTimer('Timer'), true);
      assert.equal(editor.canAddBoundaryTimer('Review'), false);
      for (const minutes of ['', '0', '01', '+1', '-1', ' 1 ', '1.0', '1e2', '١', '1441', '99999999999', 1, null]) {
        reject(editor, minutes, 'invalid-boundary-timer-minutes');
        assert.deepEqual(editor.state(), before);
      }
      const after = editor.applyOnDiagram(add('1'), geometry.diagram_key);
      const insertion = /<bpmn:timerEventDefinition(?: xmlns:bpmn="[^"]+")?>\s*<bpmn:timeDuration(?: xmlns:bpmn="[^"]+")?>PT1M<\/bpmn:timeDuration>\s*<\/bpmn:timerEventDefinition>/g;
      assert.equal([...after.xml.matchAll(insertion)].length, 1);
      assert.equal(after.xml.replace(insertion, ''), before.xml);
      const nextGeometry = editor.drawDetailed();
      assert.deepEqual(nextGeometry.drawing.shapes.map(shape => shape.bounds), geometry.drawing.shapes.map(shape => shape.bounds));
      assert.deepEqual(nextGeometry.drawing.edges, geometry.drawing.edges);
      assert.equal(editor.canAddBoundaryTimer('Timer'), false);
      reject(editor, '1', 'unsupported-boundary-timer');
      assert.deepEqual(editor.state(), after);
      assert.equal(editor.undo().xml, before.xml);
      reject(editor, '01', 'invalid-boundary-timer-minutes');
      assert.equal(editor.state().canRedo, true);
      assert.equal(editor.redo().xml, after.xml);

      const reopened = bpmn.createEditor(bpmn.parse(after.xml));
      try {
        assert.equal(reopened.state().xml, after.xml);
        assert.equal(reopened.canAddBoundaryTimer('Timer'), false);
        assert.match(bpmn.stringifyInteroperable(after), /attachedToRef="Review"/);
      } finally {
        reopened.dispose();
      }
    } finally {
      editor.dispose();
    }
  });

  test(name + ': boundary timer routes ignore opaque BPMN extension descendants', () => {
    const metadata = '<ext:route><ext:sequenceFlow sourceRef="local:Timer" targetRef="Timer">'
      + '<ext:sourceRef>Timer</ext:sourceRef><ext:targetRef>local:Timer</ext:targetRef>'
      + '</ext:sequenceFlow></ext:route>';
    const extensions = `<bpmn:extensionElements>${metadata}</bpmn:extensionElements>`;
    const xml = withBoundary(extensions + '<bpmn:outgoing>local:Expired</bpmn:outgoing>');
    const editor = bpmn.createEditor(bpmn.parse(xml));
    try {
      const before = editor.state();
      assert.equal(editor.canAddBoundaryTimer('Timer'), true);
      const after = editor.apply(add('15'));
      const insertion = /<bpmn:timerEventDefinition(?: xmlns:bpmn="[^"]+")?>\s*<bpmn:timeDuration(?: xmlns:bpmn="[^"]+")?>PT15M<\/bpmn:timeDuration>\s*<\/bpmn:timerEventDefinition>/;
      assert.match(after.xml, insertion);
      assert.equal(after.xml.replace(insertion, ''), before.xml);
      assert.ok(after.xml.includes(extensions));
      assert.ok(after.xml.includes(outgoing));
    } finally {
      editor.dispose();
    }

    for (const [label, invalid] of [
      ['real incoming flow', xml.replace('targetRef="Review"', 'targetRef="Timer"')],
      ['foreign flow outside BPMN extensions', xml.replace('</bpmn:process>',
        `<ext:extensionElements>${metadata}</ext:extensionElements></bpmn:process>`)],
    ]) {
      const rejected = bpmn.createEditor(bpmn.parse(invalid));
      try {
        const before = rejected.state();
        assert.equal(rejected.canAddBoundaryTimer('Timer'), false, label);
        reject(rejected, '15', 'unsupported-boundary-timer');
        assert.deepEqual(rejected.state(), before, label);
      } finally {
        rejected.dispose();
      }
    }
  });

  test(name + ': unavailable boundary timers reject without changing the document or history', () => {
    const unsupported = [
      ['inline timer', withBoundary('<bpmn:timerEventDefinition><bpmn:timeDuration>PT2M</bpmn:timeDuration></bpmn:timerEventDefinition>')],
      ['other kind', withBoundary('<bpmn:messageEventDefinition/>')],
      ['multiple definitions', withBoundary('<bpmn:timerEventDefinition/><bpmn:signalEventDefinition/>')],
      ['shared definition', withBoundary('<bpmn:eventDefinitionRef>local:Shared</bpmn:eventDefinitionRef>')
        .replace('</bpmn:definitions>', '<bpmn:timerEventDefinition id="Shared"/></bpmn:definitions>')],
      ['foreign definition', withBoundary('<foreign:timerEventDefinition/>')],
      ['hidden standard definition', withBoundary('<bpmn:extensionElements><bpmn:timerEventDefinition/></bpmn:extensionElements>')],
      ['malformed incoming route', withBoundary().replace('targetRef="Review"/>', '><bpmn:targetRef>Timer</bpmn:targetRef></bpmn:sequenceFlow>')],
      ['unsupported content', withBoundary('<bpmn:dataOutput id="Data"/>')],
      ['mixed text', withBoundary('opaque')],
      ['noninterrupting', withBoundary('', boundary.replace('cancelActivity="true"', 'cancelActivity="0"'))],
      ['numeric interrupting', withBoundary('', boundary.replace('cancelActivity="true"', 'cancelActivity="1"'))],
      ['padded interrupting', withBoundary('', boundary.replace('cancelActivity="true"', 'cancelActivity=" true "'))],
      ['padded numeric interrupting', withBoundary('', boundary.replace('cancelActivity="true"', 'cancelActivity=" 1 "'))],
      ['padded noninterrupting', withBoundary('', boundary.replace('cancelActivity="true"', 'cancelActivity=" false "'))],
      ['malformed Boolean', withBoundary('', boundary.replace('cancelActivity="true"', 'cancelActivity="yes"'))],
      ['foreign interrupting attribute', withBoundary('', boundary.replace('cancelActivity=', 'ext:cancelActivity='))],
      ['competing interrupting attribute', withBoundary('', boundary.replace('ext:note=', 'ext:cancelActivity='))],
      ['parallel multiple', withBoundary('', boundary.replace('cancelActivity="true"', 'parallelMultiple="true"'))],
      ['external attachment', withBoundary('', boundary.replace('local:Review', 'foreign:Review'))],
      ['unknown prefix', withBoundary('', boundary.replace('local:Review', 'unbound:Review'))],
      ['noncanonical QName', withBoundary('', boundary.replace('local:Review', ':Review'))],
      ['competing attachment attribute', withBoundary('', boundary.replace('ext:note', 'ext:attachedToRef'))],
      ['competing attachment child', withBoundary('<bpmn:attachedToRef>Review</bpmn:attachedToRef>')],
      ['unresolved attachment', withBoundary('', boundary.replace('local:Review', 'Missing'))],
      ['custom host type', withBoundary().replace('id="Review"', 'id="Review" xsi:type="ext:UserTask"')],
      ['custom event type', withBoundary('', boundary.replace('id="Timer"', 'id="Timer" xsi:type="ext:BoundaryEvent"'))],
      ['ordinary task host', withBoundary().replace('<bpmn:userTask id="Review"', '<bpmn:task id="Review"')],
      ['cross-scope host', withBoundary().replace('<bpmn:userTask id="Review" name="Review"/>', '<bpmn:subProcess id="Nested"><bpmn:userTask id="Review"/></bpmn:subProcess>')],
      ['incoming sequence flow', withBoundary().replace('targetRef="Review"', 'targetRef="Timer"')],
      ['unresolved timeout route', withBoundary().replace('targetRef="local:Escalate"', 'targetRef="Missing"')],
      ['unmatched outgoing reference', withBoundary('<bpmn:outgoing>ToNormalEnd</bpmn:outgoing>')],
      ['duplicate event ID', withBoundary().replace('id="NormalEnd"', 'id="Timer"')],
      ['duplicate attachment target ID', withBoundary().replace('id="Escalate"', 'id="Review"')],
    ];
    for (const [label, xml] of unsupported) {
      const editor = bpmn.createEditor(bpmn.parse(xml));
      try {
        const before = editor.state();
        assert.equal(editor.canAddBoundaryTimer('Timer'), false, label);
        reject(editor, '1', 'unsupported-boundary-timer');
        assert.deepEqual(editor.state(), before, label);
      } finally {
        editor.dispose();
      }
    }
  });

  test(name + ': validates triggeredByEvent on a boundary timer route target', () => {
    const cases = [
      ['', true],
      ['triggeredByEvent="false"', true],
      ['triggeredByEvent="0"', true],
      ['triggeredByEvent="&#x9;false&#xA;"', true],
      ['triggeredByEvent="&#xD;0 "', true],
      ['triggeredByEvent="true"', false],
      ['triggeredByEvent="1"', false],
      ['triggeredByEvent="&#x9;true&#xA;"', false],
      ['triggeredByEvent=" 1 "', false],
      ['triggeredByEvent="yes"', false],
      ['triggeredByEvent=" yes "', false],
      ['triggeredByEvent="&#xA0;false&#xA0;"', false],
      ['ext:triggeredByEvent="false"', false],
      ['triggeredByEvent="false" ext:triggeredByEvent="false"', false],
    ];
    for (const [attrs, allowed] of cases) {
      const xml = withBoundary().replace('<bpmn:userTask id="Escalate" name="Escalate"/>',
        `<bpmn:subProcess id="Escalate" ${attrs}/>`);
      const editor = bpmn.createEditor(bpmn.parse(xml));
      try {
        const before = editor.state();
        assert.equal(editor.canAddBoundaryTimer('Timer'), allowed, attrs);
        if (allowed) {
          assert.match(editor.apply(add('15')).xml, />PT15M<\/bpmn:timeDuration>/);
          assert.equal(editor.undo().xml, before.xml);
        } else {
          reject(editor, '15', 'unsupported-boundary-timer');
          assert.deepEqual(editor.state(), before, attrs);
        }
      } finally {
        editor.dispose();
      }
    }
  });

  test(name + ': manually triggers an authored timer with a padded attachment', () => {
    for (const attachment of [' Review ', ' local:Review ']) {
      const xml = withBoundary('', boundary.replace(' local:Review ', attachment).replace(' cancelActivity="true"', ''));
      const editor = bpmn.createEditor(bpmn.parse(xml));
      try {
        const before = editor.state();
        assert.equal(editor.canAddBoundaryTimer('Timer'), true);
        const authored = editor.apply(add('15'));
        assert.ok(authored.xml.includes(`attachedToRef="${attachment}"`));
        assert.deepEqual(bpmn.validateSimulation(authored, 'BoundaryTimerProcess'), []);
        const sim = bpmn.createSimulator(authored, 'BoundaryTimerProcess');
        try {
          assert.deepEqual(sim.step().tokens.map(token => token.at), ['Review']);
          assert.deepEqual(sim.boundaryTargets().map(target => target.host_id), ['Review']);
          const fired = sim.triggerBoundary('Timer');
          assert.deepEqual(fired.tokens.map(token => token.at), ['Escalate']);
          assert.ok(fired.transitions.some(transition => transition.action === 'cancel' && transition.from === 'Review'));
        } finally {
          sim.dispose();
        }
        assert.deepEqual(editor.state(), authored);
        assert.equal(editor.undo().xml, before.xml);
        assert.equal(editor.state().canUndo, false);
        assert.equal(editor.redo().xml, authored.xml);
      } finally {
        editor.dispose();
      }
    }
  });

  test(name + ': excludes documented sequence flows from timer simulation validation', () => {
    const xml = documentationDraft.replace(closing,
      '<bpmn:timerEventDefinition><bpmn:timeDuration>PT15M</bpmn:timeDuration></bpmn:timerEventDefinition>' + closing);
    assert.deepEqual(bpmn.validateSimulation(bpmn.parse(xml), processId), []);
  });

  for (const [label, xml, preserved] of [
    ['opaque BPMN graph entries', withBoundary('<bpmn:outgoing>local:Expired</bpmn:outgoing>')
      .replace('<bpmn:userTask id="Review" name="Review"/>',
      '<bpmn:userTask id="Review" name="Review"><bpmn:extensionElements>' + metadataRoutes
      + '</bpmn:extensionElements></bpmn:userTask>'), [metadataRoutes]],
    ['opaque BPMN documentation', documentationDraft,
      [documentationDraft.match(/<bpmn:documentation>[\s\S]*?<\/bpmn:documentation>/)[0]]],
    ['padded flow endpoints', withBoundary('<bpmn:outgoing>local:Expired</bpmn:outgoing>')
      .replace(outgoing, paddedRoute)
      .replace('sourceRef="Escalate" targetRef="TimeoutEnd"', paddedContinuation), [paddedRoute, paddedContinuation]],
  ]) {
    test(name + ': authors and manually runs a timer with ' + label, () => {
      const editor = bpmn.createEditor(bpmn.parse(xml));
      try {
        const before = editor.state().xml;
        for (const fragment of preserved) assert.ok(before.includes(fragment));
        assert.equal(editor.canAddBoundaryTimer('Timer'), true);
        const authored = editor.apply(add('15'));
        const insertion = /<bpmn:timerEventDefinition(?: xmlns:bpmn="[^"]+")?>\s*<bpmn:timeDuration(?: xmlns:bpmn="[^"]+")?>PT15M<\/bpmn:timeDuration>\s*<\/bpmn:timerEventDefinition>/;
        assert.match(authored.xml, insertion);
        assert.equal(authored.xml.replace(insertion, ''), before);
        assert.deepEqual(bpmn.validateSimulation(authored, processId), []);
        const sim = bpmn.createSimulator(authored, processId);
        try {
          assert.deepEqual(sim.step().tokens.map(token => token.at), ['Review']);
          assert.deepEqual(sim.boundaryTargets().map(target => [target.boundary_id, target.host_id]), [['Timer', 'Review']]);
          const fired = sim.triggerBoundary('Timer');
          assert.deepEqual(fired.tokens.map(token => [token.at, token.arrived_by]), [['Escalate', 'Expired']]);
          assert.ok(fired.transitions.some(t => t.action === 'cancel' && t.from === 'Review'));
          assert.deepEqual(sim.step().tokens.map(token => token.at), ['TimeoutEnd']);
          const completed = sim.step();
          assert.deepEqual(completed.tokens, []);
          assert.deepEqual(completed.diagnostics, []);
          assert.ok(completed.transitions.some(t => t.action === 'end' && t.from === 'TimeoutEnd'));
          assert.deepEqual(sim.reset().tokens.map(token => token.at), ['Start']);
          assert.deepEqual(sim.step().tokens.map(token => token.at), ['Review']);
          assert.deepEqual(sim.step().tokens.map(token => token.at), ['NormalEnd']);
          assert.deepEqual(sim.step().tokens, []);
        } finally {
          sim.dispose();
        }
        assert.deepEqual(editor.state(), authored);
        assert.equal(editor.undo().xml, before);
        assert.equal(editor.redo().xml, authored.xml);
      } finally {
        editor.dispose();
      }
    });
  }

  test(name + ': still rejects real invalid routes in timer simulation', () => {
    const editor = bpmn.createEditor(bpmn.parse(withBoundary().replace(outgoing, paddedRoute)));
    let authored;
    try {
      assert.equal(editor.canAddBoundaryTimer('Timer'), true);
      authored = editor.apply(add('15')).xml;
    } finally {
      editor.dispose();
    }
    for (const [id, xml, code = 'simulation-unsupported'] of [
      ['Timer', authored.replace('targetRef="Review"', 'targetRef="Timer"')],
      ['Timer', authored.replace('</bpmn:process>',
        '<ext:extensionElements>' + metadataRoutes + '</ext:extensionElements></bpmn:process>')],
      ['Expired', authored.replace('&#13;q:Escalate', '&#13;q:Metadata')
        .replace('</bpmn:process>', '<bpmn:extensionElements><bpmn:userTask id="Metadata"/></bpmn:extensionElements></bpmn:process>')],
      ['Expired', authored.replace('&#13;q:Escalate', '&#13;foreign:Escalate')],
      ['Expired', authored.replace('&#13;q:Escalate', '&#13;q:Missing')],
      ['Escalate', authored.replace('id="NormalEnd"', 'id="Escalate"')],
      [processId, authored.replace('<bpmn:process id=', '<bpmn:process id="Outer"><bpmn:extensionElements><ext:payload><bpmn:process id=')
        .replace('</bpmn:process>', '</bpmn:process></ext:payload></bpmn:extensionElements></bpmn:process>'), 'invalid-process'],
    ]) {
      const document = bpmn.parse(xml);
      assert.ok(bpmn.validateSimulation(document, processId).some(d => d.element_id === id), id);
      assert.throws(() => bpmn.createSimulator(document, processId), error => error.diagnostic?.code === code, id);
    }
  });

  test(name + ': accepts explicitly interrupting bare attachments in a standard subprocess', () => {
    const xml = withBoundary('', boundary.replace(' local:Review ', 'Review'))
      .replace('<bpmn:startEvent', '<bpmn:subProcess id="Nested"><bpmn:startEvent')
      .replace('</bpmn:process>', '</bpmn:subProcess></bpmn:process>');
    const editor = bpmn.createEditor(bpmn.parse(xml));
    try {
      assert.equal(editor.canAddBoundaryTimer('Timer'), true);
      const authored = editor.apply(add('1440'));
      assert.match(authored.xml, />PT1440M<\/bpmn:timeDuration>/);
      assert.equal(editor.boundaryTimerMinutes('Timer'), '1440');
      assert.equal(editor.apply(update('30')).xml, authored.xml.replace('>PT1440M<', '>PT30M<'));
    } finally {
      editor.dispose();
    }
  });
}
