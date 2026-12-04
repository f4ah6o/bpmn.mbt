import { readFileSync } from 'node:fs';

const fixture = new URL('./simulator-boundary-duration.bpmn', import.meta.url);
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

export function boundaryNotationSource(api, value) {
  const laidOut = api.layout(api.parse(readFileSync(fixture, 'utf8'))).xml;
  return laidOut.replace(' cancelActivity="false"', value === null ? '' : ` cancelActivity="${value}"`);
}
