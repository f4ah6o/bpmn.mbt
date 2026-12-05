import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bpmn as js } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import {
  documentation, editedInstructions, escapedInstructions, intake,
  qualifiedHtml, reviewStart, withPaddedSubprocess, withReviewDocumentation, withTypedReviewTask, workInstructions,
} from './fixtures/user-task-documentation.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const mixedXml = readFileSync(new URL('./fixtures/boundary-timer-documentation.bpmn', import.meta.url), 'utf8');
const paddedTask = readFileSync(new URL('./fixtures/task-default/typed-padded.bpmn', import.meta.url), 'utf8');
const command = (value, id = 'Review') => ({ type: 'setProperty', id, property: 'documentation', value });
const field = (editor, id = 'Review') => editor.properties(id).find(item => item.key === 'documentation');

function taskAtDepth(depth, body = '') {
  // Definitions, process and task account for three levels.
  const subprocesses = depth - 3;
  return '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:depth">' +
    '<bpmn:process id="DeepProcess">' + '<bpmn:subProcess>'.repeat(subprocesses) +
    '<bpmn:userTask id="DeepTask">' + body + '</bpmn:userTask>' +
    '</bpmn:subProcess>'.repeat(subprocesses) + '</bpmn:process></bpmn:definitions>';
}

function assertUnsupported(bpmn, xml, id = 'Review', extensions = []) {
  const editor = bpmn.createEditor({ xml, extensions });
  try {
    const before = editor.state();
    assert.equal(field(editor, id), undefined);
    for (const value of [editedInstructions, '']) {
      assert.throws(() => editor.apply(command(value, id)),
        error => error.diagnostic?.code === 'unsupported-property' && error.diagnostic.element_id === id);
      assert.deepEqual(editor.state(), before);
    }
  } finally {
    editor.dispose();
  }
}

function assertEditable(editor, id, previous, expectedXml) {
  const before = editor.state();
  assert.equal(field(editor, id)?.value, previous);
  const after = editor.apply(command(workInstructions, id));
  assert.equal(after.xml, expectedXml(before.xml));
  assert.equal(field(editor, id)?.value, workInstructions);
  assert.equal(editor.undo().xml, before.xml);
  assert.equal(editor.state().canUndo, false);
  assert.deepEqual(editor.redo(), after);
}

function assertParsedDrawing(bpmn, editor, drawing) {
  const saved = editor.state();
  const parsed = bpmn.parse(saved.xml);
  assert.equal(parsed.xml, saved.xml);
  assert.deepEqual(bpmn.drawDetailed(parsed), drawing);
  assert.deepEqual(editor.drawDetailed(), drawing);
}

for (const [name, bpmn] of [['JS', js], ['Wasm GC', wasm]]) {
  test(name + ': adds only direct User Task documentation before extensionElements and flow refs', () => {
    const editor = bpmn.createEditor({ xml: intake });
    try {
      const before = editor.state();
      const diagram = editor.drawDetailed();
      assert.equal(field(editor)?.kind, 'Text');
      assert.equal(field(editor)?.value, '');
      assert.deepEqual(editor.apply(command('')), before);
      const added = editor.applyOnDiagram(command(workInstructions), diagram.diagram_key);
      assert.equal(added.xml, bpmn.parse(withReviewDocumentation(documentation(workInstructions))).xml);
      assert.deepEqual(editor.drawDetailed(), diagram);
      const diff = bpmn.diffDetailed(before, added);
      assert.deepEqual(diff.added, []);
      assert.deepEqual(diff.removed, []);
      assert.deepEqual(diff.geometry, []);
      assert.deepEqual(diff.semantic.map(({ id, property }) => [id, property]), [['Review', 'documentation']]);
      assert.deepEqual(editor.apply(command(workInstructions)), added);
      assert.equal(editor.undo().xml, before.xml);
      const undone = editor.state();
      assert.equal(undone.canUndo, false);
      assert.equal(undone.canRedo, true);
      assert.deepEqual(editor.apply(command('')), undone);
      assert.deepEqual(editor.redo(), added);
    } finally {
      editor.dispose();
    }
  });

  test(name + ': preserves documentation spelling, attributes and comments while editing or clearing text', () => {
    const open = '<doc:documentation xmlns:doc="http://www.omg.org/spec/BPMN/20100524/MODEL" ' +
      'id="ReviewInstructions" textFormat="text/plain" ext:owner="caseworker">';
    const close = '</doc:documentation>';
    const comment = '<!-- keep embedded comment -->';
    const original = open + '<!-- before text --><![CDATA[  手順 & ]]>' + comment + '確認&#13;\n  ' + close;
    const editor = bpmn.createEditor({ xml: withReviewDocumentation(original) });
    try {
      const before = editor.state();
      const diagram = editor.drawDetailed();
      const oldText = '  手順 & 確認\r\n  ';
      assert.equal(field(editor)?.value, oldText);
      assert.deepEqual(editor.apply(command(oldText)), before);
      assert.throws(() => editor.apply(command(null)),
        error => error.diagnostic?.code === 'invalid-property');
      assert.deepEqual(editor.state(), before);
      const after = editor.apply(command(editedInstructions));
      const expected = open + '<!-- before text -->' + escapedInstructions + comment + close;
      assert.equal(after.xml, before.xml.replace(original, expected));
      assert.deepEqual(editor.drawDetailed(), diagram);
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.state().canUndo, false);
      assert.deepEqual(editor.redo(), after);

      const reopened = bpmn.createEditor({ xml: after.xml });
      try {
        assert.equal(field(reopened)?.value, editedInstructions);
        const cleared = reopened.apply(command(''));
        assert.equal(cleared.xml, after.xml.replace(escapedInstructions, ''));
        assert.equal(field(reopened)?.value, '');
        assert.deepEqual(reopened.apply(command('')), cleared);
        assert.equal(reopened.undo().xml, after.xml);
        assert.equal(reopened.state().canUndo, false);
      } finally {
        reopened.dispose();
      }
    } finally {
      editor.dispose();
    }
  });

  test(name + ': distinguishes standard documentation from foreign and nested lookalikes', () => {
    const foreign = '<ext:documentation>Vendor metadata</ext:documentation>';
    const nested = '<ext:wrapper>' + documentation('Embedded example') + '</ext:wrapper>';
    const xml = withReviewDocumentation(foreign).replace('<ext:policy>Retain &amp; review</ext:policy>', nested);
    const unprefixed = xml.replace('xmlns:bpmn=', 'xmlns=').replaceAll('bpmn:', '');
    const editor = bpmn.createEditor({ xml: unprefixed });
    try {
      assert.equal(field(editor)?.value, '');
      const before = editor.state();
      const after = editor.apply(command(workInstructions));
      assert.equal(after.xml, before.xml.replace(foreign,
        '<documentation>' + workInstructions + '</documentation>' + foreign));
    } finally {
      editor.dispose();
    }
  });

  test(name + ': leaves unsupported documentation and other task types untouched', () => {
    const html = '<bpmn:documentation textFormat="text/html">&lt;b&gt;HTML&lt;/b&gt;</bpmn:documentation>';
    const multiple = documentation('One') + documentation('Two');
    const mixed = documentation('A<ext:emphasis>nested</ext:emphasis>B');
    const foreignTask = intake.replace('<bpmn:userTask id="Review"',
      '<ext:userTask xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:type="bpmn:tUserTask" id="Review"')
      .replace('</bpmn:userTask>', '</ext:userTask>');
    for (const [xml, id] of [
      [withReviewDocumentation(html), 'Review'],
      [withReviewDocumentation(qualifiedHtml), 'Review'],
      [withReviewDocumentation(multiple), 'Review'],
      [withReviewDocumentation(mixed), 'Review'],
      [mixedXml, 'Review'],
      [foreignTask, 'Review'],
      [intake, 'Approve'],
      [intake, 'Revise'],
    ]) {
      assertUnsupported(bpmn, xml, id);
    }
  });

  test(name + ': resolves qualified documentation formats and rejects ambiguity', () => {
    const format = { name: 'textFormat', type: 'String', isAttr: true, default: 'text/plain' };
    const extension = {
      prefix: 'ext', uri: 'urn:review:extension',
      types: [{ name: 'DocumentationFormat', extends: ['bpmn:Documentation'], properties: [format] }],
    };
    const override = { ...extension, types: [{
      ...extension.types[0],
      properties: [{ ...format, redefines: 'bpmn:Documentation#textFormat' }],
    }] };
    const xml = withReviewDocumentation(qualifiedHtml);
    assertUnsupported(bpmn, xml, 'Review', [override]);
    assertUnsupported(bpmn, xml.replace('ext:textFormat=', 'textFormat="text/plain" ext:textFormat='),
      'Review', [override]);
    assertUnsupported(bpmn, withReviewDocumentation(documentation('Ambiguous defaults')), 'Review', [extension]);

    const editor = bpmn.createEditor({ xml, extensions: [override] });
    try {
      const before = editor.state();
      assert.ok(before.xml.includes(qualifiedHtml));
      const first = editor.apply({ type: 'setName', id: 'Review', name: 'First' });
      const second = editor.apply({ type: 'setName', id: 'Review', name: 'Second' });
      assert.equal(editor.undo().xml, first.xml);
      const withRedo = editor.state();
      assert.equal(withRedo.canUndo, true);
      assert.equal(withRedo.canRedo, true);
      assert.equal(field(editor), undefined);
      assert.throws(() => editor.apply(command(workInstructions)),
        error => error.diagnostic?.code === 'unsupported-property');
      assert.deepEqual(editor.state(), withRedo);
      assert.deepEqual(editor.redo(), second);
      assert.equal(editor.undo().xml, first.xml);
      assert.equal(editor.undo().xml, before.xml);
    } finally {
      editor.dispose();
    }

    const plain = '<bpmn:documentation xmlns:fmt="urn:review:extension" fmt:textFormat="text/plain">Plain instructions</bpmn:documentation>';
    const plainEditor = bpmn.createEditor({ xml: withReviewDocumentation(plain), extensions: [override] });
    try {
      assertEditable(plainEditor, 'Review', 'Plain instructions',
        xml => xml.replace('Plain instructions', workInstructions));
    } finally {
      plainEditor.dispose();
    }

    const htmlDefault = { ...override, types: [{
      ...override.types[0],
      properties: [{ ...override.types[0].properties[0], default: 'text/html' }],
    }] };
    const empty = bpmn.createEditor({ xml: intake, extensions: [htmlDefault] });
    try {
      assertEditable(empty, 'Review', '', xml => xml.replace('<bpmn:extensionElements>',
        '<bpmn:documentation xmlns:ext="urn:review:extension" ext:textFormat="text/plain">' +
        workInstructions + '</bpmn:documentation><bpmn:extensionElements>'));
    } finally {
      empty.dispose();
    }
  });

  test(name + ': respects an HTML descriptor default and explicit plain text format', () => {
    const extensions = [{
      prefix: 'bpmn',
      uri: 'http://www.omg.org/spec/BPMN/20100524/MODEL',
      xml: { tagAlias: 'lowerCase', typePrefix: 't' },
      types: [{
        name: 'Documentation',
        superClass: ['BaseElement'],
        properties: [
          { name: 'text', type: 'String', isBody: true },
          { name: 'textFormat', type: 'String', isAttr: true, default: 'text/html' },
        ],
      }],
    }];
    assertUnsupported(bpmn, withReviewDocumentation(documentation('&lt;b&gt;HTML&lt;/b&gt;')),
      'Review', extensions);

    const plain = '<bpmn:documentation textFormat="text/plain">Plain instructions</bpmn:documentation>';
    const editor = bpmn.createEditor({ xml: withReviewDocumentation(plain), extensions });
    try {
      assertEditable(editor, 'Review', 'Plain instructions',
        xml => xml.replace('Plain instructions', workInstructions));
    } finally {
      editor.dispose();
    }

    const empty = bpmn.createEditor({ xml: intake, extensions });
    try {
      assertEditable(empty, 'Review', '', xml => xml.replace('<bpmn:extensionElements>',
        plain.replace('Plain instructions', workInstructions) + '<bpmn:extensionElements>'));
    } finally {
      empty.dispose();
    }
  });

  test(name + ': edits a standard task narrowed to UserTask by its exact schema type', () => {
    const xml = withReviewDocumentation(documentation('Typed instructions'));
    assertUnsupported(bpmn, withTypedReviewTask(xml, 'bpmn:task', null));
    assertUnsupported(bpmn, withTypedReviewTask(xml, 'ext:task'));
    const extensions = [{
      prefix: 'ext', uri: 'urn:review:extension',
      xml: { tagAlias: 'lowerCase' },
      types: [{ name: 'HumanStep', superClass: ['bpmn:UserTask'] }],
    }];
    assertUnsupported(bpmn, withTypedReviewTask(xml, 'ext:humanStep', null), 'Review', extensions);

    const editor = bpmn.createEditor({ xml: withTypedReviewTask(xml) });
    try {
      const diagram = editor.drawDetailed();
      assertEditable(editor, 'Review', 'Typed instructions',
        xml => xml.replace('Typed instructions', workInstructions));
      assert.deepEqual(editor.drawDetailed(), diagram);
    } finally {
      editor.dispose();
    }
  });

  test(name + ': adds instructions on the padded standard tUserTask fixture', () => {
    const authored = 'xsi:type=" &#9;bpmn:tUserTask&#13; "';
    for (const foreign of ['ext:tUserTask', 'missing:tUserTask', 'bpmn:UserTask']) {
      assertUnsupported(bpmn, paddedTask.replace(authored,
        'xmlns:ext="urn:review:extension" xsi:type=" &#9;' + foreign + '&#13; "'));
    }
    const editor = bpmn.createEditor({ xml: paddedTask });
    try {
      const before = editor.state();
      assert.ok(before.xml.includes(authored));
      const drawing = editor.drawDetailed();
      assertEditable(editor, 'Review', '', xml => xml.replace(/<bpmn:task ([^>]+)\/>/,
        '<bpmn:task $1>' + documentation(workInstructions) + '</bpmn:task>'));
      assertParsedDrawing(bpmn, editor, drawing);
    } finally {
      editor.dispose();
    }
  });

  test(name + ': edits User Tasks under padded standard Transaction and AdHocSubProcess types', () => {
    // JAXP validates the padded QName against BPMN20.xsd. xmllint rejects this spelling.
    for (const type of ['Transaction', 'AdHocSubProcess']) {
      const text = type + ' instructions';
      const fragment = documentation(text);
      assertUnsupported(bpmn, withPaddedSubprocess(fragment, type, 'urn:review:extension'), 'Nested');
      const editor = bpmn.createEditor({ xml: withPaddedSubprocess(fragment, type) });
      try {
        assert.ok(editor.state().xml.includes('xsi:type=" &#9;sub:t' + type + '&#13; "'));
        const drawing = editor.drawDetailed();
        assertEditable(editor, 'Nested', text, xml => xml.replace(fragment, documentation(workInstructions)));
        assertParsedDrawing(bpmn, editor, drawing);
      } finally {
        editor.dispose();
      }
    }
  });

  test(name + ': rejects User Task targets inside documentation and extension metadata', () => {
    const example = '<bpmn:process id="Example"><bpmn:userTask id="ExampleTask">' +
      documentation('Example instructions') + '</bpmn:userTask></bpmn:process>';
    assertUnsupported(bpmn, withReviewDocumentation(documentation(example)), 'ExampleTask');
    assertUnsupported(bpmn, intake.replace('Retain &amp; review', example), 'ExampleTask');
  });

  test(name + ': rejects example User Tasks inside Script and Text Annotation bodies', () => {
    const example = '<bpmn:process id="Example"><bpmn:userTask id="ExampleTask">' +
      documentation('Example instructions') + '</bpmn:userTask></bpmn:process>';
    const script = '<bpmn:scriptTask id="Script"><bpmn:script>' + example +
      '</bpmn:script></bpmn:scriptTask>';
    const annotation = '<bpmn:textAnnotation id="Annotation"><bpmn:text>' + example +
      '</bpmn:text></bpmn:textAnnotation>';
    for (const fragment of [script, annotation]) {
      assertUnsupported(bpmn, intake.replace(reviewStart, fragment + reviewStart), 'ExampleTask');
    }
  });

  test(name + ': rejects User Tasks under arbitrary or foreign model container lookalikes', () => {
    const task = '<bpmn:userTask id="ExampleTask">' +
      documentation('Example instructions') + '</bpmn:userTask>';
    const wrapped = '<ext:wrapper><bpmn:subProcess id="Example">' + task +
      '</bpmn:subProcess></ext:wrapper>';
    assertUnsupported(bpmn, intake.replace(reviewStart, wrapped + reviewStart), 'ExampleTask');
    const foreign = '<ext:subProcess xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
      'xsi:type="bpmn:tSubProcess" id="Example">' + task + '</ext:subProcess>';
    assertUnsupported(bpmn, intake.replace(reviewStart, foreign + reviewStart), 'ExampleTask');
  });

  test(name + ': edits standard User Tasks inside a subprocess and a nested subprocess', () => {
    for (const containerCount of [1, 2]) {
      const old = documentation('Subprocess instructions');
      const xml = intake.replace(reviewStart, '<bpmn:subProcess>'.repeat(containerCount) +
        '<bpmn:userTask id="Nested">' + old + '</bpmn:userTask>' +
        '</bpmn:subProcess>'.repeat(containerCount) + reviewStart);
      const editor = bpmn.createEditor({ xml });
      try {
        const before = editor.state();
        assert.equal(field(editor, 'Nested')?.value, 'Subprocess instructions');
        const after = editor.apply(command(workInstructions, 'Nested'));
        assert.equal(after.xml, before.xml.replace(old, documentation(workInstructions)));
        assert.equal(editor.undo().xml, before.xml);
        assert.equal(editor.state().canUndo, false);
        assert.deepEqual(editor.redo(), after);
      } finally {
        editor.dispose();
      }
    }
  });

  test(name + ': refuses documentation beyond the XML depth limit and preserves both histories', () => {
    const editor = bpmn.createEditor({ xml: taskAtDepth(512) });
    try {
      const original = editor.state();
      const first = editor.apply({ type: 'setName', id: 'DeepTask', name: 'First' });
      const second = editor.apply({ type: 'setName', id: 'DeepTask', name: 'Second' });
      assert.equal(editor.undo().xml, first.xml);
      const withRedo = editor.state();
      assert.equal(withRedo.canUndo, true);
      assert.equal(withRedo.canRedo, true);
      assert.equal(field(editor, 'DeepTask')?.value, '');
      assert.deepEqual(editor.apply(command('', 'DeepTask')), withRedo);
      assert.throws(() => editor.apply(command(workInstructions, 'DeepTask')),
        error => error.diagnostic?.code === 'invalid-xml' && error.diagnostic.element_id === 'DeepTask');
      assert.deepEqual(editor.state(), withRedo);
      assert.deepEqual(editor.redo(), second);
      assert.equal(editor.undo().xml, first.xml);
      assert.equal(editor.undo().xml, original.xml);
      assert.equal(editor.state().canUndo, false);
    } finally {
      editor.dispose();
    }
  });

  test(name + ': adds and edits documentation at the XML depth limit', () => {
    const editor = bpmn.createEditor({ xml: taskAtDepth(511) });
    try {
      const before = editor.state();
      const added = editor.apply(command(workInstructions, 'DeepTask'));
      assert.equal(added.xml, bpmn.parse(taskAtDepth(511, documentation(workInstructions))).xml);
      assert.equal(field(editor, 'DeepTask')?.value, workInstructions);
      const updated = editor.apply(command(editedInstructions, 'DeepTask'));
      assert.equal(updated.xml, added.xml.replace(workInstructions, escapedInstructions));
      assert.equal(editor.undo().xml, added.xml);
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.state().canUndo, false);
      assert.equal(editor.redo().xml, added.xml);
      assert.deepEqual(editor.redo(), updated);
    } finally {
      editor.dispose();
    }
  });

  test(name + ': rejects unsupported xsi:type and xsi:nil on tasks and documentation', () => {
    const xsi = 'xmlns:x="http://www.w3.org/2001/XMLSchema-instance"';
    for (const attr of ['x:type="ext:HumanStep"', 'x:type="ext:tUserTask"',
      'x:type="bpmn:tScriptTask"', 'x:nil="true"', 'x:nil="false"']) {
      const xml = withReviewDocumentation(documentation('Saved')).replace(reviewStart,
        '<bpmn:userTask id="Review" name="Review request" ' + xsi + ' ' + attr + '>');
      assertUnsupported(bpmn, xml);
    }
    for (const attr of ['x:type="bpmn:tScriptTask"', 'x:type="ext:tDocumentation"',
      'x:type="missing:tDocumentation"', 'x:nil="true"', 'x:nil="0"']) {
      const open = '<bpmn:documentation ' + xsi + ' ' + attr;
      const fragment = attr.startsWith('x:nil') ? open + '/>' : open + '>Saved</bpmn:documentation>';
      assertUnsupported(bpmn, withReviewDocumentation(fragment));
    }
    const shadowed = '<doc:documentation xmlns:doc="http://www.omg.org/spec/BPMN/20100524/MODEL" ' +
      'xmlns:bpmn="urn:other" ' + xsi + ' x:type="bpmn:tDocumentation">Saved</doc:documentation>';
    assertUnsupported(bpmn, withReviewDocumentation(shadowed));
  });

  test(name + ': accepts exact standard xsi:type on tasks and documentation', () => {
    const xsi = 'xmlns:x="http://www.w3.org/2001/XMLSchema-instance"';
    const model = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
    const beforeText = 'Saved instructions';
    for (const declaration of ['xmlns:local="' + model + '" x:type="local:tDocumentation"',
      'xmlns="' + model + '" x:type="tDocumentation"']) {
      const xml = withReviewDocumentation('<bpmn:documentation ' + declaration + '>' +
        beforeText + '</bpmn:documentation>').replace(reviewStart,
        '<bpmn:userTask id="Review" name="Review request" ' + xsi + ' x:type="bpmn:tUserTask">');
      const editor = bpmn.createEditor({ xml });
      try {
        const before = editor.state();
        assert.equal(field(editor)?.value, beforeText);
        const after = editor.apply(command(workInstructions));
        assert.equal(after.xml, before.xml.replace(beforeText, workInstructions));
        assert.equal(editor.undo().xml, before.xml);
        assert.equal(editor.state().canUndo, false);
      } finally {
        editor.dispose();
      }
    }
  });
}
