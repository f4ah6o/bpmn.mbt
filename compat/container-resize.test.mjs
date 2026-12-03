import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = readFileSync(new URL('./fixtures/subprocess-growth.bpmn', import.meta.url), 'utf8');
const address = { diagramKey: 'D', diKey: 'A_di' };
const bounds = (editor, id) => editor.draw('D').shapes.find(shape => shape.id === id).bounds;
const route = (editor, id) => editor.draw('D').edges.find(edge => edge.id === id).points;
const hasCode = (code) => error => error.diagnostic?.code === code;

for (const [name, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('grows only the active subprocess, preserves stationary routes, and undoes once · ' + name, () => {
    const editor = api.createEditor({ xml });
    try {
      const before = editor.state();
      const alternate = editor.draw('Alternate');
      const routes = Object.fromEntries(['AC', 'UC', 'External'].map(id => [id, route(editor, id)]));
      const point = { x: 290, y: 240 };
      assert.throws(() => editor.apply({ type: 'moveDi', ...address, ...point }), hasCode('outside-container'));
      assert.deepEqual(editor.state(), before);
      const moved = editor.moveTaskGrowingSubprocess(address, point);
      assert.deepEqual(bounds(editor, 'S'), { x: 80, y: 80, width: 314, height: 226 });
      assert.deepEqual(bounds(editor, 'A'), { ...point, width: 80, height: 42 });
      assert.deepEqual(bounds(editor, 'U'), { x: 205, y: 115, width: 75, height: 35 });
      assert.deepEqual(bounds(editor, 'Lane'), { x: 0, y: 0, width: 640, height: 500 });
      assert.deepEqual(editor.draw('Alternate'), alternate);
      assert.deepEqual(route(editor, 'UC'), routes.UC);
      assert.notDeepEqual(route(editor, 'AC'), routes.AC);
      assert.equal(route(editor, 'External')[0].x, 394);
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.state().canUndo, false);
      assert.equal(editor.redo().xml, moved.xml);
      assert.equal(editor.moveTaskGrowingSubprocess(address, point).xml, moved.xml);
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.state().canUndo, false);
    } finally { editor.dispose(); }
  });

  test('checks only the added area, preserving an existing boundary overlap · ' + name, () => {
    const withTimer = xml.replace('x="213" y="180" width="75"', 'x="240" y="180" width="80"')
      .replace('<bpmn:sequenceFlow id="AC"', '<bpmn:boundaryEvent id="Timer" attachedToRef="C"><bpmn:timerEventDefinition><bpmn:timeDuration>PT5M</bpmn:timeDuration></bpmn:timerEventDefinition></bpmn:boundaryEvent><bpmn:sequenceFlow id="AC"')
      .replace('<bpmndi:BPMNEdge id="AC_di"', '<bpmndi:BPMNShape id="Timer_di" bpmnElement="Timer"><dc:Bounds x="302" y="183" width="36" height="36"/></bpmndi:BPMNShape><bpmndi:BPMNEdge id="AC_di"');
    const editor = api.createEditor({ xml: withTimer });
    try {
      const checkpoint = editor.state();
      const timer = bounds(editor, 'Timer');
      // Only the bottom grows; the timer overlaps the unchanged right edge.
      editor.moveTaskGrowingSubprocess(address, { x: 110, y: 250 });
      assert.deepEqual(bounds(editor, 'S'), { x: 80, y: 80, width: 240, height: 236 });
      assert.deepEqual(bounds(editor, 'Timer'), timer);
      assert.equal(editor.undo().xml, checkpoint.xml);
      const undone = editor.state();
      // The added right band, unlike the bottom, would cover part of the timer.
      assert.throws(() => editor.moveTaskGrowingSubprocess(address, { x: 260, y: 120 }), hasCode('invalid-container-growth'));
      assert.deepEqual(editor.state(), undone);
    } finally { editor.dispose(); }
  });

  test('rejects left, sibling overlap, lane overflow, and invalid coordinates without losing redo · ' + name, () => {
    const editor = api.createEditor({ xml });
    try {
      editor.moveTaskGrowingSubprocess(address, { x: 125, y: 130 });
      assert.deepEqual(bounds(editor, 'S'), { x: 80, y: 80, width: 240, height: 190 });
      const checkpoint = editor.undo();
      for (const point of [{ x: 72, y: 127 }, { x: 530, y: 145 }, { x: 300, y: 450 }]) {
        assert.throws(() => editor.moveTaskGrowingSubprocess(address, point), hasCode('invalid-container-growth'));
        assert.deepEqual(editor.state(), checkpoint);
      }
      assert.throws(() => editor.moveTaskGrowingSubprocess(address, { x: Number.NaN, y: 200 }), hasCode('invalid-geometry'));
      assert.deepEqual(editor.state(), checkpoint);
      assert.throws(() => editor.moveTaskGrowingSubprocess({ diagramKey: 'D', diKey: 'Outside_di' }, { x: 300, y: 300 }), hasCode('invalid-container-growth'));
      assert.deepEqual(editor.state(), checkpoint);
    } finally { editor.dispose(); }
  });

  test('rolls back parent growth when the child move fails its own lane check · ' + name, () => {
    const childLane = xml.replace('<bpmn:flowNodeRef>S</bpmn:flowNodeRef>', '')
      .replace(/<bpmndi:BPMNShape id="Lane_di".*?<\/bpmndi:BPMNShape>/, '')
      .replace('<bpmn:task id="A"', '<bpmn:laneSet id="Inner"><bpmn:lane id="TaskLane"><bpmn:flowNodeRef>A</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet><bpmn:task id="A"')
      .replace('<bpmndi:BPMNShape id="A_di"', '<bpmndi:BPMNShape id="TaskLane_di" bpmnElement="TaskLane" isHorizontal="true"><dc:Bounds x="90" y="100" width="135" height="65"/></bpmndi:BPMNShape><bpmndi:BPMNShape id="A_di"');
    const editor = api.createEditor({ xml: childLane });
    try {
      const checkpoint = editor.state();
      // The parent may grow; the addressed child still cannot leave its lane.
      assert.throws(() => editor.moveTaskGrowingSubprocess(address, { x: 290, y: 240 }), hasCode('outside-container'));
      assert.deepEqual(editor.state(), checkpoint);
      assert.deepEqual(bounds(editor, 'S'), { x: 80, y: 80, width: 240, height: 190 });
    } finally { editor.dispose(); }
  });

  test('refuses growth with attached boundary events instead of redocking them implicitly · ' + name, () => {
    const boundary = '<bpmn:boundaryEvent id="Boundary" attachedToRef="A"><bpmn:timerEventDefinition><bpmn:timeDuration>PT5M</bpmn:timeDuration></bpmn:timerEventDefinition></bpmn:boundaryEvent>';
    const editor = api.createEditor({ xml: xml.replace('<bpmn:sequenceFlow id="AC"', boundary + '<bpmn:sequenceFlow id="AC"') });
    try {
      const checkpoint = editor.state();
      assert.throws(() => editor.moveTaskGrowingSubprocess(address, { x: 290, y: 240 }),
        error => hasCode('invalid-container-growth')(error) && error.message.includes('boundary event'));
      assert.deepEqual(editor.state(), checkpoint);
    } finally { editor.dispose(); }
  });

  test('does not guess between expanded representations or move a collapsed frame · ' + name, () => {
    const duplicate = xml.replace('<bpmndi:BPMNShape id="A_di"', '<bpmndi:BPMNShape id="S_2" bpmnElement="S" isExpanded="true"><dc:Bounds x="95" y="95" width="230" height="170"/></bpmndi:BPMNShape><bpmndi:BPMNShape id="A_di"');
    const collapsed = xml.replace('id="S_di" bpmnElement="S" isExpanded="true"', 'id="S_di" bpmnElement="S" isExpanded="false"');
    for (const [source, code] of [[duplicate, 'ambiguous-container'], [collapsed, 'invalid-container-growth']]) {
      const editor = api.createEditor({ xml: source });
      try {
        const checkpoint = editor.state();
        assert.throws(() => editor.moveTaskGrowingSubprocess(address, { x: 285, y: 235 }), hasCode(code));
        assert.deepEqual(editor.state(), checkpoint);
      } finally { editor.dispose(); }
    }
  });
}

const nestedXml = readFileSync(new URL('./fixtures/nested-subprocess-growth.bpmn', import.meta.url), 'utf8');
const drilldownAddress = { diagramKey: 'Drilldown', diKey: 'A_detail' };
const drilldownPoint = { x: 248, y: 120 };
const drilldownPlane = '<bpmndi:BPMNPlane id="DrilldownPlane" bpmnElement="Outer">';
const inDrilldown = (source, shape) => source.replace(drilldownPlane, drilldownPlane + shape);
const outerDetail = '<bpmndi:BPMNShape id="Outer_detail" bpmnElement="Outer" isExpanded="true"><dc:Bounds x="45" y="30" width="320" height="255"/></bpmndi:BPMNShape>';
const both = { x: 290, y: 240 };
const withThirdFrame = (width) => nestedXml
  .replace('<bpmn:flowNodeRef>Outer</bpmn:flowNodeRef>', '<bpmn:flowNodeRef>Third</bpmn:flowNodeRef>')
  .replace('<bpmn:subProcess id="Outer"', '<bpmn:subProcess id="Third"><bpmn:subProcess id="Outer"')
  .replace('    <bpmn:task id="Outside"/>', '    </bpmn:subProcess><bpmn:task id="Outside"/>')
  .replace('id="External" sourceRef="Outer"', 'id="External" sourceRef="Third"')
  .replace('<bpmndi:BPMNShape id="Outer_di"', `<bpmndi:BPMNShape id="Third_di" bpmnElement="Third" isExpanded="true"><dc:Bounds x="30" y="20" width="${width}" height="340"/></bpmndi:BPMNShape><bpmndi:BPMNShape id="Outer_di"`);

for (const [name, api] of [['JS', bpmn], ['Wasm GC', wasm]]) {
  test('grows in the addressed drilldown without creating its plane-root frame · ' + name, () => {
    const editor = api.createEditor({ xml: nestedXml });
    try {
      const before = editor.state();
      const detail = editor.draw('Drilldown');
      const main = editor.draw('D');
      const alternate = editor.draw('Alternate');
      const moved = editor.moveTaskGrowingSubprocess(drilldownAddress, drilldownPoint);
      const grown = editor.draw('Drilldown');
      assert.deepEqual(grown.shapes, detail.shapes.map(shape => {
        if (shape.id === 'S') return { ...shape, bounds: { ...shape.bounds, width: 272 } };
        if (shape.id === 'A') return { ...shape, bounds: { ...shape.bounds, ...drilldownPoint } };
        return shape;
      }));
      assert.deepEqual(editor.draw('D'), main);
      assert.deepEqual(editor.draw('Alternate'), alternate);
      const maskBounds = xml => xml.replace(
        /(<bpmndi:BPMNShape id="(?:A|S)_detail"[^>]*>)\s*<dc:Bounds[^>]*\/>/g, '$1',
      );
      assert.equal(maskBounds(moved.xml), maskBounds(before.xml));
      assert.equal(editor.undo().xml, before.xml);
      assert.equal(editor.state().canUndo, false);
      assert.equal(editor.redo().xml, moved.xml);
      assert.deepEqual(editor.draw('Drilldown'), grown);
      assert.equal(editor.state().canRedo, false);
    } finally { editor.dispose(); }
  });

  test('stops frame growth at the addressed drilldown root · ' + name, () => {
    const editor = api.createEditor({ xml: inDrilldown(withThirdFrame(450), outerDetail) });
    try {
      const main = editor.draw('D');
      editor.moveTaskGrowingSubprocess(drilldownAddress, both);
      const detail = editor.draw('Drilldown').shapes;
      assert.deepEqual(detail.find(shape => shape.id === 'Outer').bounds,
        { x: 45, y: 30, width: 373, height: 300 });
      assert.equal(detail.some(shape => shape.id === 'Third'), false);
      assert.deepEqual(editor.draw('D'), main);
    } finally { editor.dispose(); }
  });

  test('rejects missing in-plane frames, invalid visible roots and fixed drilldown limits · ' + name, () => {
    const planeFor = root => drilldownPlane.replace('bpmnElement="Outer"', `bpmnElement="${root}"`);
    const cases = [
      ['missing frame in process plane', nestedXml.replace(drilldownPlane, planeFor('Process'))],
      ['missing frame in collaboration plane', nestedXml.replace(drilldownPlane, planeFor('Collaboration'))],
      ['missing intermediate frame', withThirdFrame(450).replace(drilldownPlane, planeFor('Third'))],
      ['task outside the selected root', inDrilldown(nestedXml, outerDetail).replace(drilldownPlane, planeFor('S')),
        'invalid-container-growth', { x: 325, y: 35 }, { ...drilldownAddress, diKey: 'Stationary_detail' }],
      ['collapsed visible plane root', inDrilldown(nestedXml, outerDetail.replace('true', 'false'))],
      ['ambiguous visible plane root', inDrilldown(nestedXml, outerDetail + outerDetail.replace('Outer_detail', 'Outer_duplicate')), 'ambiguous-container'],
      ['added-band overlap', nestedXml.replace('id="Stationary_detail" bpmnElement="Stationary"><dc:Bounds x="320" y="35"',
        'id="Stationary_detail" bpmnElement="Stationary"><dc:Bounds x="325" y="200"')],
      ['fixed lane with omitted root', inDrilldown(nestedXml,
        '<bpmndi:BPMNShape id="Lane_detail" bpmnElement="Lane" isHorizontal="true"><dc:Bounds x="0" y="0" width="340" height="500"/></bpmndi:BPMNShape>')],
      ['fixed frame above visible root', inDrilldown(withThirdFrame(370), outerDetail +
        '<bpmndi:BPMNShape id="Third_detail" bpmnElement="Third" isExpanded="true"><dc:Bounds x="30" y="20" width="370" height="340"/></bpmndi:BPMNShape>'),
      'invalid-container-growth', both],
    ];
    for (const [label, xml, code = 'invalid-container-growth', point = drilldownPoint, task = drilldownAddress] of cases) {
      const editor = api.createEditor({ xml });
      try {
        const before = editor.state();
        const renamed = editor.apply({ type: 'setName', id: 'A', name: 'Renamed task' });
        assert.equal(editor.undo().xml, before.xml);
        const checkpoint = editor.state();
        assert.throws(() => editor.moveTaskGrowingSubprocess(task, point), hasCode(code), label);
        assert.deepEqual(editor.state(), checkpoint, label);
        assert.equal(editor.redo().xml, renamed.xml, label);
      } finally { editor.dispose(); }
    }
  });

  test('grows nested frames only on overflowing axes and preserves authored DI · ' + name, () => {
    const editor = api.createEditor({ xml: nestedXml });
    try {
      const before = editor.state().xml;
      const alternate = editor.draw('Alternate');
      const external = route(editor, 'External');
      const innerLink = route(editor, 'InnerLink');
      const stationary = editor.draw('D');
      const steps = [
        [{ x: 248, y: 120 }, [272, 190], [320, 255]],
        [{ x: 290, y: 120 }, [314, 190], [373, 255]],
        [{ x: 110, y: 240 }, [240, 226], [320, 300]],
        [both, [314, 226], [373, 300]],
      ];
      for (const [point, [width, height], [outerWidth, outerHeight]] of steps) {
        const moved = editor.moveTaskGrowingSubprocess(address, point);
        assert.deepEqual(bounds(editor, 'S'), { x: 80, y: 80, width, height });
        assert.deepEqual(bounds(editor, 'Outer'), { x: 45, y: 30, width: outerWidth, height: outerHeight });
        assert.deepEqual(bounds(editor, 'A'), { ...point, width: 80, height: 42 });
        assert.deepEqual(editor.draw('Alternate'), alternate);
        const drawn = editor.draw('D');
        assert.deepEqual(drawn.shapes.filter(s => !['A', 'S', 'Outer'].includes(s.id)),
          stationary.shapes.filter(s => !['A', 'S', 'Outer'].includes(s.id)));
        assert.deepEqual(route(editor, 'UC'), stationary.edges.find(e => e.id === 'UC').points);
        if (outerWidth === 320 && outerHeight === 255) assert.deepEqual(route(editor, 'External'), external);
        if (outerWidth > 320) assert.equal(route(editor, 'External')[0].x, 418);
        const start = route(editor, 'InnerLink')[0];
        assert.notDeepEqual(route(editor, 'InnerLink'), innerLink);
        assert.ok(start.x === 80 || start.x === 80 + width || start.y === 80 || start.y === 80 + height);
        // Mask only the changed bounds/waypoints. Shape IDs, references and the rest of the XML must match.
        const maskEdits = xml => xml.replace(
          /(<bpmndi:BPMNShape id="(?:A|S|Outer)_di"[^>]*>)\s*<dc:Bounds[^>]*\/>/g, '$1',
        ).replace(
          /(<bpmndi:BPMNEdge id="(?:AC|External|InnerLink)_di"[^>]*>)[\s\S]*?(<\/bpmndi:BPMNEdge>)/g,
          '$1$2',
        );
        assert.equal(maskEdits(moved.xml), maskEdits(before));
        assert.equal(editor.undo().xml, before);
        assert.equal(editor.state().canUndo, false);
        assert.equal(editor.redo().xml, moved.xml);
        assert.equal(editor.state().canRedo, false);
        assert.equal(editor.undo().xml, before);
      }
    } finally { editor.dispose(); }
  });

  test('rejects nested growth atomically at fixed boundaries and invalid representations · ' + name, () => {
    const boundary = '<bpmn:boundaryEvent id="Boundary" attachedToRef="Outer"><bpmn:timerEventDefinition/></bpmn:boundaryEvent>';
    const outerShape = '<bpmndi:BPMNShape id="Outer_di" bpmnElement="Outer" isExpanded="true">';
    const cases = [
      ['lane', nestedXml.replace('width="640" height="500"', 'width="640" height="320"'), 'invalid-container-growth'],
      ['pool', nestedXml.replace(/<bpmndi:BPMNShape id="Lane_di".*?<\/bpmndi:BPMNShape>/, '')
        .replace('width="660" height="520"', 'width="660" height="320"'), 'invalid-container-growth'],
      ['third frame', withThirdFrame(370), 'invalid-container-growth'],
      ['collapsed outer', nestedXml.replace(outerShape, outerShape.replace('true', 'false')), 'invalid-container-growth'],
      ['ambiguous outer', nestedXml.replace(outerShape,
        '<bpmndi:BPMNShape id="Outer_duplicate" bpmnElement="Outer" isExpanded="true"><dc:Bounds x="50" y="35" width="320" height="255"/></bpmndi:BPMNShape>' + outerShape), 'ambiguous-container'],
      ['inner added band', nestedXml.replace('x="320" y="35" width="40" height="35"', 'x="325" y="200" width="30" height="35"'), 'invalid-container-growth'],
      ['outer added band', nestedXml.replace('x="550" y="145" width="65"', 'x="400" y="145" width="65"'), 'invalid-container-growth'],
      ['unrelated outer representation', nestedXml.replace(outerShape,
        '<bpmndi:BPMNShape id="Outer_duplicate" bpmnElement="Outer" isExpanded="true"><dc:Bounds x="400" y="100" width="80" height="100"/></bpmndi:BPMNShape>' + outerShape), 'invalid-container-growth'],
      ['unmanaged outer boundary event', nestedXml.replace('<bpmn:task id="Outside"/>', boundary + '<bpmn:task id="Outside"/>'), 'invalid-container-growth'],
      ['task lane after both frame edits', nestedXml.replace(/<bpmndi:BPMNShape id="Lane_di".*?<\/bpmndi:BPMNShape>/, '')
        .replace('<bpmn:task id="A"',
        '<bpmn:laneSet id="InnerLanes"><bpmn:lane id="TaskLane"><bpmn:flowNodeRef>A</bpmn:flowNodeRef></bpmn:lane></bpmn:laneSet><bpmn:task id="A"')
        .replace('<bpmndi:BPMNShape id="A_di"',
          '<bpmndi:BPMNShape id="TaskLane_di" bpmnElement="TaskLane" isHorizontal="true"><dc:Bounds x="90" y="100" width="135" height="65"/></bpmndi:BPMNShape><bpmndi:BPMNShape id="A_di"'), 'outside-container'],
      ['invalid resulting extent', nestedXml, 'invalid-geometry', { x: 999999910, y: 240 }],
    ];
    for (const [label, xml, code, point = both] of cases) {
      const editor = api.createEditor({ xml });
      try {
        const before = editor.state();
        editor.apply({ type: 'setName', id: 'Outside', name: 'First' });
        const first = editor.state();
        editor.apply({ type: 'setName', id: 'Outside', name: 'Second' });
        const second = editor.state();
        const checkpoint = editor.undo();
        assert.ok(checkpoint.canUndo && checkpoint.canRedo);
        assert.throws(() => editor.moveTaskGrowingSubprocess(address, point), hasCode(code), label);
        assert.deepEqual(editor.state(), checkpoint, label);
        assert.equal(editor.redo().xml, second.xml, label);
        assert.equal(editor.undo().xml, first.xml, label);
        assert.equal(editor.undo().xml, before.xml, label);
      } finally { editor.dispose(); }
    }
  });

  test('preserves a stationary boundary event overlapping the untouched inner right edge · ' + name, () => {
    const xml = nestedXml.replace('x="213" y="180" width="75"', 'x="240" y="180" width="80"')
      .replace('<bpmn:sequenceFlow id="AC"', '<bpmn:boundaryEvent id="Timer" attachedToRef="C"><bpmn:timerEventDefinition/></bpmn:boundaryEvent><bpmn:sequenceFlow id="AC"')
      .replace('<bpmndi:BPMNEdge id="AC_di"', '<bpmndi:BPMNShape id="Timer_di" bpmnElement="Timer"><dc:Bounds x="302" y="183" width="36" height="36"/></bpmndi:BPMNShape><bpmndi:BPMNEdge id="AC_di"');
    const editor = api.createEditor({ xml });
    try {
      const timer = bounds(editor, 'Timer');
      editor.moveTaskGrowingSubprocess(address, { x: 110, y: 240 });
      assert.equal(bounds(editor, 'Outer').height, 300);
      assert.deepEqual(bounds(editor, 'Timer'), timer);
    } finally { editor.dispose(); }
  });

  test('a third expanded frame stays fixed when the two grown frames fit · ' + name, () => {
    const editor = api.createEditor({ xml: withThirdFrame(450) });
    try {
      const third = bounds(editor, 'Third');
      const thirdRoute = route(editor, 'External');
      editor.moveTaskGrowingSubprocess(address, both);
      assert.deepEqual(bounds(editor, 'Third'), third);
      assert.deepEqual(route(editor, 'External'), thirdRoute);
      assert.equal(bounds(editor, 'Outer').width, 373);
    } finally { editor.dispose(); }
  });
}
