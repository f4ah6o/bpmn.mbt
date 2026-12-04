import { readFileSync } from 'node:fs';

const fixture = new URL('./simulator-boundary-duration.bpmn', import.meta.url);
// Synthetic fixture from the boundary notation review, with hand-authored DI.
// Match the serializer's existing XML document boundaries.
const choreography = readFileSync(new URL('./boundary-choreography.bpmn', import.meta.url), 'utf8')
  .replace('?>\n', '?>')
  .replace(/\n$/, '');
const xml4 = '&#9;&#10; &#13;';

export const boundaryNotationCases = [
  ['absent', null, false],
  ['true', 'true', false],
  ['one', '1', false],
  ['padded-true', `${xml4}true${xml4}`, false],
  ['padded-one', `${xml4}1${xml4}`, false],
  ['false', 'false', true],
  ['zero', '0', true],
  ['padded-false', `${xml4}false${xml4}`, true],
  ['padded-zero', `${xml4}0${xml4}`, true],
  ['malformed', ' tr ue ', true],
  ['nbsp', '\u00a0true\u00a0', true],
];

export const boundaryRings = '[data-element="Reminder"][data-kind="boundary"] > ellipse';

export function boundaryChoreographySource({
  tag = 'bpmn:choreography', attributes = '', value = ' true ',
} = {}) {
  return choreography
    .replace('<bpmn:choreography id=', `<${tag}${attributes} id=`)
    .replace('</bpmn:choreography>', `</${tag}>`)
    .replace('cancelActivity=" true "', `cancelActivity="${value}"`);
}

export const typedChoreography = {
  tag: 'bpmn:collaboration', attributes: ' xsi:type="bpmn:tChoreography"',
};

export const choreographyBands = [
  ['Requester', 150, 96, 156, 22],
  ['Reviewer', 150, 162, 156, 22],
  ['Requester', 340, 230, 156, 22],
  ['Reviewer', 340, 296, 156, 22],
];

export function boundaryNotationSource(api, value) {
  const laidOut = api.layout(api.parse(readFileSync(fixture, 'utf8'))).xml;
  return laidOut.replace(' cancelActivity="false"', value === null ? '' : ` cancelActivity="${value}"`);
}

export const boundaryParentNotationCases = [
  ['direct-transaction', { tag: 'bpmn:transaction' }, 'Transaction'],
  ['typed-transaction', { type: 'bpmn:tTransaction' }, 'Transaction'],
  ['padded-typed-transaction', { type: ' bpmn:tTransaction ' }, 'SubProcess'],
  ['padded-typed-adhoc', { type: `${xml4}bpmn:tAdHocSubProcess${xml4}`, adHoc: true }, 'SubProcess'],
];

export function boundaryParentNotationSource(api, {
  tag = 'bpmn:subProcess', type, localNamespaces = '', attributes = '', rootAttributes = '', adHoc = false,
} = {}) {
  let source = readFileSync(fixture, 'utf8');
  if (adHoc) {
    source = source.replace(/^.*id="(?:Start|NormalEnd|TimeoutEnd|ToReview|ToNormalEnd|ToTimeoutEnd)".*\n/gm, '');
  }
  // Lay out the physical subprocess before authoring the xsi:type spelling.
  const nested = source
    .replace(/(<bpmn:process[^>]*>)/, '$1<bpmn:startEvent id="Enter"/><bpmn:subProcess id="Wrapper">')
    .replace('</bpmn:process>', '</bpmn:subProcess><bpmn:endEvent id="Done"/>'
      + '<bpmn:sequenceFlow id="EnterWrapper" sourceRef="Enter" targetRef="Wrapper"/>'
      + '<bpmn:sequenceFlow id="LeaveWrapper" sourceRef="Wrapper" targetRef="Done"/></bpmn:process>');
  const laidOut = api.layout(api.parse(nested)).xml;
  const annotation = type === undefined ? '' :
    ` xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"${localNamespaces} xsi:type="${type}"`;
  return laidOut
    .replace('<bpmn:definitions ', `<bpmn:definitions${rootAttributes} `)
    .replace('<bpmn:subProcess ', `<${tag}${annotation}${attributes} `)
    .replace('</bpmn:subProcess>', `</${tag}>`)
    .replace(' cancelActivity="false"', ' cancelActivity=" true "');
}
