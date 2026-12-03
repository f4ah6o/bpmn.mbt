import { readFileSync } from 'node:fs';

export const fixture = readFileSync(new URL('./simulator-subprocess-di.bpmn', import.meta.url), 'utf8');

export const paddedReference = fixture
  .replace('id="MetadataShape" bpmnElement="Sub" isExpanded="true"', 'id="MetadataShape" bpmnElement="Sub" isExpanded="false"')
  .replace('bpmnElement="local:Sub"', 'bpmnElement="local:Sub "');

export const paddedExpansion = fixture.replace('isExpanded="false"', 'isExpanded=" true "');
