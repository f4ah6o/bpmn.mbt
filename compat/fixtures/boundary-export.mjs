import { readFileSync } from 'node:fs';

const draft = readFileSync(new URL('../engine-interchange/boundary-timer-draft.bpmn', import.meta.url), 'utf8');

export function boundaryExportSource(value) {
  return draft.replace('xmlns:camunda=', 'xmlns:tns="urn:bpmn-mbt:boundary-timer" xmlns:camunda=')
    .replace('    <bpmn:endEvent id="NormalEnd"/>', `    <bpmn:boundaryEvent id="Reminder" name="Reminder" attachedToRef="tns:Review" cancelActivity="${value}">
      <bpmn:timerEventDefinition><bpmn:timeDuration>PT15M</bpmn:timeDuration></bpmn:timerEventDefinition>
    </bpmn:boundaryEvent>
    <bpmn:endEvent id="NormalEnd"/>`)
    .replace('    <bpmn:sequenceFlow id="ToTimeoutEnd"', `    <bpmn:sequenceFlow id="FromReminder" sourceRef="tns:Reminder" targetRef="tns:Escalate"/>
    <bpmn:sequenceFlow id="ToTimeoutEnd"`);
}

export function bareBoundaryExportReferences(xml) {
  return xml.replace('attachedToRef="tns:Review"', 'attachedToRef="Review"')
    .replace('sourceRef="tns:Reminder" targetRef="tns:Escalate"', 'sourceRef="Reminder" targetRef="Escalate"');
}
