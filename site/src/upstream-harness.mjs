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
    simulator.setConfig(registry.get(options.gateway), { activeOutgoing: registry.get(options.flow) });
  }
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
    return traversed;
  } finally {
    eventBus.off('tokenSimulation.simulator.trace', trace);
  }
};
