import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bpmn as js } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const draft = readFileSync(new URL('./engine-interchange/boundary-timer-draft.bpmn', import.meta.url), 'utf8');
const boundary = '<bpmn:boundaryEvent id="Timer" name="Timeout" attachedToRef=" local:Review " cancelActivity="1" ext:note="keep">';
const closing = '</bpmn:boundaryEvent>';
const outgoing = '<bpmn:sequenceFlow id="Expired" sourceRef="local:Timer" targetRef="local:Escalate"/>';
const withBoundary = (children = '', start = boundary) => draft
  .replace('xmlns:camunda=', 'xmlns:local="urn:bpmn-mbt:boundary-timer" xmlns:ext="urn:extension" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:foreign="urn:foreign" xmlns:camunda=')
  .replace('</bpmn:process>', start + children + closing + outgoing + '</bpmn:process>');
const add = minutes => ({ type: 'addBoundaryTimer', id: 'Timer', minutes });
const reject = (editor, minutes, code) => assert.throws(() => editor.apply(add(minutes)), error => error.diagnostic?.code === code);

for (const [name, bpmn] of [['JS', js], ['Wasm GC', wasm]]) {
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
      ['noninterrupting', withBoundary('', boundary.replace('cancelActivity="1"', 'cancelActivity="0"'))],
      ['malformed Boolean', withBoundary('', boundary.replace('cancelActivity="1"', 'cancelActivity="yes"'))],
      ['parallel multiple', withBoundary('', boundary.replace('cancelActivity="1"', 'parallelMultiple="true"'))],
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

  test(name + ': accepts explicitly interrupting bare attachments in a standard subprocess', () => {
    const xml = withBoundary('', boundary.replace(' local:Review ', 'Review').replace('cancelActivity="1"', 'cancelActivity="true"'))
      .replace('<bpmn:startEvent', '<bpmn:subProcess id="Nested"><bpmn:startEvent')
      .replace('</bpmn:process>', '</bpmn:subProcess></bpmn:process>');
    const editor = bpmn.createEditor(bpmn.parse(xml));
    try {
      assert.equal(editor.canAddBoundaryTimer('Timer'), true);
      assert.match(editor.apply(add('1440')).xml, />PT1440M<\/bpmn:timeDuration>/);
    } finally {
      editor.dispose();
    }
  });
}
