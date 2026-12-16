// Browser-side notation checks. Expectations come from the authored BPMN and
// DI, never from draw(), data-marker, SVG paths, or saved images. Only the
// actual side is rasterized. See OMG BPMN 2.0.2 §§12.3.2–3, Tables 12.8–35
// https://www.omg.org/spec/BPMN/2.0.2/PDF . Coordinates are tolerances for our fixed-size specimen sheets,
// not normative pixel dimensions or a claim of full specification coverage.
export async function inspectNotation({ xml, svg, regions }) {
  const parse = text => new DOMParser().parseFromString(text, 'application/xml');
  const model = parse(xml);
  const root = parse(svg).documentElement;
  const [left, top, width, height] = root.getAttribute('viewBox').split(/[ ,]+/).map(Number);
  root.querySelectorAll('text').forEach(e => e.remove());
  // Supersample thin strokes and miniature triggers independently of snapshots.
  const scale = 3;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width * scale);
  canvas.height = Math.ceil(height * scale);
  root.setAttribute('width', width * scale);
  root.setAttribute('height', height * scale);
  const image = new Image();
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(root));
  await image.decode();
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, 0, 0);
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  function shade(x, y) {
    const col = Math.floor((x - left) * scale), row = Math.floor((y - top) * scale);
    if (col < 0 || col >= canvas.width || row < 0 || row >= canvas.height) throw Error('Clipped test point');
    return pixels[4 * (row * canvas.width + col) + 1];
  }
  const dark = (x, y) => shade(x, y) < 165;
  const bool = (node, name) => ['1', 'true'].includes(node.getAttribute(name));
  const elements = new Map([...model.querySelectorAll('[id]')].map(e => [e.id, e]));
  const lookup = ref => elements.get(ref?.split(':').pop());
  const diagrams = new Map([...model.querySelectorAll('[bpmnElement]')].map(e => [e.getAttribute('bpmnElement'), e]));
  const report = [];
  for (const {id} of regions) {
    const element = elements.get(id);
    const tag = element.localName;
    const di = diagrams.get(id);
    const table = n => '12.' + n;
    const row = {
      id, tag, semantic: element.outerHTML, diagram: di.outerHTML,
      checks: 0, criteria: [], failures: [], tables: []
    };
    report.push(row);
    function check(valid, label) {
      row.checks++;
      const criterion = label.split(/ missing | obscured /)[0];
      if (!row.criteria.includes(criterion)) row.criteria.push(criterion);
      if (!valid) row.failures.push(label);
    }
    // Sample meaningful landmarks inside a local frame. Keep negative probes
    // so filled silhouettes cannot pass by painting the entire symbol dark.
    function frame(x, y, factor = 1) {
      const ink = (u, v) => dark(x + factor * u, y + factor * v);
      function pattern(label, positive, negative = []) {
        for (const [expected, points] of [[true, positive], [false, negative]]) {
          for (const [u,v] of points) check(ink(u,v) === expected, label + (expected ? ' missing ' : ' obscured ') + [u,v]);
        }
      }
      const ring = radius => {
        let count = 0;
        for (let i = 0; i < 96; ++i) {
          const a = i * Math.PI / 48;
          if (ink(radius * Math.cos(a), radius * Math.sin(a))) count++;
        }
        return count / 96;
      };
      return { ink, pattern, ring };
    }

    if (di.localName === 'BPMNEdge') {
      row.tables.push(table(35));
      // All connector specimens run left to right. Read the authored ends.
      const x = +di.firstElementChild.getAttribute('x'), y = +di.firstElementChild.getAttribute('y');
      const end = +di.lastElementChild.getAttribute('x');
      let line = 0;
      for (let n = 22; n < 80; ++n) if (dark(x+n, y)) line++;
      const tail = frame(x, y), head = frame(end, y);
      if (tag === 'sequenceFlow') {
        check(line === 58, 'solid shaft');
        head.pattern('closed solid arrow', [[-6,0],[-6,-2],[-6,2]], [[-5,5]]);
        const fallback = lookup(element.getAttribute('sourceRef')).getAttribute('default') === id;
        if (fallback) tail.pattern('default slash', [[10,-2],[7.5,2]], [[7,-2]]);
        else if (element.querySelector('conditionExpression')) tail.pattern('hollow diamond', [[8,6],[8,-6]], [[8,0]]);
        else tail.pattern('plain tail', [[6,0]], [[6,4],[6,-4]]);
      } else if (tag === 'messageFlow') {
        check(line > 27 && line < 44, 'dashed shaft');
        check(frame(x+1,y).ring(4.4) > .7 && !dark(x+1,y), 'open source circle');
        head.pattern('hollow arrow', [[-7,-4],[-7,4]], [[-7,0]]);
        const envelope = frame((x+end)/2,y);
        const visible = element.hasAttribute('messageRef');
        check(envelope.ink(0,6) === visible, 'message envelope');
        if (visible) check(envelope.ink(0,4) === (di.getAttribute('messageVisibleKind') === 'non_initiating'), 'message polarity');
      } else if (tag === 'conversationLink') {
        check(!line, 'clear channel');
        tail.pattern('double conversation line', [[42,-1.5],[42,1.5],[150,-1.5],[150,1.5]]);
      } else {
        check(['association','dataInputAssociation','dataOutputAssociation'].includes(tag), 'known association');
        check(line > 10 && line < 25, 'dotted shaft');
        const direction = tag === 'association' ? element.getAttribute('associationDirection') : 'One';
        check(head.ink(-6,-3) === (direction !== 'None'), 'association target');
        check(tail.ink(6,3) === (direction === 'Both'), 'association source');
      }
      continue;
    }
    const box = di.firstElementChild;
    const [x,y,w,h] = ['x','y','width','height'].map(k => Number(box.getAttribute(k)));
    const cx = x + w/2, cy = y + h/2;
    const center = frame(cx,cy);
    const origin = frame(x,y);
    const expanded = bool(di,'isExpanded');
    const globalChoreography = lookup(element.getAttribute('calledChoreographyRef'))?.localName === 'globalChoreographyTask';
    const band = di.getAttribute('participantBandKind');
    // Direct data objects, free-standing envelopes and unresolved external
    // calls are renderer fallback specimens, not extra normative depictions.
    const depiction = {
      subProcess: (bool(element,'triggeredByEvent') ? 16 : 10) + Number(expanded),
      adHocSubProcess: 12 + Number(expanded), transaction: 14 + Number(expanded),
      callActivity: !element.hasAttribute('calledElement') || lookup(element.getAttribute('calledElement'))?.localName.startsWith('global')
        ? 18 : lookup(element.getAttribute('calledElement')) ? 19 + Number(expanded) : null,
      dataInput: 21, dataOutput: 21, dataStoreReference: 21, dataObjectReference: 21,
      group: 24, textAnnotation: 24, lane: 25, participant: band ? 33 : 26,
      choreographyTask: 27, subChoreography: 28 + Number(expanded),
      callChoreography: globalChoreography ? 30 : 31 + Number(expanded),
      conversation: 34, callConversation: 34, subConversation: 34,
    }[tag] ?? (tag.endsWith('Gateway') ? 23 : tag.endsWith('Event') ? 22 : /task$/i.test(tag) ? 9 : null);
    if (depiction) row.tables.push(table(depiction));
    else row.scope = 'renderer fallback';
    if (element.querySelector('standardLoopCharacteristics, multiInstanceLoopCharacteristics') || bool(element,'isForCompensation')) {
      row.tables.push(table(8));
    }
    function event(node, icon, miniature = false) {
      const { ring, pattern, ink } = icon;
      const dashed = ['cancelActivity','isInterrupting'].some(a => node.getAttribute(a) === 'false');
      const double = !miniature && ['boundaryEvent','intermediateCatchEvent','intermediateThrowEvent'].includes(node.localName);
      const throwing = ['endEvent','intermediateThrowEvent'].includes(node.localName);
      const radius = miniature ? 15 : w/2;
      const outline = r => dashed ? ring(r) > .38 && ring(r) < .85 : ring(r) > .9;
      check(outline(radius), dashed ? 'broken event ring' : 'solid event ring');
      if (!miniature) {
        check(outline(radius-4) === double, 'second ring');
        check((ring(radius+1.25) > .8) === (node.localName === 'endEvent'), 'heavy end ring');
      }
      const defs = [...node.children].filter(e => e.localName.endsWith('EventDefinition'));
      const symbol = defs.length > 1 ? bool(node,'parallelMultiple') ? 'parallelMultiple' : 'multiple'
        : defs[0]?.localName.replace('EventDefinition','') ?? 'none';
      const interior = { message:[0,4], signal:[0,0], escalation:[0,-2], link:[0,0], cancel:[0,0],
        compensate:[-3,0], multiple:[0,0], error:[2.8,2] }[symbol];
      if (interior) check(ink(...interior) === throwing, symbol + ' catch/throw polarity');
      row.trigger = symbol;
      switch (symbol) {
        case 'none': check([0,3,6,9].every(r => ring(r) === 0), 'empty event center'); break;
        case 'message': pattern('envelope', [[0,-5],[0,6],[9,1]], [[0,8]]); check(ink(0,1) !== throwing, 'envelope flap'); break;
        case 'signal': pattern('triangle', [[0,-8],[0,7],[-7,7],[7,7]], [[6,-5]]); break;
        case 'escalation': pattern('chevron', [[0,-8],[0,2],[7,6]], [[0,6]]); break;
        case 'timer': check(ring(10) > .85 && ring(8.7) > .09, 'clock face and graduations'); pattern('hands', [[0,0],[5,-4]], [[0,5]]); break;
        case 'conditional': pattern('ruled page', [[-5,0],[5,0],[0,-4],[0,0],[0,4]], [[0,2]]); break;
        case 'compensate': pattern('paired triangles', [[-5,-2.25],[0,-4],[8,4]], [[-6,-4]]); break;
        case 'multiple': pattern('pentagon', [[0,-9],[0,8],[9,-3]], [[7,-7]]); break;
        case 'parallelMultiple': pattern('open cross', [[0,9],[9,0],[3,3]], [[0,0],[7,7]]); break;
        case 'cancel': pattern('diagonal cross', [[-6.5,-6.5],[6.5,6.5],[6.5,-6.5],[-6.5,6.5]], [[0,6]]); break;
        case 'link': pattern('right arrow', [[-8,0],[1,-6],[8,0]], [[-5,-6]]); break;
        case 'error': pattern('lightning', [[-8,5],[8,-5],[2,8]], [[0,-7]]); break;
        case 'terminate': check([0,4,8].every(r => ring(r) > .95), 'filled termination disc'); break;
        default: check(false, 'unknown event ' + symbol);
      }
    }
    if (tag.endsWith('Event')) {
      event(element, center);
      continue;
    }
    if (tag.endsWith('Gateway')) {
      center.pattern('diamond', [[0,-h/2],[w/2,0],[-w/4,h/4],[w/4,h/4]], [[w/3,h/3]]);
      if (tag === 'eventBasedGateway') {
        const parallel = element.getAttribute('eventGatewayType') === 'Parallel';
        check(center.ring(14) > .9, 'gateway event perimeter');
        check((center.ring(11) > .85) === !bool(element,'instantiate'), 'gateway second ring');
        if (parallel) center.pattern('parallel event', [[8,0],[0,8]], [[0,0]]);
        else center.pattern('event pentagon', [[0,-7],[0,6],[7,-2]], [[0,0]]);
      } else {
        // Center, straight arms and diagonal arms, sampled inside the circle.
        const gateway = {
          empty: [false, false, false],
          exclusive: [true, false, true],
          parallel: [true, true, false],
          inclusive: [false, false, false],
          complex: [true, true, true],
        };
        const key = tag === 'exclusiveGateway' && !bool(di,'isMarkerVisible') ? 'empty' : tag.replace('Gateway','');
        const [filled, straight, diagonal] = gateway[key];
        check(center.ink(0,0) === filled, 'gateway center');
        for (const d of [-1,1]) {
          check(center.ink(d*6,0) === straight && center.ink(0,d*6) === straight, 'straight arms');
          check(center.ink(d*4,4) === diagonal && center.ink(d*4,-4) === diagonal, 'diagonal arms');
        }
        check((center.ring(10) > .9) === (key === 'inclusive'), 'inclusive ring');
      }
      continue;
    }
    function markers(marks, bottom = y+h) {
      if (!marks.length) {
        check(!dark(cx,bottom-10), 'unmarked footer');
        return;
      }
      marks.forEach((name,i) => {
        const glyph = frame(cx + (i - (marks.length-1)/2)*16, bottom-10);
        switch (name) {
          case 'parallel': glyph.pattern('vertical triples', [[-4,3],[0,3],[4,3]], [[2,0]]); break;
          case 'sequential': glyph.pattern('horizontal triples', [[3,-4],[3,0],[3,4]], [[0,2]]); break;
          case 'compensation': glyph.pattern('compensation', [[-7,0],[0,-3],[7,3]], [[-2,0],[5,0]]); break;
          case 'loop': glyph.pattern('loop arrow', [[0,-5],[-5,0],[5,0],[-4,3]], [[0,0],[0,5]]); break;
          case 'collapsed': glyph.pattern('boxed plus', [[0,0],[0,3],[3,0],[-6,3],[3,-6]], [[3,3]]); break;
          case 'adhoc': glyph.pattern('tilde', [[-6,0],[0,0],[6,0]], [[0,3],[0,-3]]); break;
          default: check(false, 'unknown marker ' + name);
        }
      });
    }
    const boxSides = [[w/2,0],[0,h/2],[w,h/2],[w/2,h]];
    if (band) {
      origin.pattern('band', boxSides);
      const reply = band.endsWith('non_initiating');
      check((shade(cx,cy) < 230) === reply, 'responding participant shading');
      const icon = band.startsWith('middle') ? frame(x+w+24,cy) : frame(cx,band.startsWith('top') ? y-20 : y+h+20);
      const shown = bool(di,'isMessageVisible');
      check(icon.ink(0,-6) === shown && icon.ink(0,6) === shown, 'band envelope placement');
      if (shown) check(icon.ink(0,3) === reply && icon.ink(0,1) !== reply, 'band message polarity');
    } else if (tag === 'participant' || tag === 'lane') {
      origin.pattern('swimlane', boxSides);
      const open = element.hasAttribute('processRef');
      check(origin.ink(28,h/2) === (open && bool(di,'isHorizontal')), 'vertical header divider');
      check(origin.ink(w/2,28) === (open && !bool(di,'isHorizontal')), 'horizontal header divider');
      const count = element.querySelector('participantMultiplicity');
      const multiple = count && (!count.hasAttribute('maximum') || +count.getAttribute('maximum') >= 2);
      markers(multiple ? ['parallel'] : []);
    } else if (/conversation$/i.test(tag)) {
      center.pattern('hexagon', [[-w/2,0],[w/2,0],[-w/4,-h/2],[w/4,h/2],[0,h/2]], [[-w/3,-h/2]]);
      check(center.ink(0,-h/2+1) === (tag === 'callConversation'), 'conversation border weight');
      const collaboration = lookup(element.getAttribute('calledCollaborationRef'));
      markers(tag === 'subConversation' || collaboration?.localName === 'collaboration' ? ['collapsed'] : []);
    } else if (tag === 'message') {
      origin.pattern('envelope', [...boxSides,[w/4,h/4],[w/2,h/2],[3*w/4,h/4]], [[w/2,3*h/4]]);
    } else if (tag === 'textAnnotation') {
      origin.pattern('open bracket', [[0,h/2],[8,0],[8,h]], [[w,h/2],[w/2,h]]);
    } else if (tag === 'group') {
      let runs = 0;
      for (let u = 11; u < w-10; ++u) if (origin.ink(u,0) && !origin.ink(u-1,0)) runs++;
      check(runs >= 8 && runs <= 12, 'alternating long and short dashes');
      check(!dark(cx,cy), 'group interior');
    } else if (tag === 'dataStoreReference') {
      origin.pattern('cylinder', [[0,h/2],[w,h/2],[w/2,0],[w/2,18],[w/2,22],[w/2,26],[w/2,h]], [[0,0],[w,h]]);
    } else if (tag.startsWith('data')) {
      origin.pattern('folded page', [...boxSides,[w-6,6],[w-12,7],[w-6,12]], [[w-3,2]]);
      const arrow = tag === 'dataInput' || tag === 'dataOutput';
      check(origin.ink(7,6) === arrow, 'data arrow outline');
      check(origin.ink(7,8) === (tag === 'dataOutput'), 'data input/output polarity');
      const data = lookup(element.getAttribute('dataObjectRef')) ?? element;
      markers(bool(data,'isCollection') ? ['parallel'] : []);
    } else {
      const choreography = /Choreography$/.test(tag) || tag === 'choreographyTask';
      const eventSub = bool(element,'triggeredByEvent');
      const call = tag === 'callActivity' || tag === 'callChoreography';
      const target = lookup(element.getAttribute('calledElement'));
      const atomic = tag === 'callActivity' && (!element.hasAttribute('calledElement') || target?.localName.startsWith('global'));
      const icon = frame(x+16,y+16);
      const kind = target?.localName.replace(/^global(.)/, (_, c) => c.toLowerCase()) ?? tag;
      if (eventSub) {
        let ink = 0;
        for (let u = 10; u < w-10; u++) if (origin.ink(u,0)) ink++;
        check(ink > 45 && ink < 80, 'broken subprocess outline');
        if (!expanded) event(element.firstElementChild, frame(x+15,y+15,.65), true);
        else check(icon.ring(9) === 0, 'expanded subprocess hides miniature');
      } else {
        origin.pattern('rounded activity', boxSides, [[1,1],[w-1,1]]);
        check(origin.ink(w/2,1) === call, 'call border weight');
        check(origin.ink(w/2,3) === (tag === 'transaction'), 'double transaction border');
        switch (kind) {
          case 'task': case 'callActivity': case 'process': case 'transaction': case 'subProcess': case 'adHocSubProcess':
          case 'callChoreography': case 'subChoreography': case 'choreographyTask':
            check(icon.ring(6) === 0, 'untyped corner'); break;
          case 'sendTask': case 'receiveTask': {
            const send = kind === 'sendTask';
            check(icon.ink(0,3) === send && icon.ink(0,1) !== send, 'task envelope polarity');
            check((icon.ring(12) > .9) === bool(element,'instantiate'), 'instantiating task ring');
            icon.pattern('task envelope', [[0,-5],[bool(element,'instantiate') ? -8 : -9,2]]);
            break;
          }
          case 'userTask': icon.pattern('head and shoulders', [[0,-8],[0,9],[5,6],[-5,6]], [[0,-3],[0,6]]); break;
          case 'serviceTask':
            for (const d of [-4,5]) check(frame(x+16+d,y+16+d).ring(2.5) > .85 && !icon.ink(d,d), 'gear hub');
            break;
          case 'manualTask': icon.pattern('hand and cuff', [[-7,0],[5,-2],[5,1],[5,4]], [[0,0]]); break;
          case 'scriptTask': icon.pattern('script lines', [[0,-4],[0,-1],[0,2],[-4,-8]], [[0,0]]); break;
          case 'businessRuleTask': icon.pattern('rule table', [[-9,0],[9,0],[-3,0],[4,2],[0,-3]], [[4,0]]);
            check(shade(x+19,y+11) < 230, 'table header shading'); break;
          default: check(false, 'unknown activity ' + kind);
        }
      }
      const marks = [];
      const standard = element.querySelector('standardLoopCharacteristics');
      const multi = element.querySelector('multiInstanceLoopCharacteristics');
      const loop = element.getAttribute('loopType');
      if (standard || loop === 'Standard') marks.push('loop');
      if (multi || loop?.startsWith('MultiInstance')) marks.push((multi ? bool(multi,'isSequential') : loop.endsWith('Sequential')) ? 'sequential' : 'parallel');
      if (bool(element,'isForCompensation')) marks.push('compensation');
      if (tag === 'adHocSubProcess') marks.push('adhoc');
      if (!expanded && !globalChoreography && (['subProcess','transaction','adHocSubProcess','subChoreography','callChoreography'].includes(tag) || (call && !atomic))) marks.push('collapsed');
      if (choreography) check(shade(cx,y+h-10) < 230 && dark(cx,y+h-20), 'lower participant band');
      markers(marks, y+h-(choreography ? 20 : 0));
    }
  }
  return report;
}
