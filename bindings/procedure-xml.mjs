// Linear embedded procedures, using the default model namespace and di/dc/d prefixes.
const attr = (value = '') => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll('\n', '&#10;')
  .replaceAll('\r', '&#13;').replaceAll('\t', '&#9;');

function identifier(id) {
  if (typeof id !== 'string' || !/^[_A-Za-z][\w.-]*$/.test(id)) throw Error('Invalid procedure identifier');
  return id;
}

export function activityIOXml(ports) {
  if (!ports.length) return '';
  const inputs = ports.filter(p => p.input);
  const outputs = ports.filter(p => !p.input);
  const sorted = [...inputs, ...outputs];
  const ids = new Set();
  for (const p of ports) {
    identifier(p.ref);
    if (!Number.isSafeInteger(p.k) || p.k < 0 || ids.has(p.k)) throw Error('Invalid port index');
    ids.add(p.k);
  }
  const set = (name, list) => '<'+name+'Set>'+list.map(p =>
    '<data'+(p.input?'Input':'Output')+'Refs>port_'+p.k+'</data'+(p.input?'Input':'Output')+'Refs>').join('')+'</'+name+'Set>';
  return '<ioSpecification>'+sorted.map(p =>
    `<data${p.input?'Input':'Output'} id="port_${p.k}" name="${attr(p.label)}"/>`).join('')+
    set('input', inputs)+set('output', outputs)+'</ioSpecification>'+sorted.map(p => {
      const tag = p.input ? 'dataInputAssociation' : 'dataOutputAssociation';
      const port = 'port_'+p.k;
      const id = identifier(p.associationId ?? 'f'+p.k);
      return `<${tag} id="${id}"><sourceRef>${p.input?p.ref:port}</sourceRef><targetRef>${p.input?port:p.ref}</targetRef></${tag}>`;
    }).join('');
}

export function procedureXml(parent, steps) {
  const used = new Set();
  function reserve(id) {
    if (used.has(identifier(id))) throw Error('Duplicate procedure identifier: '+id);
    used.add(id);
    return id;
  }
  reserve(parent);
  if (!steps.length) throw Error('Empty procedure');
  let nodes = '', flows = '', shapes = '', edges = '';
  function shape(id,x,y,w,h) {
    shapes += `<di:BPMNShape id="${reserve('s_'+id)}" bpmnElement="${id}" ><dc:Bounds x="${x}" y="${y}" width="${w}" height="${h}"/></di:BPMNShape>`;
  }
  function edge(id, points) {
    edges += `<di:BPMNEdge id="${reserve('edge_'+id)}" bpmnElement="${id}">`+
      points.map(([x,y])=>`<d:waypoint x="${x}" y="${y}"/>`).join('')+'</di:BPMNEdge>';
  }
  const rows = steps.map((s,i) => {
    const x = s.x ?? 50, y = s.y ?? 80+146*i;
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error('Invalid procedure bounds');
    return {...s,id:reserve(s.id),x,y};
  });
  rows.forEach(({id,name,x,y,extensionXml='',stores=[],nextLabel}, i) => {
    const next = rows[i+1], flow = 'inner_'+id;
    const ports = stores.map((p,j) => {
      const ref = reserve('dbref_'+p.k), associationId = reserve('io_'+p.k);
      reserve('port_'+p.k);
      return {...p,ref,associationId};
    });
    nodes += `<task id="${id}" name="${attr(name)}">`+extensionXml+
      (i ? `<incoming>inner_${rows[i-1].id}</incoming>` : '')+
      (next ? `<outgoing>${flow}</outgoing>` : '')+activityIOXml(ports)+'</task>';
    ports.forEach((p,j) => {
      const left = x+305+j*100;
      nodes += `<dataStoreReference id="${p.ref}" dataStoreRef="${identifier(p.storeId)}" name="${attr(p.name)}"/>`;
      shape(p.ref,left,y+25,52,50);
      const points = [[x+220,y+50],[left,y+50]];
      edge(p.associationId,p.input ? points.reverse() : points);
    });
    shape(id,x,y,220,100);
    if (next) {
      flows += `<sequenceFlow id="${reserve(flow)}" sourceRef="${id}" targetRef="${next.id}" name="${attr(nextLabel)}"/>`;
      const mid = (y+next.y)/2+50;
      const points = [[x+110,y+100],[x+110,mid]];
      if (next.x!==x) points.push([next.x+110,mid]);
      points.push([next.x+110,next.y]);
      edge(flow,points);
    }
  });
  const diagram = `<di:BPMNDiagram id="${reserve('diagram_'+parent)}"><di:BPMNPlane id="${reserve('plane_'+parent)}" bpmnElement="${parent}">${shapes}${edges}</di:BPMNPlane></di:BPMNDiagram>`;
  return {body:nodes+flows,diagram,shapeAttributes:'isExpanded="false"'};
}

// Return null for non-linear or unsupported bodies so callers can retain the original document.
export function readProcedureXml(sub) {
  const ns = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
  if (sub.namespaceURI !== ns || sub.localName !== 'subProcess') return null;
  const tasks = new Map(), outgoing = new Map(), targets = new Set(), nested = [];
  for (const e of Array.from(sub.children)) {
    if (e.namespaceURI !== ns) continue;
    if (e.localName === 'task') {
      if (!e.id || tasks.has(e.id)) return null;
      tasks.set(e.id,e);
      nested.push(e,...Array.from(e.children).filter(c=>c.namespaceURI===ns && c.localName.endsWith('Association')));
    } else if (e.localName === 'sequenceFlow') {
      const a = e.getAttribute('sourceRef'), b = e.getAttribute('targetRef');
      if (!a || !b || outgoing.has(a) || targets.has(b) || e.getElementsByTagNameNS(ns,'conditionExpression').length) return null;
      outgoing.set(a,{target:b,label:e.getAttribute('name') ?? ''});
      targets.add(b);
      nested.push(e);
    } else if (e.localName === 'dataStoreReference') nested.push(e);
    else if (!['extensionElements','documentation','incoming','outgoing'].includes(e.localName)) return null;
  }
  if (!tasks.size || outgoing.size !== tasks.size-1) return null;
  const plane = Array.from(sub.ownerDocument.getElementsByTagNameNS('http://www.omg.org/spec/BPMN/20100524/DI','BPMNPlane'))
    .find(e=>e.getAttribute('bpmnElement')===sub.id);
  const boxes = new Map(Array.from(plane?.children ?? []).map(e=>[e.getAttribute('bpmnElement'),
    e.getElementsByTagNameNS('http://www.omg.org/spec/DD/20100524/DC','Bounds')[0]]));
  const steps = [];
  let id = [...tasks.keys()].find(key=>!targets.has(key));
  while (id) {
    const element = tasks.get(id);
    if (!element) return null;
    tasks.delete(id);
    const box = boxes.get(id), flow = outgoing.get(id);
    const x = Number(box?.getAttribute('x') ?? 50), y = Number(box?.getAttribute('y') ?? 80+146*steps.length);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    steps.push({id,element,name:element.getAttribute('name') ?? '',x,y,nextLabel:flow?.label});
    id = flow?.target;
  }
  return tasks.size ? null : {steps,nested};
}
