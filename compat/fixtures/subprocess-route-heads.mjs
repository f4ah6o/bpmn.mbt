const xsi = 'http://www.w3.org/2001/XMLSchema-instance';

// Use the same semantic and DI substitutions as the review fixtures.
export function subprocessRouteHeads(fixture) {
  const xml = fixture.replace('<bpmn:definitions ', `<bpmn:definitions xmlns:xsi="${xsi}" xmlns:v="urn:vendor" `);
  const edge = (head, type) => xml.replace(
    /<bpmndi:BPMNEdge (id="UC_di"[^>]*>)([\s\S]*?)<\/bpmndi:BPMNEdge>/,
    `<${head} xsi:type="${type}" $1$2</${head}>`,
  );
  const shape = (id, head, type) => xml.replace(
    new RegExp(`<bpmndi:BPMNShape (id="${id}"[^>]*>)(.*?)</bpmndi:BPMNShape>`),
    `<${head} xsi:type="${type}" $1$2</${head}>`,
  );
  return {
    'typed-flow': xml.replace('<bpmn:sequenceFlow id="UC"', '<bpmn:flowElement xsi:type="bpmn:tSequenceFlow" id="UC"'),
    'typed-edge': edge('di:DiagramElement', 'bpmndi:BPMNEdge'),
    'typed-shape': shape('U_di', 'di:DiagramElement', 'bpmndi:BPMNShape'),
    'typed-frame': shape('S_di', 'di:DiagramElement', 'bpmndi:BPMNShape'),
    'foreign-edge': edge('v:Route', 'bpmndi:BPMNEdge'),
    'foreign-shape': shape('U_di', 'v:Box', 'bpmndi:BPMNShape'),
    'foreign-frame': shape('S_di', 'v:Box', 'bpmndi:BPMNShape'),
  };
}
