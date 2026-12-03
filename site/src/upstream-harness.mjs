import BpmnViewer from 'bpmn-js/lib/NavigatedViewer';
import simulatorModule from 'bpmn-js-token-simulation/lib/simulator/index.js';
import 'bpmn-js/dist/assets/diagram-js.css';
import 'bpmn-js/dist/assets/bpmn-js.css';
import 'bpmn-js/dist/assets/bpmn-font/css/bpmn.css';

const viewer = new BpmnViewer({ container: '#oracle', additionalModules: [simulatorModule] });

window.runUpstream = async (xml, options) => {
  await viewer.importXML(xml);
  viewer.get('canvas').zoom('fit-viewport');
  const simulator = viewer.get('simulator');
  const registry = viewer.get('elementRegistry');
  const eventBus = viewer.get('eventBus');
  simulator.reset();
  if (options.gateway) {
    const activeOutgoing = options.subset ? options.subset.map(flow => registry.get(flow)) : registry.get(options.flow);
    simulator.setConfig(registry.get(options.gateway), { activeOutgoing });
  }
  for (const host of options.wait ?? []) simulator.setConfig(registry.get(host), { wait: true });
  const traversed = [];
  const trace = ({ action, element }) => {
    if (action === 'enter' && element?.type === 'bpmn:SequenceFlow') traversed.push(element.id);
  };
  eventBus.on('tokenSimulation.simulator.trace', trace);
  try {
    simulator.signal({ element: registry.get(options.process), startEvent: registry.get(options.start) });
    if (options.trigger) {
      const waiting = simulator.findScope({ element: registry.get(options.trigger) });
      if (!waiting) throw new Error('Cannot locate upstream catch scope');
      const subscription = [...waiting.subscriptions][0];
      if (!subscription) throw new Error('Cannot locate upstream catch subscription');
      simulator.trigger({ scope: waiting, event: subscription.event });
    }
    if (options.boundary) {
      const scopes = simulator.findScopes({ element: registry.get(options.host) });
      if (scopes.length !== 1) throw new Error('Expected one upstream host scope');
      const subscription = simulator.findSubscription({ scope: scopes[0], element: registry.get(options.boundary) });
      if (!subscription) throw new Error('Cannot locate upstream boundary subscription');
      simulator.trigger({ scope: scopes[0], event: subscription.event });
    }
    if (options.wait) {
      return { traversed, hosts: options.wait.filter(host => simulator.findScope({ element: registry.get(host) })) };
    }
    return traversed;
  } finally {
    eventBus.off('tokenSimulation.simulator.trace', trace);
  }
};

window.inspectUpstream = async (xml, diagramId, includeDiagram = false) => {
  const { warnings } = await viewer.importXML(xml, diagramId);
  const canvas = viewer.get('canvas');
  canvas.zoom('fit-viewport');
  window.oracleViewbox = canvas.viewbox();
  const elements = viewer.get('elementRegistry').getAll()
    .filter(e => e.parent && !e.labelTarget)
    .map(e => ({
      id: e.id,
      type: e.type,
      source_id: e.source?.id,
      target_id: e.target?.id,
      bounds: e.waypoints ? undefined : [e.x, e.y, e.width, e.height],
      points: e.waypoints?.map(p => [p.x, p.y]),
    }));
  if (!includeDiagram) return elements;
  const root = canvas.getRootElement();
  return {
    warnings: warnings.map(warning => warning.message),
    diagramIds: viewer.getDefinitions().diagrams.map(diagram => diagram.id),
    diagramId: root.di.$parent.id,
    planeId: root.di.id,
    processId: root.businessObject.id,
    elements,
  };
};

window.editUpstream = async (xml) => {
  viewer.detach();
  const { default: Modeler } = await import('bpmn-js/lib/Modeler');
  const modeler = new Modeler({container:'#oracle'});
  try {
    await modeler.importXML(xml);
    const modeling = modeler.get('modeling');
    const registry = modeler.get('elementRegistry');
    const stack = modeler.get('commandStack');
    const root = modeler.get('canvas').getRootElement();
    const states = [];
    const save = async () => states.push((await modeler.saveXML()).xml);
    const shape = modeling.createShape({type:'bpmn:Task',width:120,height:76,businessObject:modeler.get('bpmnFactory').create('bpmn:Task',{id:'Added'})},{x:170,y:398},root);
    await save();
    modeling.moveShape(shape,{x:40,y:20},root);
    await save();
    const flow = registry.get('ToReview');
    modeling.reconnectEnd(flow,shape,{x:shape.x,y:shape.y+38});
    await save();
    modeling.removeShape(shape);
    await save();
    stack.undo();
    await save();
    stack.redo();
    await save();
    return states;
  } finally { modeler.destroy(); }
};

window.paintBenchmark = async (xml,target) => {
  let paint;
  if (target === 'upstream') {
    paint = async () => { await viewer.importXML(xml); viewer.get('canvas').zoom('fit-viewport'); };
  } else {
    let renderSvg;
    if (target === 'native-cli') {
      renderSvg = window.renderNativeBenchmark;
    } else {
      const api = target === 'js' ? (await import('../../dist/bindings/js.mjs')).bpmn :
        await (await import('../../dist/bindings/wasm.mjs')).loadBpmn(await (await fetch(new URL('../../dist/bindings/core.wasm',import.meta.url))).arrayBuffer());
      renderSvg = () => api.renderSvg({xml});
    }
    paint = async () => {
      const host = document.querySelector('#oracle');
      host.innerHTML = await renderSvg();
      host.firstElementChild.setAttribute('width','100%');
      host.firstElementChild.setAttribute('height','100%');
    };
  }
  const start = performance.now();
  await paint();
  const ready = performance.now();
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  return {renderMs:ready-start,firstFrameMs:performance.now()-start};
};
