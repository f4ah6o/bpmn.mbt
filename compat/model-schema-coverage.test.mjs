import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { bpmn } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';
import { validateSchema } from '../dist/bindings/schema.mjs';
import { modelCatalog, modelType } from '../dist/bindings/catalog.mjs';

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

// Use preexisting targets for attributes which refer to declarations that
// would otherwise occur later in this synthetic fixture. This checks XML
// typing and references, not the behavioral consistency of the dummy graph.
const seed = `<m:definitions xmlns:m="http://www.omg.org/spec/BPMN/20100524/MODEL"
  targetNamespace="urn:semantic" xmlns:ext="urn:ext">
  <m:process id="Existing">
    <m:task id="Source"/><m:task id="Destination"/>
    <m:sequenceFlow id="ExistingFlow" sourceRef="Source" targetRef="Destination"/>
  </m:process>
  <m:choreography id="ExistingChoreography"/>
  <m:collaboration id="ExistingCollaboration"><m:participant id="ExistingParticipant"/></m:collaboration>
  <m:signal id="ExistingSignal"/><m:error id="ExistingError"/><m:escalation id="ExistingEscalation"/>
  <m:signalEventDefinition id="ExistingDefinition"/>
</m:definitions>`;
const references = {
  default: 'ExistingFlow', calledElement: 'Existing', calledChoreographyRef: 'ExistingChoreography',
  calledCollaborationRef: 'ExistingCollaboration', activityRef: 'Source', type: 'Item',
  itemSubjectRef: 'Item', structureRef: 'Item', errorRef: 'ExistingError', escalationRef: 'ExistingEscalation',
  definition: 'ext:Declaration', evaluatesToTypeRef: 'Item', initiatingParticipantRef: 'ExistingParticipant',
  implementationRef: 'ext:Implementation', partitionElementRef: 'Source', messageRef: 'M',
  oneBehaviorEventRef: 'ExistingDefinition', noneBehaviorEventRef: 'ExistingDefinition',
  processRef: 'Existing', definitionalCollaborationRef: 'ExistingCollaboration', operationRef: 'Op',
  signalRef: 'ExistingSignal',
};

function allAttributesFixture() {
  const kinds = new Set();
  const roles = new Set();
  const fields = new Set();
  const invalid = new Map();
  let serial = 0;
  function fill(element, parentKind) {
    const { tag, xsiType } = element;
    const info = modelType(tag, parentKind, xsiType);
    assert(info && !info.abstract, tag + ' in ' + parentKind);
    kinds.add(info.kind);
    if (parentKind) roles.add(tag);
    const attributes = { ...element.attributes };
    for (const attr of info.attributes) {
      const { name, type, values, defaultValue } = attr;
      fields.add(info.kind + '.' + name);
      if (Object.hasOwn(attributes, name)) continue;
      if (type === 'xsd:ID') attributes[name] = 'Generated_' + (++serial);
      else if (type === 'xsd:IDREF' || type === 'xsd:QName') {
        assert(Object.hasOwn(references, name), name);
        attributes[name] = references[name];
      } else if (type === 'xsd:int' || type === 'xsd:integer') attributes[name] = '2';
      else attributes[name] = defaultValue ?? values[0] ?? 'urn:sample';
    }
    for (const attr of info.attributes) {
      const location = tag === 'import' ? { path: [{ tag }] } : { id: attributes.id };
      const update = value => ({ type: 'updateModelElement', ...location, attributes: { [attr.name]: value } });
      if (attr.required) invalid.set(info.kind + '.' + attr.name, update(null));
      if (attr.values.length) invalid.set('enum:' + attr.type, update('not-a-member'));
    }
    return { ...element, attributes, children: (element.children ?? []).map(child => fill(child, info.kind)) };
  }

  // These two concrete XSD types have abstract moddle descriptors and no
  // directly usable global particle. Exercise them in a tBaseElement role.
  const extra = node('process', {}, node('laneSet', {},
    node('lane', {}, body('flowNodeRef', 'RoleTask')),
    ...['tCallableElement', 'tGateway'].map(xsiType =>
      node('lane', {}, { tag: 'partitionElement', xsiType }))),
    body('supports', 'Existing'), body('supportedInterfaceRef', 'API'),
    node('scriptTask', { id: 'RoleTask' }, body('script', 'example()'), body('outgoing', 'Route'),
      body('categoryValueRef', 'CV'),
      node('multiInstanceLoopCharacteristics', {},
        body('loopCardinality', '3'), body('completionCondition', 'false'),
        body('loopDataInputRef', 'In'), body('loopDataOutputRef', 'Out'),
        node('inputDataItem'), node('outputDataItem'),
        node('complexBehaviorDefinition', {}, body('condition', 'ok'), node('event'))),
      node('dataInputAssociation', {}, body('targetRef', 'In'), body('transformation', 'example')),
      node('ioSpecification', {},
        node('inputSet', {}, body('optionalInputRefs', 'In'), body('whileExecutingInputRefs', 'In'),
          body('outputSetRefs', 'OS')),
        node('outputSet', {}, body('optionalOutputRefs', 'Out'), body('whileExecutingOutputRefs', 'Out'),
          body('inputSetRefs', 'IS')))),
    node('complexGateway', { id: 'Gate' }, body('incoming', 'Route'), body('activationCondition', 'ok')),
    node('sequenceFlow', { id: 'Route', sourceRef: 'RoleTask', targetRef: 'Gate' }, body('conditionExpression', 'ok')),
    node('endEvent', {}, body('eventDefinitionRef', 'ExistingDefinition')));
  const root = fill(node('definitions', { targetNamespace: 'urn:semantic' }, ...elements,
    node('endPoint', { id: 'Endpoint' }),
    node('interface', { id: 'API', name: 'API' }, node('operation', { name: 'Example' },
      body('inMessageRef', 'M'), body('outMessageRef', 'M'), body('errorRef', 'ExistingError'))),
    node('collaboration', {}, body('choreographyRef', 'ExistingChoreography'),
      node('participant', {}, body('interfaceRef', 'API'), body('endPointRef', 'Endpoint'))),
    node('messageEventDefinition', {}, body('operationRef', 'Op')),
    node('timerEventDefinition', {}, body('timeDate', '2030-01-01T00:00:00Z')),
    node('timerEventDefinition', {}, body('timeCycle', 'R2/PT2M')),
    extra));
  const tags = new Set(Object.values(modelCatalog).flatMap(info => info.children.map(child => child.tag)));
  assert.deepEqual([...tags].filter(tag => !roles.has(tag)), []);
  const concrete = Object.values(modelCatalog).filter(type => !type.abstract);
  assert.deepEqual(concrete.filter(info => !kinds.has(info.kind)).map(info => info.kind), []);
  assert.equal(fields.size, concrete.reduce((sum, info) => sum + info.attributes.length, 0));
  const commands = [
    { type: 'updateModelElement', attributes: root.attributes },
    ...root.children.map(create),
  ];
  return { commands, invalid, root };
}

function assertRoundTrip(root, elements) {
  const keys = (tag, attrs) => JSON.stringify([tag, Object.entries(attrs).sort(([a], [b]) => a.localeCompare(b))]);
  const emitted = new Map();
  for (const item of elements) {
    const attributes = Object.fromEntries(item.attributes.filter(attr => !attr.uri).map(attr => [attr.name, attr.value]));
    const key = keys(item.tag, attributes);
    emitted.set(key, (emitted.get(key) ?? 0) + 1);
  }
  function visit(node) {
    const key = keys(node.tag, node.attributes);
    assert(emitted.get(key) > 0, 'Missing serialized element or attribute: ' + key);
    emitted.set(key, emitted.get(key) - 1);
    node.children.forEach(visit);
  }
  visit(root);
}

for (const [runtime, api] of Object.entries({ js: bpmn, wasm })) {
  test('catalog covers all concrete XSD types and inherited attributes · ' + runtime, async () => {
    const editor = api.createEditor(api.parse(seed));
    try {
      const { commands, invalid, root } = allAttributesFixture();
      const state = editor.applyBatch(commands);
      const checked = await validateSchema(state);
      assert.equal(checked.valid, true, JSON.stringify(checked.errors));
      assertRoundTrip(root, api.parse(state.xml).model.elements);
      // ioBinding has an inherited XML ID even though the upstream
      // descriptor lacks the BaseElement superclass.
      const bindingId = state.model.elements.find(node => node.tag === 'ioBinding').id;
      assert(bindingId);
      assert.throws(() => editor.apply(create(node('signal', { id: bindingId }))),
        error => error.diagnostic?.code === 'duplicate-id');
      assert.equal(invalid.size, 42);
      for (const [field, command] of invalid) {
        assert.throws(() => editor.apply(command), error => error.diagnostic?.code === 'invalid-model-element', field);
      }
      assert.equal(editor.state().xml, state.xml);
      assert.equal(editor.undo().xml, api.parse(seed).xml);
      assert.equal(editor.redo().xml, state.xml);
    } finally { editor.dispose(); }
  });
}
