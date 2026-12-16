import assert from 'node:assert/strict';
const upper = s => s[0].toUpperCase() + s.slice(1);
const loops = {
  none: '',
  loop: '<standardLoopCharacteristics/>',
  parallel: '<multiInstanceLoopCharacteristics/>',
  sequential: '<multiInstanceLoopCharacteristics isSequential="1"/>'
};
const globals = ['globalTask', 'globalUserTask', 'globalManualTask', 'globalScriptTask', 'globalBusinessRuleTask'];
const events = {
  startEvent: ['none', 'message', 'timer', 'conditional', 'signal', 'multiple', 'parallelMultiple'],
  intermediateCatchEvent: ['message', 'timer', 'conditional', 'signal', 'link', 'multiple', 'parallelMultiple'],
  intermediateThrowEvent: ['none', 'message', 'escalation', 'signal', 'link', 'compensate', 'multiple'],
  boundaryEvent: ['message', 'timer', 'error', 'escalation', 'cancel', 'compensate', 'conditional', 'signal', 'multiple', 'parallelMultiple'],
  endEvent: ['none', 'message', 'signal', 'escalation', 'error', 'cancel', 'compensate', 'terminate', 'multiple']
};
function definition(symbol) {
  if (symbol === 'none') return '';
  if (symbol === 'multiple' || symbol === 'parallelMultiple') return '<messageEventDefinition/><signalEventDefinition/>';
  if (symbol === 'conditional') return '<conditionalEventDefinition><condition>test</condition></conditionalEventDefinition>';
  if (symbol === 'link') return '<linkEventDefinition name="next"/>';
  return '<' + symbol + 'EventDefinition/>';
}

function render(api, rows, { roots = '', before = '', container = 'process', extraDI = '' } = {}) {
  const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
      xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
      targetNamespace="urn:notation" xmlns:tns="urn:notation">
    ${roots}<${container} id="P">${before}${rows.map(r => r.xml).join('')}</${container}>
    <d:BPMNDiagram id="D"><d:BPMNPlane id="Plane" bpmnElement="P">
      ${rows.map(({id, expanded = false, di = '', width = 120, height = 80}, i) =>
        `<d:BPMNShape id="${id}_di" bpmnElement="${id}" isExpanded="${expanded}" ${di}>
          <dc:Bounds x="${i % 10 * 140 + (120-width)/2}" y="${Math.floor(i / 10) * 100 + (80-height)/2}" width="${width}" height="${height}"/>
        </d:BPMNShape>`).join('')}
      ${extraDI}
    </d:BPMNPlane></d:BPMNDiagram></definitions>`;
  const document = api.parse(xml);
  const beforeRender = api.stringify(document);
  const shapes = api.draw(document, 'D').shapes;
  const svg = api.renderSvg(document, 'D');
  api.capture(svg, rows.map(({id}) => ({id, ...shapes.find(s => s.id === id).bounds})), xml);
  assert.equal(api.stringify(document), beforeRender);
  const svgById = new Map(svg.split('<g data-element="').slice(1).map(chunk => [chunk.split('"')[0], chunk]));
  return new Map(shapes.map(shape => [shape.id, { shape, svg: svgById.get(shape.id) }]));
}

export function notationCases(register, runtime, backend) {
  // Each invocation owns its captured sheets, even under concurrent test runners.
  function test(title, check) {
    register(title, () => {
      const sheets = [];
      check({ ...backend, capture(svg, regions, xml) { sheets.push({ svg, regions, xml }); } });
      assert.ok(sheets.length, title);
      return sheets;
    });
  }

  test('task and subprocess marker combinations · ' + runtime, api => {
    const rows = [];
    for (const type of ['task','sendTask','receiveTask','serviceTask','userTask','scriptTask','manualTask','businessRuleTask','transaction','subProcess','adHocSubProcess', ...globals]) {
      const global = globals.includes(type);
      const tag = global ? 'callActivity' : type;
      const sub = ['transaction', 'subProcess', 'adHocSubProcess'].includes(tag);
      for (const expanded of sub ? [false,true] : [false]) {
        for (const [loop, body] of Object.entries(loops)) {
          for (const compensation of [false,true]) {
            const id = 'Node' + rows.length;
            const call = global ? `calledElement="tns:${type}"` : '';
            const xml = `<${tag} id="${id}" ${call} isForCompensation="${compensation}">${body}</${tag}>`;
            const expected = [loop !== 'none' && loop, compensation && 'compensation', tag === 'adHocSubProcess' && 'adhoc', sub && !expanded && 'collapsed'].filter(Boolean);
            rows.push({ id, expanded, xml, expected, global, type, sub });
          }
        }
      }
    }
    const result = render(api, rows, {roots: globals.map(type => `<${type} id="${type}"/>`).join('')});
    for (const { id, expected, global, type, sub } of rows) {
      const { shape, svg } = result.get(id);
      assert.equal(shape.symbol, upper(type), id);
      assert.deepEqual([...svg.matchAll(/data-marker="([^"]+)"/g)].map(m => m[1]), expected, id);
      if (global) assert.match(svg, /<rect[^>]+stroke-width="3"/, id);
      if (type === 'transaction') assert.equal(svg.match(/<rect/g).length, 2);
      if (!sub && !['task','globalTask'].includes(type)) assert.match(svg, /<g transform="translate\(.*?\)" fill=/, id);
    }
  });

  test('event rings, trigger symbols and throwing fill · ' + runtime, api => {
    const rows = [];
    for (const [type, symbols] of Object.entries(events)) {
      for (const symbol of symbols) {
        const boundary = type === 'boundaryEvent';
        const both = boundary && !['error','cancel','compensate'].includes(symbol);
        for (const interrupt of both ? [true, false] : [true]) {
          const id = 'Event' + rows.length;
          const attrs = boundary ? `attachedToRef="Host" cancelActivity="${interrupt}"` : '';
          const parallel = symbol === 'parallelMultiple' ? 'parallelMultiple="true"' : '';
          const xml = `<${type} id="${id}" ${attrs} ${parallel}>${definition(symbol)}</${type}>`;
          rows.push({ id, type, symbol, xml, interrupt, width: 40, height: 40 });
        }
      }
    }
    const result = render(api, rows, {before:'<transaction id="Host"/>'});
    for (const { id, type, symbol, interrupt } of rows) {
      const { shape, svg } = result.get(id);
      const throwing = ['endEvent', 'intermediateThrowEvent'].includes(type);
      assert.equal(shape.throwing, throwing, id);
      assert.equal(shape.dashed, !interrupt, id);
      const expected = symbol === 'none' ? upper(type) : upper(symbol) + (symbol.toLowerCase().endsWith('multiple') ? '' : 'EventDefinition');
      assert.equal(shape.symbol, expected, id);
      const rings = ['startEvent','endEvent'].includes(type) ? 1 : 2;
      assert.equal(svg.match(/<ellipse /g)?.length, rings, id);
      assert.equal(svg.match(/stroke-dasharray="5 3"/g)?.length ?? 0, interrupt ? 0 : rings, id);
      if (symbol !== 'none') assert.ok(svg.includes(`translate(${shape.bounds.x+20} ${shape.bounds.y+20})" fill="${throwing ? 'currentColor' : 'none'}"`), id);
      if (symbol === 'cancel' && !throwing) assert.match(svg, /<path d="M-8-5L[^"]+Z"/);
    }
  });

  test('collapsed event subprocess reproduces the start trigger and interruption policy · ' + runtime, api => {
    const rows = [];
    for (const trigger of ['message', 'timer', 'signal', 'conditional', 'error', 'escalation', 'compensate', 'multiple', 'parallelMultiple']) {
      for (const interrupt of ['error','compensate'].includes(trigger) ? [true] : [true,false]) {
        for (const expanded of [false, true]) {
          const id = 'Sub' + rows.length;
          const parallel = trigger === 'parallelMultiple' ? 'parallelMultiple="true"' : '';
          rows.push({ id, expanded, interrupt,
            xml: `<subProcess id="${id}" triggeredByEvent="true"><startEvent id="${id}_start" ${parallel} isInterrupting="${interrupt}">${definition(trigger)}</startEvent></subProcess>` });
        }
      }
    }
    const result = render(api, rows);
    for (const { id, expanded, interrupt } of rows) {
      const { svg } = result.get(id);
      assert.equal(svg.includes('data-marker="event-start"'), !expanded, id);
      assert.equal(svg.includes('data-marker="collapsed"'), !expanded, id);
      assert.equal(svg.includes('<g transform="translate(0 0)" fill="none">'), !expanded, id);
      assert.equal(svg.includes('r="15" fill="none" stroke-dasharray'), !expanded && !interrupt, id);
    }
  });

  test('gateway variants, instantiating receive and collection references · ' + runtime, api => {
    const rows = [
      ['Empty', '<exclusiveGateway id="Empty"/>','ExclusiveGateway'],
      ['Marked', '<exclusiveGateway id="Marked"/>','ExclusiveGateway'],
      ['Parallel', '<parallelGateway id="Parallel"/>','ParallelGateway'],
      ['Inclusive', '<inclusiveGateway id="Inclusive"/>','InclusiveGateway'],
      ['Complex', '<complexGateway id="Complex"/>','ComplexGateway'],
      ['Event', '<eventBasedGateway id="Event"/>','EventBasedGateway'],
      ['Start', '<eventBasedGateway id="Start" instantiate="true"/>','InstantiatingEventGateway'],
      ['Par', '<eventBasedGateway id="Par" instantiate="true" eventGatewayType="Parallel"/>','ParallelEventGateway'],
      ['Receive', '<receiveTask id="Receive" instantiate="true"/>','InstantiatingReceiveTask'],
      ['Data', '<dataObjectReference id="Data" dataObjectRef="Source"/>','DataObjectReference']
    ].map(([id, xml, symbol]) => ({id, xml, symbol,
      ...(id === 'Marked' && { di: 'isMarkerVisible="true"' }),
      ...(symbol.endsWith('Gateway') && { width: 50, height: 50 })
    }));
    const result = render(api, rows, { before: '<dataObject id="Source" isCollection="true"/>' });
    for (const { id, symbol } of rows) {
      const { shape, svg } = result.get(id);
      assert.equal(shape.symbol, symbol);
      if (symbol === 'ExclusiveGateway') assert.equal(shape.marked, id === 'Marked');
      if (id === 'Data') assert.match(svg, /data-marker="parallel"/);
      else assert.equal(svg.includes('<g transform="translate('), id !== 'Empty', id);
    }
  });

  test('choreography loop and collapse markers remain above participant bands · ' + runtime, api => {
    const rows = [];
    const loopTypes = { None: '', Standard: 'loop', MultiInstanceSequential: 'sequential', MultiInstanceParallel: 'parallel' };
    for (const tag of ['choreographyTask','subChoreography','callChoreography']) {
      for (const [loop, marker] of Object.entries(loopTypes)) {
        for (const expanded of tag === 'choreographyTask' ? [false] : [false,true]) {
          const id = 'Interaction' + rows.length;
          const call = tag === 'callChoreography' ? 'calledChoreographyRef="tns:Detail"' : '';
          const flow = tag === 'choreographyTask' ? '<messageFlowRef>Request</messageFlowRef>' : '';
          rows.push({ id, expanded, marker, collapsed: tag !== 'choreographyTask' && !expanded,
            xml: `<${tag} id="${id}" ${call} loopType="${loop}" initiatingParticipantRef="A"><participantRef>A</participantRef><participantRef>B</participantRef>${flow}</${tag}>` });
        }
      }
    }
    const extraDI = rows.map(({id}, i) =>
      `<d:BPMNShape id="Band${i}" bpmnElement="B" participantBandKind="bottom_non_initiating" choreographyActivityShape="${id}_di">
          <dc:Bounds x="${i % 10 * 140}" y="${Math.floor(i / 10) * 100 + 60}" width="120" height="20"/>
      </d:BPMNShape>`).join('');
    const result = render(api, rows, { roots: '<choreography id="Detail"/>', before: '<participant id="A"/><participant id="B"/><messageFlow id="Request" sourceRef="A" targetRef="B"/>', container: 'choreography', extraDI });
    for (const { id, marker, collapsed } of rows) {
      const { shape, svg } = result.get(id);
      assert.deepEqual([...svg.matchAll(/data-marker="([^"]+)"/g)].map(m => m[1]), [marker, collapsed && 'collapsed'].filter(Boolean), id);
      for (const [,y] of svg.matchAll(/data-marker="[^"]+" transform="translate\(\S+ (\d+)\)"/g)) {
        assert.equal(Number(y), shape.bounds.y + 50, id);
      }
    }
  });
  test('atomic, local and external call activities · ' + runtime, api => {
    const rows = [];
    for (const target of ['', 'tns:Process', 'tns:External']) {
      for (const expanded of [true, false]) {
        const id = 'Call' + rows.length;
        const attr = target ? `calledElement="${target}"` : '';
        rows.push({ id, expanded, target, xml: `<callActivity id="${id}" ${attr}/>` });
      }
    }
    const result = render(api, rows, { roots: '<process id="Process"/>' });
    for (const { id, target, expanded } of rows) {
      const { shape, svg } = result.get(id);
      assert.equal(shape.symbol, 'CallActivity');
      assert.match(svg, /<rect[^>]+stroke-width="3"/);
      assert.equal(svg.includes('data-marker="collapsed"'), !!target && !expanded, id);
    }
  });

  test('data objects, stores, inputs, outputs and artifacts · ' + runtime, api => {
    const rows = [
      { id: 'Incoming', kind: 'data', arrow: 'none' },
      { id: 'Outgoing', kind: 'data', arrow: 'currentColor' },
      { id: 'InputSet', kind: 'data', arrow: 'none', collection: true },
      { id: 'OutputSet', kind: 'data', arrow: 'currentColor', collection: true },
      { id: 'Object', kind: 'data', xml: '<dataObject id="Object"/>' },
      { id: 'Many', kind: 'data', xml: '<dataObject id="Many" isCollection="true"/>', collection: true },
      { id: 'Reference', kind: 'data', xml: '<dataObjectReference id="Reference" dataObjectRef="Object"/>' },
      { id: 'Store', kind: 'store', xml: '<dataStoreReference id="Store" dataStoreRef="Ledger"/>' },
      { id: 'Group', kind: 'group', xml: '<group id="Group"/>' },
      { id: 'Note', kind: 'annotation', xml: '<textAnnotation id="Note"><text>Note</text></textAnnotation>' },
    ].map(row => row.kind === 'data' ? { ...row, width: 40, height: 56 } : row);
    const result = render(api, rows, {
      roots: '<dataStore id="Ledger"/>',
      before: '<ioSpecification><dataInput id="Incoming"/><dataInput id="InputSet" isCollection="true"/>' +
        '<dataOutput id="Outgoing"/><dataOutput id="OutputSet" isCollection="true"/><inputSet/><outputSet/></ioSpecification>'
    });
    for (const { id, kind, arrow, collection } of rows) {
      const { shape, svg } = result.get(id);
      assert.equal(shape.kind, kind, id);
      assert.equal(svg.includes('data-marker="parallel"'), !!collection, id);
      if (arrow) assert.ok(svg.includes(`fill="${arrow}" d="M0-2H5V-4L10 0 5 4V2H0Z"`), id);
      if (kind === 'group') assert.match(svg, /stroke-dasharray="9 4 2 4"/);
      if (kind === 'annotation') assert.match(svg, /M14 0H0V80H14/);
      if (kind === 'store') assert.match(svg, /<ellipse /);
    }
  });

  test('pool, lane, conversation and message shapes · ' + runtime, api => {
    const rows = [
      { id: 'Closed', xml: '<participant id="Closed"/>', kind: 'pool' },
      { id: 'Open', xml: '<participant id="Open" processRef="Process"/>', kind: 'pool', process: true },
      { id: 'Vertical', xml: '<participant id="Vertical" processRef="Other"/>', kind: 'pool', process: true, vertical: true },
      { id: 'Multiple', xml: '<participant id="Multiple"><participantMultiplicity/></participant>', kind: 'pool' },
      { id: 'Lane', kind: 'lane' }, { id: 'Column', kind: 'lane', vertical: true },
      { id: 'Topic', xml: '<conversation id="Topic"/>', kind: 'conversation' },
      { id: 'Sub', xml: '<subConversation id="Sub"/>', kind: 'conversation' },
      { id: 'Call', xml: '<callConversation id="Call" calledCollaborationRef="Shared"/>', kind: 'conversation' },
      { id: 'Envelope', kind: 'message-shape', width: 48, height: 32 }
    ].map(row => ({ ...row, di: 'isHorizontal="' + !row.vertical + '"' }));
    const result = render(api, rows, { container: 'collaboration', roots:
      '<process id="Process"><laneSet><lane id="Lane"/></laneSet></process>' +
      '<process id="Other"><laneSet><lane id="Column"/></laneSet></process>' +
      '<globalConversation id="Shared"><conversation id="Detail"/></globalConversation><message id="Envelope"/>' });
    for (const {id, kind, vertical, process} of rows) {
      const { shape, svg } = result.get(id);
      assert.equal(shape.kind, kind, id);
      assert.equal(shape.horizontal, !vertical, id);
      assert.equal(shape.pool_with_process, !!process, id);
      if (process) assert.match(svg, vertical ? /h120"/ : /v80"/);
      if (kind === 'conversation') {
        assert.match(svg, /<polygon /);
        assert.equal(svg.includes('stroke-width="3"'), id === 'Call');
      }
      assert.equal(svg.includes('data-marker="collapsed"'), id === 'Sub');
      assert.equal(svg.includes('data-marker="parallel"'), id === 'Multiple');
    }
  });

  test('event subprocess starts with interrupting and dashed rings · ' + runtime, api => {
    const rows = [];
    for (const trigger of ['message', 'timer', 'signal', 'conditional', 'error', 'escalation', 'compensate', 'multiple', 'parallelMultiple']) {
      for (const interrupt of ['error', 'compensate'].includes(trigger) ? [true] : [true, false]) {
        const id = 'Start' + rows.length;
        const parallel = trigger === 'parallelMultiple' ? 'parallelMultiple="true"' : '';
        const xml = `<subProcess id="Parent${id}" triggeredByEvent="true"><startEvent id="${id}" ${parallel} isInterrupting="${interrupt}">${definition(trigger)}</startEvent></subProcess>`;
        rows.push({ id, xml, interrupt, width: 40, height: 40 });
      }
    }
    const result = render(api, rows);
    for (const { id, interrupt } of rows) {
      const { shape, svg } = result.get(id);
      assert.equal(shape.kind, 'start');
      assert.equal(shape.dashed, !interrupt);
      assert.equal(svg.includes('stroke-dasharray="5 3"'), !interrupt);
    }
  });

  test('participant band positions, message visibility and direction · ' + runtime, api => {
    const rows = [];
    for (const position of ['top', 'middle', 'bottom']) {
      for (const role of ['initiating', 'non_initiating']) {
        for (const visible of [true, false]) {
          const id = 'Band' + rows.length;
          const band = position + '_' + role;
          const di = `participantBandKind="${band}" isMessageVisible="${visible}"`;
          rows.push({ id, di, role, position, visible, band, width: 72, height: 22, xml: `<participant id="${id}"/>` });
        }
      }
    }
    const result = render(api, rows, { container: 'choreography' });
    for (const { id, visible, band, role, position } of rows) {
      const { shape, svg } = result.get(id);
      assert.equal(shape.kind, 'participant-band');
      assert.equal(shape.band_message, visible ? band : '');
      assert.equal(svg.includes('stroke-dasharray="3 3"'), visible);
      if (visible) {
        assert.ok(svg.includes(`M-9-6H9V6H-9Z" fill="${role === 'initiating' ? 'white' : 'currentColor'}"`));
        assert.ok(svg.includes('M0 0L' + ({ top: '0 -20', middle: '24 0', bottom: '0 20' })[position]));
      }
    }
  });

  test('connector heads, tails, dash patterns and message envelopes · ' + runtime, api => {
    const cases = [
      ['Plain', 'sequence', '', 'sequence-arrow', ''],
      ['Conditional', 'sequence', 'conditional-flow', 'sequence-arrow', ''],
      ['Default', 'sequence', 'default-flow', 'sequence-arrow', ''],
      ['One', 'association', '', 'association-arrow', '2 5'],
      ['Both', 'association', 'association-arrow', 'association-arrow', '2 5'],
      ['None', 'association', '', '', '2 5'],
      ['Input', 'association', '', 'association-arrow', '2 5'],
      ['Output', 'association', '', 'association-arrow', '2 5'],
      ['Request', 'message', 'source-circle', 'open-arrow', '8 5'],
      ['Response', 'message', 'source-circle', 'open-arrow', '8 5'],
      ['NoMessage', 'message', 'source-circle', 'open-arrow', '8 5'],
      ['Link', 'conversation-link', '', '', '']
    ];
    const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"
      xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" targetNamespace="urn:edges">
      <message id="Envelope"/>
      <process id="Process">
        <task id="A" default="Default">
          <ioSpecification><dataInput id="In"/><dataOutput id="Out"/><inputSet/><outputSet/></ioSpecification>
          <dataInputAssociation id="Input"><sourceRef>Data</sourceRef><targetRef>In</targetRef></dataInputAssociation>
          <dataOutputAssociation id="Output"><sourceRef>Out</sourceRef><targetRef>Data</targetRef></dataOutputAssociation>
        </task>
        <task id="B"/><dataObject id="Data"/>
        <sequenceFlow id="Plain" sourceRef="A" targetRef="B"/>
        <sequenceFlow id="Conditional" sourceRef="A" targetRef="B"><conditionExpression>ok</conditionExpression></sequenceFlow>
        <sequenceFlow id="Default" sourceRef="A" targetRef="B"/>
        ${['One', 'Both', 'None'].map(dir => `<association id="${dir}" sourceRef="A" targetRef="B" associationDirection="${dir}"/>`).join('')}
      </process>
      <collaboration id="Collab"><participant id="Left" processRef="Process"/><participant id="Right"/>
        <messageFlow id="Request" sourceRef="Left" targetRef="Right" messageRef="Envelope"/>
        <messageFlow id="Response" sourceRef="Right" targetRef="Left" messageRef="Envelope"/>
        <messageFlow id="NoMessage" sourceRef="Left" targetRef="Right"/>
        <conversation id="Topic"/><conversationLink id="Link" sourceRef="Left" targetRef="Topic"/>
      </collaboration>
      <d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="Collab">
        ${cases.map(([id], i) => `<d:BPMNEdge bpmnElement="${id}" ${id === 'Response' ? 'messageVisibleKind="non_initiating"' : ''}>
          <di:waypoint x="0" y="${i * 42}"/><di:waypoint x="200" y="${i * 42}"/></d:BPMNEdge>`).join('')}
      </d:BPMNPlane></d:BPMNDiagram></definitions>`;
    const doc = api.parse(xml);
    const svg = api.renderSvg(doc, 'D');
    const { edges } = api.draw(doc, 'D');
    assert.equal(edges.length, cases.length);
    const regions = [];
    for (const [i, [id, kind, start, end, dash]] of cases.entries()) {
      const edge = edges.find(e => e.id === id);
      assert.equal(edge.kind, kind, id);
      const fragment = svg.split(`<g data-element="${id}"`)[1].split('<g data-element=')[0];
      const line = fragment.match(/<polyline [^>]*>/)[0];
      for (const [attr, expected] of [['marker-start', start], ['marker-end', end]]) {
        assert.equal(line.match(new RegExp(attr + '="url\\(#([^)]*)\\)"'))?.[1] ?? '', expected, id);
      }
      assert.equal(line.match(/stroke-dasharray="([^"]+)"/)?.[1] ?? '', dash, id);
      if (kind === 'message') {
        assert.equal(fragment.includes('M-9-6H9V6H-9Z'), id !== 'NoMessage');
        if (id !== 'NoMessage') assert.ok(fragment.includes(`M-9-6H9V6H-9Z" stroke="currentColor" fill="${id === 'Response' ? 'currentColor' : 'white'}"`));
      }
      if (kind === 'conversation-link') assert.equal(fragment.match(/<polyline/g).length, 3);
      regions.push({id, x: -12, y: i * 42 - 14, width: 224, height: 28});
    }
    api.capture(svg, regions, xml);
  });
}
