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
      ${rows.map(({id, expanded = false}, i) =>
        `<d:BPMNShape id="${id}_di" bpmnElement="${id}" isExpanded="${expanded}">
          <dc:Bounds x="${i % 10 * 140}" y="${Math.floor(i / 10) * 100}" width="120" height="80"/>
        </d:BPMNShape>`).join('')}
      ${extraDI}
    </d:BPMNPlane></d:BPMNDiagram></definitions>`;
  const document = api.parse(xml);
  const beforeRender = api.stringify(document);
  const shapes = api.draw(document, 'D').shapes;
  const svg = api.renderSvg(document, 'D');
  api.capture?.(svg, rows.map(({id}) => ({id, ...shapes.find(s => s.id === id).bounds})));
  assert.equal(api.stringify(document), beforeRender);
  const svgById = new Map(svg.split('<g data-element="').slice(1).map(chunk => [chunk.split('"')[0], chunk]));
  return new Map(shapes.map(shape => [shape.id, { shape, svg: svgById.get(shape.id) }]));
}

export function notationCases(test, runtime, api) {
  test('task and subprocess marker combinations · ' + runtime, () => {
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

  test('event rings, trigger symbols and throwing fill · ' + runtime, () => {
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
          rows.push({ id, type, symbol, xml, interrupt });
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
      if (symbol !== 'none') assert.ok(svg.includes(`translate(${shape.bounds.x+60} ${shape.bounds.y+40})" fill="${throwing ? 'currentColor' : 'none'}"`), id);
      if (symbol === 'cancel' && !throwing) assert.match(svg, /<path d="M-8-5L[^"]+Z"/);
    }
  });

  test('collapsed event subprocess reproduces the start trigger and interruption policy · ' + runtime, () => {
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

  test('gateway variants, instantiating receive and collection references · ' + runtime, () => {
    const rows = [
      ['Empty', '<exclusiveGateway id="Empty"/>','ExclusiveGateway'],
      ['Parallel', '<parallelGateway id="Parallel"/>','ParallelGateway'],
      ['Inclusive', '<inclusiveGateway id="Inclusive"/>','InclusiveGateway'],
      ['Complex', '<complexGateway id="Complex"/>','ComplexGateway'],
      ['Event', '<eventBasedGateway id="Event"/>','EventBasedGateway'],
      ['Start', '<eventBasedGateway id="Start" instantiate="true"/>','InstantiatingEventGateway'],
      ['Par', '<eventBasedGateway id="Par" instantiate="true" eventGatewayType="Parallel"/>','ParallelEventGateway'],
      ['Receive', '<receiveTask id="Receive" instantiate="true"/>','InstantiatingReceiveTask'],
      ['Data', '<dataObjectReference id="Data" dataObjectRef="tns:Source"/>','DataObjectReference']
    ].map(([id, xml, symbol]) => ({id, xml, symbol}));
    const result = render(api, rows, { before: '<dataObject id="Source" isCollection="true"/>' });
    for (const { id, symbol } of rows) {
      const { shape, svg } = result.get(id);
      assert.equal(shape.symbol, symbol);
      if (id === 'Data') assert.match(svg, /data-marker="parallel"/);
      else assert.equal(svg.includes('<g transform="translate('), id !== 'Empty', id);
    }
  });

  test('choreography loop and collapse markers remain above participant bands · ' + runtime, () => {
    const rows = [];
    const loopTypes = { None: '', Standard: 'loop', MultiInstanceSequential: 'sequential', MultiInstanceParallel: 'parallel' };
    for (const tag of ['choreographyTask','subChoreography','callChoreography']) {
      for (const [loop, marker] of Object.entries(loopTypes)) {
        for (const expanded of tag === 'choreographyTask' ? [false] : [false,true]) {
          const id = 'Interaction' + rows.length;
          const call = tag === 'callChoreography' ? 'calledChoreographyRef="tns:Detail"' : '';
          rows.push({ id, expanded, marker, collapsed: tag !== 'choreographyTask' && !expanded,
            xml: `<${tag} id="${id}" ${call} loopType="${loop}" initiatingParticipantRef="A"><participantRef>A</participantRef><participantRef>B</participantRef></${tag}>` });
        }
      }
    }
    const extraDI = rows.map(({id}, i) =>
      `<d:BPMNShape id="Band${i}" bpmnElement="B" participantBandKind="bottom_non_initiating" choreographyActivityShape="${id}_di">
          <dc:Bounds x="${i % 10 * 140}" y="${Math.floor(i / 10) * 100 + 60}" width="120" height="20"/>
      </d:BPMNShape>`).join('');
    const result = render(api, rows, { roots: '<choreography id="Detail"/>', before: '<participant id="A"/><participant id="B"/>', container: 'choreography', extraDI });
    for (const { id, marker, collapsed } of rows) {
      const { shape, svg } = result.get(id);
      assert.deepEqual([...svg.matchAll(/data-marker="([^"]+)"/g)].map(m => m[1]), [marker, collapsed && 'collapsed'].filter(Boolean), id);
      for (const [,y] of svg.matchAll(/data-marker="[^"]+" transform="translate\(\S+ (\d+)\)"/g)) {
        assert.equal(Number(y), shape.bounds.y + 50, id);
      }
    }
  });
}
