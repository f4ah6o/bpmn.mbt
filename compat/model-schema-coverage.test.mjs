import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const xml = '<m:definitions xmlns:m="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:semantic"/>';
const create = element => ({ type: 'createModelElement', element });
const node = (tag, attributes = {}, ...children) => ({ tag, attributes, children });
const simple = (...tags) => tags.map(tag => node(tag));
const body = (tag, text) => ({ tag, text });
const participants = [body('participantRef', 'Buyer'), body('participantRef', 'Seller')];
const initiating = { initiatingParticipantRef: 'Buyer' };

// Exercise the XML content model, not execution or the meaning of this synthetic graph.
const elements = [
  node('import', { namespace: 'urn:ext', location: 'example.xsd', importType: 'http://www.w3.org/2001/XMLSchema' }),
  node('extension', {}, body('documentation', 'Synthetic declarations')),
  node('itemDefinition', { id: 'Item' }),
  node('message', { id: 'M', itemRef: 'Item' }),
  node('interface', { name: 'Request' },
    node('operation', { id: 'Op', name: 'Submit' }, body('inMessageRef', 'M'))),
  node('category', {}, node('categoryValue', { id: 'CV', value: 'Review' })),
  node('resource', { id: 'Res', name: 'Reviewer' }, node('resourceParameter', { id: 'Param' })),
  node('correlationProperty', { id: 'Corr' },
    node('correlationPropertyRetrievalExpression', { messageRef: 'M' }, body('messagePath', '/order'))),
  node('collaboration', { id: 'C' },
    node('correlationKey', { id: 'Key' }, body('correlationPropertyRef', 'Corr')),
    node('participant', { id: 'A' }, node('participantMultiplicity')),
    node('participant', { id: 'B' }),
    node('messageFlow', { id: 'MF', sourceRef: 'A', targetRef: 'B' }),
    node('messageFlow', { id: 'MF2', sourceRef: 'B', targetRef: 'A' }),
    node('messageFlowAssociation', { innerMessageFlowRef: 'MF', outerMessageFlowRef: 'MF2' }),
    node('participantAssociation', {}, body('innerParticipantRef', 'A'), body('outerParticipantRef', 'B')),
    node('conversation', { id: 'Chat' }), node('subConversation', { id: 'SubChat' }), node('callConversation'),
    node('conversationLink', { sourceRef: 'A', targetRef: 'Chat' }),
    node('conversationAssociation', { innerConversationNodeRef: 'Chat', outerConversationNodeRef: 'SubChat' })),
  node('choreography', {},
    node('participant', { id: 'Buyer' }), node('participant', { id: 'Seller' }),
    node('messageFlow', { id: 'Msg', sourceRef: 'Buyer', targetRef: 'Seller' }),
    node('choreographyTask', initiating, ...participants, body('messageFlowRef', 'Msg')),
    node('callChoreography', initiating, ...participants),
    node('subChoreography', initiating, ...participants)),
  node('dataStore', { id: 'Store' }, node('dataState')),
  node('process', { id: 'P' },
    ...simple('extensionElements', 'auditing', 'monitoring'),
    node('laneSet', {}, node('lane', {},
      // No particle references generic dataAssociation. Exercise the type
      // via a local tBaseElement role, separately from both concrete associations.
      { ...node('partitionElement', {}, body('targetRef', 'Data')), xsiType: 'tDataAssociation' },
      node('childLaneSet'))),
    node('correlationSubscription', { correlationKeyRef: 'Key' },
      node('correlationPropertyBinding', { correlationPropertyRef: 'Corr' }, body('dataPath', '/id'))),
    node('ioBinding', { operationRef: 'Op', inputDataRef: 'IS', outputDataRef: 'OS' }),
    node('ioSpecification', {},
      node('inputSet', { id: 'IS' }, body('dataInputRefs', 'In')),
      node('outputSet', { id: 'OS' }, body('dataOutputRefs', 'Out')),
      node('dataInput', { id: 'In' }), node('dataOutput', { id: 'Out' })),
    node('dataObject', { id: 'Data' }), node('dataObjectReference', { dataObjectRef: 'Data' }),
    node('dataStoreReference', { dataStoreRef: 'Store' }),
    node('task', { id: 'Work' },
      node('property', { id: 'Prop' }),
      node('dataInputAssociation', {}, body('sourceRef', 'Data'), body('targetRef', 'Prop'),
        node('assignment', {}, body('from', 'x'), body('to', 'y'))),
      node('dataOutputAssociation', {}, body('sourceRef', 'Prop'), body('targetRef', 'Data')),
      node('standardLoopCharacteristics', {}, { ...body('loopCondition', 'x < 2'), xsiType: 'tFormalExpression' }),
      node('resourceRole', {}, body('resourceRef', 'Res'),
        node('resourceParameterBinding', { parameterRef: 'Param' }, body('expression', 'review'))),
      node('performer', {}, node('resourceAssignmentExpression', {}, body('formalExpression', 'owner'))),
      ...simple('humanPerformer', 'potentialOwner')),
    node('userTask', { id: 'Review' }, node('rendering'),
      node('multiInstanceLoopCharacteristics', {},
        node('complexBehaviorDefinition', {}, body('condition', 'ok')))),
    node('sequenceFlow', { sourceRef: 'Work', targetRef: 'Review' }),
    node('boundaryEvent', { attachedToRef: 'Work' }),
    node('textAnnotation', { id: 'Note' }, body('text', 'Text')),
    node('association', { sourceRef: 'Work', targetRef: 'Note' }),
    node('group', { categoryValueRef: 'CV' }),
    ...simple('manualTask', 'eventBasedGateway', 'complexGateway', 'exclusiveGateway',
      'inclusiveGateway', 'parallelGateway', 'intermediateCatchEvent', 'intermediateThrowEvent',
      'endEvent', 'startEvent', 'implicitThrowEvent', 'serviceTask', 'subProcess', 'callActivity',
      'sendTask', 'receiveTask', 'scriptTask', 'businessRuleTask', 'adHocSubProcess', 'transaction')),
  node('relationship', { type: 'trace' }, body('source', 'P'), body('target', 'Work')),
  node('conditionalEventDefinition', {}, body('condition', 'ready')),
  node('linkEventDefinition', { name: 'Jump' }),
  node('timerEventDefinition', {}, body('timeDuration', 'PT5M')),
  ...simple('endPoint', 'globalTask', 'globalManualTask', 'globalUserTask', 'cancelEventDefinition',
    'errorEventDefinition', 'terminateEventDefinition', 'escalationEventDefinition', 'escalation',
    'compensateEventDefinition', 'messageEventDefinition', 'signalEventDefinition', 'signal',
    'globalConversation', 'partnerEntity', 'partnerRole', 'error', 'globalChoreographyTask',
    'globalScriptTask', 'globalBusinessRuleTask'),
];

for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('semantic command inventory emits XSD-valid XML · ' + runtime, async () => {
    const editor = api.createEditor(api.parse(xml));
    try {
      const state = editor.applyBatch(elements.map(create));
      const generated = new Set(state.model.elements.map(x => x.type_name));
      const mapped = readFileSync(new URL('./model-schema.md', import.meta.url), 'utf8')
        .split('\n').filter(row => row.includes('| semantic command |'))
        .map(row => 'bpmn:' + row.split(' | ')[0].slice(2));
      assert.equal(mapped.length, 116);
      assert.deepEqual(mapped.filter(type => !generated.has(type)), []);
      assert.deepEqual(state.diagnostics, []);
      const checked = await validateSchema(state);
      assert.equal(checked.valid, true, JSON.stringify(checked.errors));
      assert.equal(editor.undo().xml, api.parse(xml).xml);
      assert.equal(editor.redo().xml, state.xml);
    } finally { editor.dispose(); }
  });
}
