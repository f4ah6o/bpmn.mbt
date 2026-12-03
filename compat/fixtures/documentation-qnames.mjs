export const documentation = '<bpmn:documentation><bpmn:relationship xmlns:loc="urn:bpmn-mbt:intake" type="example"><bpmn:source>loc:Review</bpmn:source><bpmn:target>loc:Decision</bpmn:target></bpmn:relationship></bpmn:documentation>';
export const legacyDocumentation = documentation.replace('>loc:Review<', '>Review<').replace('>loc:Decision<', '>Decision<');

export function withDocumentationQNames(intake) {
  return intake
    .replace('id="Intake" name="Request intake" isExecutable="false">',
      'id="Intake" name="Request intake" isExecutable="false" xmlns:flow="urn:bpmn-mbt:intake">' + documentation)
    .replace('<bpmn:outgoing>ToDecision</bpmn:outgoing>', '<bpmn:outgoing>flow:ToDecision</bpmn:outgoing>')
    .replace('</bpmn:startEvent>', '<bpmn:messageEventDefinition messageRef="flow:Request"/></bpmn:startEvent>')
    .replace('</bpmn:definitions>', '<bpmn:message id="Request"/></bpmn:definitions>');
}
