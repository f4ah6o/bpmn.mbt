import { readFileSync } from 'node:fs';

export const workInstructions = '依頼者と申請額を照合する。\n不一致なら差し戻す。';
export const editedInstructions = '金額 < 10 & 承認 ✅\n<script>alert("x")</script> と ]]> を確認';
export const escapedInstructions = '金額 &lt; 10 &amp; 承認 ✅\n' +
  '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; と ]]&gt; を確認';
export const reviewStart = '<bpmn:userTask id="Review" name="Review request">';
export const reviewMetadata = '<!-- keep task comment -->' +
  '<bpmn:extensionElements><ext:policy>Retain &amp; review</ext:policy></bpmn:extensionElements>';
export const documentation = text => '<bpmn:documentation>' + text + '</bpmn:documentation>';
export const qualifiedHtml = '<bpmn:documentation ext:textFormat="text/html">&lt;b&gt;HTML&lt;/b&gt;</bpmn:documentation>';
export const intake = readFileSync(new URL('./intake.bpmn', import.meta.url), 'utf8')
  .replace(' id="Definitions_Intake"', ' xmlns:ext="urn:review:extension" id="Definitions_Intake"')
  .replace(reviewStart, reviewStart + reviewMetadata)
  .replace('</bpmn:definitions>', `  <bpmndi:BPMNDiagram xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
      xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="IntakeDiagram">
    <bpmndi:BPMNPlane id="IntakePlane" bpmnElement="Intake">
      <bpmndi:BPMNShape id="ReceivedShape" bpmnElement="Received"><dc:Bounds x="50" y="90" width="36" height="36"/></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="ReviewShape" bpmnElement="Review"><dc:Bounds x="150" y="68" width="120" height="80"/></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="ToReviewEdge" bpmnElement="ToReview"><di:waypoint x="86" y="108"/><di:waypoint x="150" y="108"/></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`);

export const withReviewDocumentation = fragment => intake.replace(reviewStart + '<!-- keep task comment -->',
  reviewStart + '<!-- keep task comment -->' + fragment);

const model = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const xsi = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"';

export function withTypedReviewTask(xml, tag = 'bpmn:task', type = 'bpmn:tUserTask') {
  const attributes = type === null ? '' : ' ' + xsi + ' xsi:type="' + type + '"';
  return xml.replace(reviewStart, '<' + tag + ' id="Review" name="Review request"' + attributes + '>')
    .replace('</bpmn:userTask>', '</' + tag + '>');
}

export function withPaddedSubprocess(fragment, type, typeNamespace = model) {
  return intake.replace(reviewStart, '<bpmn:subProcess id="Container" ' + xsi +
    ' xmlns:sub="' + typeNamespace + '" xsi:type=" &#9;sub:t' + type + '&#13; ">' +
    '<bpmn:userTask id="Nested">' + fragment + '</bpmn:userTask></bpmn:subProcess>' + reviewStart);
}
