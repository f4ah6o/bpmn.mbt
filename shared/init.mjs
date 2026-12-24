/**
 * Shared BPMN 2.0 initial diagram creation used by `bpmn init` and `bpmn_create_diagram`.
 */

import { computeRevision } from './revision.mjs';

export const VALID_DIRECTIONS = ['LR', 'RL', 'TB', 'BT'];

export function escapeXmlAttr(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function buildInitialXml({
  collaboration = false,
  processId = 'Process_1',
  collaborationId = 'Collaboration_1',
  participantId = 'Participant_1',
  name = undefined,
  targetNamespace = 'https://example.com/bpmn',
  lanes = undefined,
  empty = false,
} = {}) {
  const procAttrName = name ? ` name="${escapeXmlAttr(name)}"` : '';
  const laneSetXml = Array.isArray(lanes) && lanes.length > 0
    ? [
        `    <laneSet id="LaneSet_1">`,
        ...lanes.map((lane, idx) => {
          const laneId = typeof lane === 'string' ? `Lane_${idx + 1}` : (lane.id || `Lane_${idx + 1}`);
          const laneName = typeof lane === 'string' ? lane : (lane.name || laneId);
          return `      <lane id="${escapeXmlAttr(laneId)}" name="${escapeXmlAttr(laneName)}"/>`;
        }),
        `    </laneSet>`,
      ].join('\n')
    : '';

  const defaultBody = empty
    ? ''
    : [
        `    <startEvent id="StartEvent_1" name="Start">`,
        `      <outgoing>Flow_1</outgoing>`,
        `    </startEvent>`,
        `    <task id="Task_1" name="Initial Task">`,
        `      <incoming>Flow_1</incoming>`,
        `      <outgoing>Flow_2</outgoing>`,
        `    </task>`,
        `    <endEvent id="EndEvent_1" name="End">`,
        `      <incoming>Flow_2</incoming>`,
        `    </endEvent>`,
        `    <sequenceFlow id="Flow_1" sourceRef="StartEvent_1" targetRef="Task_1"/>`,
        `    <sequenceFlow id="Flow_2" sourceRef="Task_1" targetRef="EndEvent_1"/>`,
      ].join('\n');

  const body = [laneSetXml, defaultBody].filter(Boolean).join('\n');

  if (collaboration) {
    const participantName = escapeXmlAttr(name || 'Main Pool');
    return [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"`,
      `  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"`,
      `  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"`,
      `  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"`,
      `  id="Definitions_1" targetNamespace="${escapeXmlAttr(targetNamespace)}">`,
      `  <collaboration id="${escapeXmlAttr(collaborationId)}">`,
      `    <participant id="${escapeXmlAttr(participantId)}" name="${participantName}" processRef="${escapeXmlAttr(processId)}"/>`,
      `  </collaboration>`,
      `  <process id="${escapeXmlAttr(processId)}" isExecutable="false"${procAttrName}>`,
      body,
      `  </process>`,
      `</definitions>`,
      '',
    ].filter((line, idx, arr) => !(line === '' && idx < arr.length - 1)).join('\n');
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL"`,
    `  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"`,
    `  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"`,
    `  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"`,
    `  id="Definitions_1" targetNamespace="${escapeXmlAttr(targetNamespace)}">`,
    `  <process id="${escapeXmlAttr(processId)}" isExecutable="false"${procAttrName}>`,
    body,
    `  </process>`,
    `</definitions>`,
    '',
  ].filter((line, idx, arr) => !(line === '' && idx < arr.length - 1)).join('\n');
}

export const buildInitialBpmnXml = buildInitialXml;

export function createDiagramDocument(api, options = {}) {
  const direction = options.direction ?? 'LR';
  if (!VALID_DIRECTIONS.includes(direction)) {
    throw new RangeError(`Invalid direction "${direction}". Expected one of: ${VALID_DIRECTIONS.join(', ')}.`);
  }
  const rawXml = buildInitialXml(options);
  const parsed = api.parse(rawXml);
  const laidOut = api.layout(parsed, { direction });
  const xml = api.stringify(laidOut);
  const doc = api.parse(xml);
  const revision = computeRevision(xml);
  return { doc, xml, revision };
}
