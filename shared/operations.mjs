/**
 * Browser-safe shared BPMN operation definitions, validation, and execution.
 *
 * Separates:
 * - Standard Editor `Command[]` operations (executed via `Editor.applyBatch*`)
 * - Extended `Editor.*` method operations (`editor.*`)
 * - High-level semantic helper operations (`insertAfter`, `insertBefore`,
 *   `assignToLane`, `createBranch`, `createSubprocess`, `createFromPalette`)
 */

const POINT_SCHEMA = {
  type: 'object',
  required: ['x', 'y'],
  additionalProperties: false,
  properties: {
    x: { type: 'number' },
    y: { type: 'number' },
  },
};

const MODEL_PATH_SCHEMA = {
  type: 'array',
  items: {
    type: 'object',
    required: ['tag'],
    additionalProperties: false,
    properties: {
      tag: { type: 'string' },
      index: { type: 'integer', minimum: 0 },
    },
  },
};

const MODEL_ELEMENT_SCHEMA = {
  type: 'object',
  required: ['tag'],
  additionalProperties: false,
  properties: {
    tag: { type: 'string' },
    xsiType: { type: 'string' },
    attributes: { type: 'object', additionalProperties: { type: 'string' } },
    children: { type: 'array', items: { type: 'object' } },
    text: { type: 'string' },
  },
};

const DI_ADDRESS_PROPS = {
  diagramKey: { type: 'string' },
  diKey: { type: 'string' },
};

const MESSAGE_BINDING_SCHEMA = {
  oneOf: [
    {
      type: 'object',
      required: ['kind', 'id'],
      additionalProperties: false,
      properties: { kind: { const: 'existing' }, id: { type: 'string' } },
    },
    {
      type: 'object',
      required: ['kind', 'name'],
      additionalProperties: false,
      properties: { kind: { const: 'create' }, name: { type: 'string' } },
    },
  ],
};

const EVENT_DEFINITION_TYPES = [
  'TimerEventDefinition',
  'ConditionalEventDefinition',
  'MessageEventDefinition',
  'SignalEventDefinition',
  'ErrorEventDefinition',
  'EscalationEventDefinition',
  'CancelEventDefinition',
  'CompensateEventDefinition',
  'TerminateEventDefinition',
  'LinkEventDefinition',
];

function cmd(type, description, required, properties) {
  return {
    type,
    kind: 'command',
    executor: 'Editor.applyBatch',
    description,
    schema: {
      type: 'object',
      required: ['type', ...required],
      additionalProperties: false,
      properties: {
        type: { const: type },
        ...properties,
      },
    },
  };
}

function editorMethod(type, method, description, required, properties) {
  return {
    type,
    kind: 'editorMethod',
    method,
    executor: `Editor.${method}`,
    description,
    schema: {
      type: 'object',
      required: ['type', ...required],
      additionalProperties: false,
      properties: {
        type: { const: type },
        ...properties,
      },
    },
  };
}

function helperOp(type, description, required, properties) {
  return {
    type,
    kind: 'helper',
    executor: 'SharedOperations.helper',
    description,
    schema: {
      type: 'object',
      required: ['type', ...required],
      additionalProperties: false,
      properties: {
        type: { const: type },
        ...properties,
      },
    },
  };
}

export const COMMAND_OPERATIONS = [
  cmd('create', 'Create a flow node, lane, artifact, or participant in a parent container.', ['id', 'parent', 'elementType', 'x', 'y'], {
    id: { type: 'string' },
    parent: { type: 'string' },
    elementType: { type: 'string' },
    name: { type: 'string' },
    x: { type: 'number' },
    y: { type: 'number' },
    attachedTo: { type: 'string' },
    laneId: { type: 'string' },
    ioSetIndex: { type: 'integer', minimum: 0 },
  }),
  cmd('createPool', 'Create a participant and a new top-level process atomically.', ['id', 'processId', 'parent', 'x', 'y'], {
    id: { type: 'string' },
    processId: { type: 'string' },
    parent: { type: 'string' },
    name: { type: 'string' },
    x: { type: 'number' },
    y: { type: 'number' },
  }),
  cmd('append', 'Create a connected element at explicit coordinates from a source node.', ['id', 'flowId', 'source', 'x', 'y'], {
    id: { type: 'string' },
    flowId: { type: 'string' },
    source: { type: 'string' },
    elementType: { type: 'string' },
    name: { type: 'string' },
    x: { type: 'number' },
    y: { type: 'number' },
  }),
  cmd('appendAuto', 'Create a connected element with non-overlapping automatic placement.', ['id', 'flowId', 'source'], {
    id: { type: 'string' },
    flowId: { type: 'string' },
    source: { type: 'string' },
    elementType: { type: 'string' },
    name: { type: 'string' },
  }),
  cmd('connect', 'Connect two existing elements with a flow or association.', ['id', 'source', 'target'], {
    id: { type: 'string' },
    source: { type: 'string' },
    target: { type: 'string' },
    elementType: {
      type: 'string',
      enum: ['SequenceFlow', 'MessageFlow', 'Association', 'ConversationLink', 'DataInputAssociation', 'DataOutputAssociation'],
    },
  }),
  cmd('reconnect', 'Reconnect an existing flow or association to new source and target elements.', ['id', 'source', 'target'], {
    id: { type: 'string' },
    source: { type: 'string' },
    target: { type: 'string' },
  }),
  cmd('delete', 'Delete an element and its attached references.', ['id'], {
    id: { type: 'string' },
  }),
  cmd('setName', 'Rename an element label.', ['id', 'name'], {
    id: { type: 'string' },
    name: { type: 'string' },
  }),
  cmd('renameId', 'Rename an element ID and update all references.', ['id', 'newId'], {
    id: { type: 'string' },
    newId: { type: 'string' },
  }),
  cmd('move', 'Move an element shape to new coordinates.', ['id', 'x', 'y'], {
    id: { type: 'string' },
    x: { type: 'number' },
    y: { type: 'number' },
  }),
  cmd('resize', 'Resize an element shape.', ['id', 'width', 'height'], {
    id: { type: 'string' },
    width: { type: 'number' },
    height: { type: 'number' },
  }),
  cmd('moveDi', 'Move a specific DI representation addressed by diagramKey and diKey.', ['diagramKey', 'diKey', 'x', 'y'], {
    ...DI_ADDRESS_PROPS,
    x: { type: 'number' },
    y: { type: 'number' },
  }),
  cmd('resizeDi', 'Resize a specific DI representation addressed by diagramKey and diKey.', ['diagramKey', 'diKey', 'width', 'height'], {
    ...DI_ADDRESS_PROPS,
    width: { type: 'number' },
    height: { type: 'number' },
  }),
  cmd('updateWaypoints', 'Update waypoints of a specific edge DI representation.', ['diagramKey', 'diKey', 'points'], {
    ...DI_ADDRESS_PROPS,
    points: { type: 'array', minItems: 2, items: POINT_SCHEMA },
  }),
  cmd('replaceElement', 'Morph a task, gateway, subprocess, conversation, or event within its compatible family.', ['id', 'elementType'], {
    id: { type: 'string' },
    elementType: { type: 'string' },
  }),
  cmd('replaceTask', 'Replace a task with another compatible task type.', ['id', 'elementType'], {
    id: { type: 'string' },
    elementType: { type: 'string' },
  }),
  cmd('setGatewayDefault', 'Set or clear the default sequence flow on a gateway.', ['id', 'flowId'], {
    id: { type: 'string' },
    flowId: { type: ['string', 'null'] },
  }),
  cmd('setUserTaskDefault', 'Set or clear the default sequence flow on a user task.', ['id', 'flowId'], {
    id: { type: 'string' },
    flowId: { type: ['string', 'null'] },
  }),
  cmd('setProperty', 'Set a semantic property on an element.', ['id', 'property', 'value'], {
    id: { type: 'string' },
    property: { type: 'string' },
    value: { type: 'string' },
  }),
  cmd('setEventDefinition', 'Set a single inline event definition on an event.', ['id', 'definitionType'], {
    id: { type: 'string' },
    definitionType: { type: 'string', enum: EVENT_DEFINITION_TYPES },
    value: { type: 'string' },
  }),
  cmd('editEventDefinition', 'Add, replace, remove, or clear event definitions on an event.', ['id', 'action'], {
    id: { type: 'string' },
    action: { type: 'string', enum: ['add', 'replace', 'remove', 'clear'] },
    index: { type: 'integer', minimum: 0 },
    ref: { type: 'string' },
    parallelMultiple: { type: 'boolean' },
    timerKind: { type: 'string', enum: ['timeDate', 'timeCycle', 'timeDuration'] },
    definitionType: { type: 'string', enum: EVENT_DEFINITION_TYPES },
    value: { type: 'string' },
  }),
  cmd('addBoundaryTimer', 'Attach an interrupting boundary timer (1-1440 minutes) to a local User Task.', ['id', 'minutes'], {
    id: { type: 'string' },
    minutes: { type: 'string' },
  }),
  cmd('updateBoundaryTimer', 'Update an attached boundary timer duration (1-1440 minutes).', ['id', 'minutes'], {
    id: { type: 'string' },
    minutes: { type: 'string' },
  }),
  cmd('bindMessage', 'Bind an existing or newly created Message to an event or message flow.', ['id', 'binding'], {
    id: { type: 'string' },
    binding: MESSAGE_BINDING_SCHEMA,
  }),
  cmd('rebindMessage', 'Rebind a Message on an event or message flow.', ['id', 'binding'], {
    id: { type: 'string' },
    binding: MESSAGE_BINDING_SCHEMA,
  }),
  cmd('createDataObjectReference', 'Create a visible DataObjectReference and create or reuse its DataObject.', ['id', 'dataObjectId', 'parent', 'x', 'y'], {
    id: { type: 'string' },
    dataObjectId: { type: 'string' },
    parent: { type: 'string' },
    name: { type: 'string' },
    x: { type: 'number' },
    y: { type: 'number' },
  }),
  cmd('bindDataObject', 'Rebind an existing DataObjectReference to another DataObject in the same container.', ['id', 'dataObjectId'], {
    id: { type: 'string' },
    dataObjectId: { type: 'string' },
  }),
  cmd('createDataStoreReference', 'Create a visible DataStoreReference and create or reuse a definitions-level DataStore.', ['id', 'dataStoreId', 'parent', 'x', 'y'], {
    id: { type: 'string' },
    dataStoreId: { type: 'string' },
    parent: { type: 'string' },
    name: { type: 'string' },
    x: { type: 'number' },
    y: { type: 'number' },
  }),
  cmd('bindDataStore', 'Rebind an existing DataStoreReference to another definitions-level DataStore.', ['id', 'dataStoreId'], {
    id: { type: 'string' },
    dataStoreId: { type: 'string' },
  }),
  cmd('setDataSource', 'Set a specific sourceRef occurrence on a data input association.', ['id', 'occurrence', 'source'], {
    id: { type: 'string' },
    occurrence: { type: 'integer', minimum: 0 },
    source: { type: 'string' },
  }),
  cmd('reconnectDataSource', 'Reconnect a specific sourceRef occurrence and target on a data association.', ['id', 'occurrence', 'source', 'target'], {
    id: { type: 'string' },
    occurrence: { type: 'integer', minimum: 0 },
    source: { type: 'string' },
    target: { type: 'string' },
  }),
  cmd('createChoreographyParticipant', 'Create a participant in a choreography.', ['id', 'parent'], {
    id: { type: 'string' },
    parent: { type: 'string' },
    name: { type: 'string' },
  }),
  cmd('createChoreographyActivity', 'Create a choreography task, sub-choreography, or call choreography.', ['id', 'parent', 'initiator', 'receiver', 'x', 'y'], {
    id: { type: 'string' },
    parent: { type: 'string' },
    elementType: { type: 'string', enum: ['ChoreographyTask', 'SubChoreography', 'CallChoreography'] },
    initiator: { type: 'string' },
    receiver: { type: 'string' },
    additionalParticipants: { type: 'array', items: { type: 'string' } },
    requestMessageId: { type: 'string' },
    responseMessageId: { type: 'string' },
    name: { type: 'string' },
    x: { type: 'number' },
    y: { type: 'number' },
  }),
  cmd('configureChoreographyActivity', 'Configure ordered participants and message bindings on a choreography activity.', ['id', 'participants'], {
    id: { type: 'string' },
    participants: { type: 'array', minItems: 2, items: { type: 'string' } },
    requestMessageId: { type: 'string' },
    responseMessageId: { type: 'string' },
  }),
  cmd('setExtensionElement', 'Upsert a direct child of extensionElements by namespace URI and local name.', ['id', 'namespace', 'element', 'attributes'], {
    id: { type: 'string' },
    namespace: { type: 'string' },
    element: { type: 'string' },
    prefix: { type: 'string' },
    attributes: { type: 'object', additionalProperties: { type: 'string' } },
  }),
  cmd('removeExtensionElement', 'Remove a direct child of extensionElements by namespace URI and local name.', ['id', 'namespace', 'element'], {
    id: { type: 'string' },
    namespace: { type: 'string' },
    element: { type: 'string' },
  }),
  cmd('applyTemplate', 'Apply an element template to an element.', ['id', 'template'], {
    id: { type: 'string' },
    template: { type: 'object' },
    previous: { type: 'object' },
  }),
  cmd('unlinkTemplate', 'Unlink an element template from an element.', ['id'], {
    id: { type: 'string' },
  }),
  cmd('removeTemplate', 'Remove an element template and its managed properties from an element.', ['id', 'template'], {
    id: { type: 'string' },
    template: { type: 'object' },
  }),
  cmd('setTemplateField', 'Set a single field value on an element template.', ['id', 'template', 'fieldId', 'value'], {
    id: { type: 'string' },
    template: { type: 'object' },
    fieldId: { type: 'string' },
    value: {},
  }),
  cmd('createModelElement', 'Insert a raw BPMN model element at a parent ID or model path.', ['element'], {
    parent: { type: 'string' },
    path: MODEL_PATH_SCHEMA,
    element: MODEL_ELEMENT_SCHEMA,
  }),
  cmd('updateModelElement', 'Update attributes or text of a raw BPMN model element by ID or model path.', [], {
    id: { type: 'string' },
    path: MODEL_PATH_SCHEMA,
    attributes: { type: 'object', additionalProperties: { type: ['string', 'null'] } },
    text: { type: 'string' },
  }),
  cmd('moveModelElement', 'Reorder a BPMN model element among same-tag siblings.', ['path', 'index'], {
    path: MODEL_PATH_SCHEMA,
    index: { type: 'integer', minimum: 0 },
  }),
  cmd('removeModelElement', 'Remove a BPMN model element by model path.', ['path'], {
    path: MODEL_PATH_SCHEMA,
  }),
];

export const EDITOR_METHOD_OPERATIONS = [
  editorMethod(
    'editor.moveSelection',
    'moveSelection',
    'Move multiple DI shapes together on a diagram while preserving relative routes when delta matches.',
    ['moves', 'diagramKey'],
    {
      diagramKey: { type: 'string' },
      moves: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          required: ['diKey', 'x', 'y'],
          additionalProperties: false,
          properties: {
            diKey: { type: 'string' },
            x: { type: 'number' },
            y: { type: 'number' },
          },
        },
      },
      delta: POINT_SCHEMA,
    },
  ),
  editorMethod(
    'editor.moveTaskGrowingSubprocess',
    'moveTaskGrowingSubprocess',
    'Move a task inside an expanded subprocess, growing the enclosing subprocess if needed.',
    ['address', 'point'],
    {
      address: {
        type: 'object',
        required: ['diagramKey', 'diKey'],
        additionalProperties: false,
        properties: DI_ADDRESS_PROPS,
      },
      point: POINT_SCHEMA,
    },
  ),
  editorMethod(
    'editor.moveTaskToLane',
    'moveTaskToLane',
    'Move a task (and its attached boundary events / subprocess content) to another leaf lane.',
    ['address', 'laneId', 'point'],
    {
      address: {
        type: 'object',
        required: ['diagramKey', 'diKey'],
        additionalProperties: false,
        properties: DI_ADDRESS_PROPS,
      },
      laneId: { type: 'string' },
      point: POINT_SCHEMA,
    },
  ),
  editorMethod(
    'editor.arrangeSelection',
    'arrangeSelection',
    'Align or distribute a set of selected DI elements on a diagram.',
    ['diKeys', 'diagramKey', 'mode'],
    {
      diKeys: { type: 'array', minItems: 2, items: { type: 'string' } },
      diagramKey: { type: 'string' },
      mode: {
        type: 'string',
        enum: ['alignLeft', 'alignTop', 'distributeHorizontal', 'distributeVertical'],
      },
    },
  ),
];

export const HELPER_OPERATIONS = [
  helperOp(
    'insertAfter',
    'Insert a new node after an existing source node; when reconnectFlowId is supplied, splice into that existing sequence flow while preserving its label/condition on the incoming branch.',
    ['sourceId', 'id', 'elementType'],
    {
      sourceId: { type: 'string' },
      id: { type: 'string' },
      elementType: { type: 'string' },
      name: { type: 'string' },
      flowId: { type: 'string' },
      outgoingFlowId: { type: 'string' },
      reconnectFlowId: { type: 'string' },
      parent: { type: 'string' },
      laneId: { type: 'string' },
      x: { type: 'number' },
      y: { type: 'number' },
    },
  ),
  helperOp(
    'insertBefore',
    'Insert a new node before an existing target node; when incomingFlowId is supplied, splice into that existing sequence flow.',
    ['targetId', 'id', 'elementType'],
    {
      targetId: { type: 'string' },
      id: { type: 'string' },
      elementType: { type: 'string' },
      name: { type: 'string' },
      flowId: { type: 'string' },
      incomingFlowId: { type: 'string' },
      parent: { type: 'string' },
      laneId: { type: 'string' },
      x: { type: 'number' },
      y: { type: 'number' },
    },
  ),
  helperOp(
    'assignToLane',
    'Assign an existing flow node to a target leaf lane, preserving DI identity and adjusting coordinates into the lane bounds.',
    ['id', 'laneId'],
    {
      id: { type: 'string' },
      laneId: { type: 'string' },
      diagramKey: { type: 'string' },
      x: { type: 'number' },
      y: { type: 'number' },
    },
  ),
  helperOp(
    'createBranch',
    'Create one or more outgoing conditional/default branches from a gateway (creating new target nodes or connecting to existing targets).',
    ['gatewayId', 'branches'],
    {
      gatewayId: { type: 'string' },
      branches: {
        type: 'array',
        minItems: 1,
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            id: { type: 'string' },
            targetId: { type: 'string' },
            elementType: { type: 'string' },
            name: { type: 'string' },
            flowId: { type: 'string' },
            flowName: { type: 'string' },
            condition: { type: 'string' },
            isDefault: { type: 'boolean' },
            parent: { type: 'string' },
            laneId: { type: 'string' },
            x: { type: 'number' },
            y: { type: 'number' },
          },
        },
      },
    },
  ),
  helperOp(
    'createSubprocess',
    'Create an expanded SubProcess container and optionally resize it and execute nested child operations inside it.',
    ['id', 'parent'],
    {
      id: { type: 'string' },
      parent: { type: 'string' },
      name: { type: 'string' },
      x: { type: 'number' },
      y: { type: 'number' },
      width: { type: 'number' },
      height: { type: 'number' },
      laneId: { type: 'string' },
      children: { type: 'array', items: { type: 'object' } },
    },
  ),
  helperOp(
    'createFromPalette',
    'Create a BPMN element from a host-provided custom palette definition and attach its custom extensionElements.',
    ['paletteId', 'id', 'parent'],
    {
      paletteId: { type: 'string' },
      id: { type: 'string' },
      parent: { type: 'string' },
      name: { type: 'string' },
      x: { type: 'number' },
      y: { type: 'number' },
      laneId: { type: 'string' },
      connectFrom: { type: 'string' },
      flowId: { type: 'string' },
      properties: { type: 'object', additionalProperties: { type: 'string' } },
    },
  ),
];

export const ALL_CLI_OPERATIONS = [...COMMAND_OPERATIONS, ...EDITOR_METHOD_OPERATIONS];
export const ALL_SHARED_OPERATIONS = [...COMMAND_OPERATIONS, ...EDITOR_METHOD_OPERATIONS, ...HELPER_OPERATIONS];

const COMMAND_MAP = new Map(COMMAND_OPERATIONS.map((op) => [op.type, op]));
const EDITOR_METHOD_MAP = new Map(EDITOR_METHOD_OPERATIONS.map((op) => [op.type, op]));
const HELPER_MAP = new Map(HELPER_OPERATIONS.map((op) => [op.type, op]));

export function normalizeOperationsPayload(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === 'object' && Array.isArray(payload.operations)) return payload.operations;
  return null;
}

export function classifyOperation(op) {
  if (!op || typeof op !== 'object' || Array.isArray(op) || typeof op.type !== 'string') {
    return { kind: 'invalid', def: null };
  }
  if (COMMAND_MAP.has(op.type)) return { kind: 'command', def: COMMAND_MAP.get(op.type) };
  if (EDITOR_METHOD_MAP.has(op.type)) return { kind: 'editorMethod', def: EDITOR_METHOD_MAP.get(op.type) };
  if (HELPER_MAP.has(op.type)) return { kind: 'helper', def: HELPER_MAP.get(op.type) };
  return { kind: 'unknown', def: null };
}

export function validateOperations(operations, { allowHelpers = true } = {}) {
  const diagnostics = [];
  if (!Array.isArray(operations)) {
    return [{
      code: 'invalid-operations-payload',
      severity: 'error',
      message: 'Operations payload must be a JSON array of operation objects (or { "operations": [...] }).',
    }];
  }
  for (let i = 0; i < operations.length; i += 1) {
    const op = operations[i];
    const { kind, def } = classifyOperation(op);
    if (kind === 'invalid') {
      diagnostics.push({
        code: 'invalid-operation',
        severity: 'error',
        message: `Operation at index ${i} must be an object with a string "type" field.`,
      });
      continue;
    }
    if (kind === 'unknown' || (kind === 'helper' && !allowHelpers)) {
      diagnostics.push({
        code: 'unknown-operation',
        severity: 'error',
        message: `Operation at index ${i} has unknown type "${op.type}". Run "bpmn schema commands" to inspect supported operation types.`,
      });
      continue;
    }
    const allowedKeys = new Set(Object.keys(def.schema.properties));
    for (const req of def.schema.required ?? []) {
      if (op[req] === undefined) {
        diagnostics.push({
          code: 'missing-operation-field',
          severity: 'error',
          message: `Operation[${i}] (${op.type}) is missing required field "${req}".`,
        });
      }
    }
    for (const key of Object.keys(op)) {
      if (!allowedKeys.has(key)) {
        diagnostics.push({
          code: 'unexpected-operation-field',
          severity: 'error',
          message: `Operation[${i}] (${op.type}) has unexpected field "${key}".`,
        });
      }
    }
    if (op.type === 'createBranch' && Array.isArray(op.branches)) {
      for (let b = 0; b < op.branches.length; b += 1) {
        const branch = op.branches[b];
        if (!branch || typeof branch !== 'object') {
          diagnostics.push({
            code: 'invalid-operation',
            severity: 'error',
            message: `Operation[${i}] (createBranch) branch[${b}] must be an object.`,
          });
        } else if (!branch.targetId && (!branch.id || !branch.elementType)) {
          diagnostics.push({
            code: 'missing-operation-field',
            severity: 'error',
            message: `Operation[${i}] (createBranch) branch[${b}] requires either "targetId" or both "id" and "elementType".`,
          });
        }
      }
    }
    if (op.type === 'createSubprocess' && Array.isArray(op.children)) {
      const childDiags = validateOperations(op.children, { allowHelpers });
      for (const diag of childDiags) {
        diagnostics.push({
          ...diag,
          message: `Operation[${i}] (createSubprocess.children): ${diag.message}`,
        });
      }
    }
  }
  return diagnostics;
}

function getAttr(element, name) {
  return (element?.attributes ?? []).find((a) => a.name === name)?.value;
}

function findElementContext(doc, targetId) {
  const elements = doc.model?.elements ?? [];
  const references = doc.model?.references ?? [];
  const byIndex = new Map();
  let found = null;
  for (let i = 0; i < elements.length; i += 1) {
    byIndex.set(i, elements[i]);
    if (elements[i].id === targetId) found = elements[i];
  }
  if (!found) return null;
  const parentEl = found.parent !== undefined ? byIndex.get(found.parent) : null;
  let laneId;
  for (const ref of references) {
    if (ref.property === 'flowNodeRef' && ref.target !== undefined) {
      const owner = byIndex.get(ref.owner);
      const target = byIndex.get(ref.target);
      if (owner?.id && target?.id === targetId) {
        laneId = owner.id;
        break;
      }
    }
  }
  return { element: found, parentId: parentEl?.id ?? null, laneId };
}

function findFlowById(doc, flowId) {
  for (const el of doc.model?.elements ?? []) {
    if (el.id === flowId) {
      return {
        id: el.id,
        tag: el.tag,
        sourceRef: getAttr(el, 'sourceRef') ?? null,
        targetRef: getAttr(el, 'targetRef') ?? null,
      };
    }
  }
  return null;
}

function findShapeInfo(api, state, elementId, preferredDiagramKey) {
  if (!api || typeof api.drawDetailed !== 'function') return null;
  const first = preferredDiagramKey ? api.drawDetailed(state, preferredDiagramKey) : api.drawDetailed(state);
  const diagrams = [first];
  for (const key of first.diagram_keys ?? []) {
    if (key !== first.diagram_key) diagrams.push(api.drawDetailed(state, key));
  }
  for (const entry of diagrams) {
    const shapes = entry.drawing?.shapes ?? [];
    const shapeKeys = entry.shape_keys ?? [];
    for (let i = 0; i < shapes.length; i += 1) {
      if (shapes[i].id === elementId) {
        return { diagramKey: entry.diagram_key, diKey: shapeKeys[i], bounds: shapes[i].bounds };
      }
    }
  }
  return null;
}

function applyCommandBatch(editor, batch, { diagramId, diagramKey }) {
  if (batch.length === 0) return;
  if (diagramKey !== undefined) {
    editor.applyBatchOnDiagram(batch, diagramKey);
  } else {
    editor.applyBatch(batch, diagramId);
  }
}

function executeHelperOperation(editor, op, ctx) {
  const { diagramId, diagramKey, palette = [], api } = ctx;
  const state = editor.state();

  if (op.type === 'insertAfter') {
    const srcCtx = findElementContext(state, op.sourceId);
    if (!srcCtx) throw new Error(`insertAfter: source element "${op.sourceId}" was not found.`);
    const parent = op.parent ?? srcCtx.parentId;
    if (!parent) throw new Error(`insertAfter: could not resolve parent container for "${op.sourceId}".`);
    const laneId = op.laneId ?? srcCtx.laneId;
    const srcShape = findShapeInfo(api, state, op.sourceId, diagramKey);

    if (op.reconnectFlowId) {
      const flow = findFlowById(state, op.reconnectFlowId);
      if (!flow) throw new Error(`insertAfter: reconnectFlowId "${op.reconnectFlowId}" was not found.`);
      if (flow.sourceRef !== op.sourceId) {
        throw new Error(`insertAfter: reconnectFlowId "${op.reconnectFlowId}" has sourceRef "${flow.sourceRef}", expected "${op.sourceId}".`);
      }
      const oldTarget = flow.targetRef;
      const targetShape = oldTarget ? findShapeInfo(api, state, oldTarget, diagramKey) : null;
      const laneShape = laneId ? findShapeInfo(api, state, laneId, diagramKey) : null;
      let x = op.x ?? (srcShape && targetShape
        ? Math.round((srcShape.bounds.x + srcShape.bounds.width + targetShape.bounds.x) / 2 - 50)
        : (srcShape ? Math.round(srcShape.bounds.x + srcShape.bounds.width + 60) : 320));
      let y = op.y ?? (laneShape
        ? Math.round(laneShape.bounds.y + Math.max(16, (laneShape.bounds.height - 80) / 2))
        : (srcShape ? Math.round(srcShape.bounds.y) : 160));
      if (laneShape && op.x === undefined) {
        const minX = Math.round(laneShape.bounds.x + 24);
        const maxX = Math.max(minX, Math.round(laneShape.bounds.x + laneShape.bounds.width - 120));
        x = Math.min(Math.max(x, minX), maxX);
      }
      if (laneShape && op.y === undefined) {
        const minY = Math.round(laneShape.bounds.y + 12);
        const maxY = Math.max(minY, Math.round(laneShape.bounds.y + laneShape.bounds.height - 92));
        y = Math.min(Math.max(y, minY), maxY);
      }

      applyCommandBatch(editor, [
        {
          type: 'create',
          id: op.id,
          parent,
          elementType: op.elementType,
          ...(op.name !== undefined ? { name: op.name } : {}),
          x,
          y,
          ...(laneId ? { laneId } : {}),
        },
        { type: 'reconnect', id: op.reconnectFlowId, source: op.sourceId, target: op.id },
        {
          type: 'connect',
          id: op.outgoingFlowId ?? op.flowId ?? `Flow_${op.id}_to_${oldTarget}`,
          source: op.id,
          target: oldTarget,
        },
      ], { diagramId, diagramKey });
      return;
    }

    const flowId = op.flowId ?? `Flow_${op.sourceId}_to_${op.id}`;
    if (laneId && laneId !== srcCtx.laneId) {
      const x = op.x ?? (srcShape ? Math.round(srcShape.bounds.x + srcShape.bounds.width + 60) : 320);
      const y = op.y ?? (srcShape ? Math.round(srcShape.bounds.y) : 160);
      applyCommandBatch(editor, [
        {
          type: 'create',
          id: op.id,
          parent,
          elementType: op.elementType,
          ...(op.name !== undefined ? { name: op.name } : {}),
          x,
          y,
          laneId,
        },
        { type: 'connect', id: flowId, source: op.sourceId, target: op.id },
      ], { diagramId, diagramKey });
      return;
    }

    if (op.x !== undefined && op.y !== undefined) {
      applyCommandBatch(editor, [{
        type: 'append',
        id: op.id,
        flowId,
        source: op.sourceId,
        elementType: op.elementType,
        ...(op.name !== undefined ? { name: op.name } : {}),
        x: op.x,
        y: op.y,
      }], { diagramId, diagramKey });
    } else {
      applyCommandBatch(editor, [{
        type: 'appendAuto',
        id: op.id,
        flowId,
        source: op.sourceId,
        elementType: op.elementType,
        ...(op.name !== undefined ? { name: op.name } : {}),
      }], { diagramId, diagramKey });
    }
    return;
  }

  if (op.type === 'insertBefore') {
    const tgtCtx = findElementContext(state, op.targetId);
    if (!tgtCtx) throw new Error(`insertBefore: target element "${op.targetId}" was not found.`);
    const parent = op.parent ?? tgtCtx.parentId;
    if (!parent) throw new Error(`insertBefore: could not resolve parent container for "${op.targetId}".`);
    const laneId = op.laneId ?? tgtCtx.laneId;
    const tgtShape = findShapeInfo(api, state, op.targetId, diagramKey);

    if (op.incomingFlowId) {
      const flow = findFlowById(state, op.incomingFlowId);
      if (!flow) throw new Error(`insertBefore: incomingFlowId "${op.incomingFlowId}" was not found.`);
      if (flow.targetRef !== op.targetId) {
        throw new Error(`insertBefore: incomingFlowId "${op.incomingFlowId}" has targetRef "${flow.targetRef}", expected "${op.targetId}".`);
      }
      const oldSource = flow.sourceRef;
      const srcShape = oldSource ? findShapeInfo(api, state, oldSource, diagramKey) : null;
      const x = op.x ?? (srcShape && tgtShape
        ? Math.round((srcShape.bounds.x + srcShape.bounds.width + tgtShape.bounds.x) / 2 - 50)
        : (tgtShape ? Math.max(40, Math.round(tgtShape.bounds.x - 150)) : 160));
      const y = op.y ?? (tgtShape ? Math.round(tgtShape.bounds.y) : 160);

      applyCommandBatch(editor, [
        {
          type: 'create',
          id: op.id,
          parent,
          elementType: op.elementType,
          ...(op.name !== undefined ? { name: op.name } : {}),
          x,
          y,
          ...(laneId ? { laneId } : {}),
        },
        { type: 'reconnect', id: op.incomingFlowId, source: oldSource, target: op.id },
        {
          type: 'connect',
          id: op.flowId ?? `Flow_${op.id}_to_${op.targetId}`,
          source: op.id,
          target: op.targetId,
        },
      ], { diagramId, diagramKey });
      return;
    }

    const x = op.x ?? (tgtShape ? Math.max(40, Math.round(tgtShape.bounds.x - 160)) : 160);
    const y = op.y ?? (tgtShape ? Math.round(tgtShape.bounds.y) : 160);
    applyCommandBatch(editor, [
      {
        type: 'create',
        id: op.id,
        parent,
        elementType: op.elementType,
        ...(op.name !== undefined ? { name: op.name } : {}),
        x,
        y,
        ...(laneId ? { laneId } : {}),
      },
      { type: 'connect', id: op.flowId ?? `Flow_${op.id}_to_${op.targetId}`, source: op.id, target: op.targetId },
    ], { diagramId, diagramKey });
    return;
  }

  if (op.type === 'assignToLane') {
    const shapeInfo = findShapeInfo(api, state, op.id, op.diagramKey ?? diagramKey);
    if (!shapeInfo) throw new Error(`assignToLane: could not locate DI shape for element "${op.id}".`);
    const laneInfo = findShapeInfo(api, state, op.laneId, shapeInfo.diagramKey);
    const targetPoint = {
      x: op.x ?? Math.round(shapeInfo.bounds.x),
      y: op.y ?? (laneInfo
        ? Math.round(laneInfo.bounds.y + Math.max(20, (laneInfo.bounds.height - shapeInfo.bounds.height) / 2))
        : Math.round(shapeInfo.bounds.y)),
    };
    editor.moveTaskToLane({ diagramKey: shapeInfo.diagramKey, diKey: shapeInfo.diKey }, op.laneId, targetPoint);
    return;
  }

  if (op.type === 'createBranch') {
    const gwCtx = findElementContext(state, op.gatewayId);
    if (!gwCtx) throw new Error(`createBranch: gateway "${op.gatewayId}" was not found.`);
    const gwShape = findShapeInfo(api, state, op.gatewayId, diagramKey);
    const batch = [];
    for (let i = 0; i < op.branches.length; i += 1) {
      const branch = op.branches[i];
      const flowId = branch.flowId ?? `Flow_${op.gatewayId}_${branch.targetId ?? branch.id}`;
      if (branch.targetId) {
        batch.push({ type: 'connect', id: flowId, source: op.gatewayId, target: branch.targetId });
      } else {
        const parent = branch.parent ?? gwCtx.parentId;
        const laneId = branch.laneId ?? gwCtx.laneId;
        const bx = branch.x ?? (gwShape ? Math.round(gwShape.bounds.x + 140) : 420);
        const by = branch.y ?? (gwShape ? Math.round(gwShape.bounds.y + (i - (op.branches.length - 1) / 2) * 120) : 140 + i * 120);
        batch.push({
          type: 'create',
          id: branch.id,
          parent,
          elementType: branch.elementType,
          ...(branch.name !== undefined ? { name: branch.name } : {}),
          x: bx,
          y: by,
          ...(laneId ? { laneId } : {}),
        });
        batch.push({ type: 'connect', id: flowId, source: op.gatewayId, target: branch.id });
      }
      if (branch.flowName !== undefined) batch.push({ type: 'setName', id: flowId, name: branch.flowName });
      if (branch.condition !== undefined) batch.push({ type: 'setProperty', id: flowId, property: 'conditionExpression', value: branch.condition });
      if (branch.isDefault) batch.push({ type: 'setGatewayDefault', id: op.gatewayId, flowId });
    }
    applyCommandBatch(editor, batch, { diagramId, diagramKey });
    return;
  }

  if (op.type === 'createSubprocess') {
    const batch = [{
      type: 'create',
      id: op.id,
      parent: op.parent,
      elementType: 'SubProcess',
      ...(op.name !== undefined ? { name: op.name } : {}),
      x: op.x ?? 200,
      y: op.y ?? 120,
      ...(op.laneId ? { laneId: op.laneId } : {}),
    }];
    if (op.width !== undefined && op.height !== undefined) {
      batch.push({ type: 'resize', id: op.id, width: op.width, height: op.height });
    }
    applyCommandBatch(editor, batch, { diagramId, diagramKey });

    if (Array.isArray(op.children) && op.children.length > 0) {
      const normalizedChildren = op.children.map((child) => (
        child && typeof child === 'object' && child.parent === undefined
          && ['create', 'createSubprocess', 'createFromPalette', 'createDataObjectReference', 'createDataStoreReference'].includes(child.type)
          ? { ...child, parent: op.id }
          : child
      ));
      executeOperations(editor, normalizedChildren, ctx);
    }
    return;
  }

  if (op.type === 'createFromPalette') {
    const item = palette.find((p) => p && p.id === op.paletteId);
    if (!item) throw new Error(`createFromPalette: palette item "${op.paletteId}" was not found in host palette.`);
    const elementType = item.bpmnType ?? 'Task';
    const name = op.name ?? item.label ?? item.id;
    const batch = [];
    if (op.connectFrom) {
      const flowId = op.flowId ?? `Flow_${op.connectFrom}_to_${op.id}`;
      if (op.x !== undefined && op.y !== undefined) {
        batch.push({ type: 'append', id: op.id, flowId, source: op.connectFrom, elementType, name, x: op.x, y: op.y });
      } else {
        batch.push({ type: 'appendAuto', id: op.id, flowId, source: op.connectFrom, elementType, name });
      }
    } else {
      batch.push({
        type: 'create',
        id: op.id,
        parent: op.parent,
        elementType,
        name,
        x: op.x ?? 240,
        y: op.y ?? 140,
        ...(op.laneId ? { laneId: op.laneId } : {}),
      });
    }

    const mergedProps = { ...(item.defaultProperties ?? {}), ...(op.properties ?? {}) };
    const extensions = Array.isArray(item.extensions) ? item.extensions : [];
    for (const ext of extensions) {
      if (!ext?.namespace || !ext?.element) continue;
      const attrs = {};
      for (const [k, v] of Object.entries(ext.attributes ?? {})) attrs[k] = String(v);
      if (ext.mergeProperties !== false) {
        for (const [k, v] of Object.entries(mergedProps)) attrs[k] = String(v);
      }
      batch.push({
        type: 'setExtensionElement',
        id: op.id,
        namespace: ext.namespace,
        element: ext.element,
        ...(ext.prefix ? { prefix: ext.prefix } : {}),
        attributes: attrs,
      });
    }

    if (extensions.length === 0 && item.extensionNamespace) {
      const attrs = { paletteId: item.id };
      for (const [k, v] of Object.entries(mergedProps)) attrs[k] = String(v);
      batch.push({
        type: 'setExtensionElement',
        id: op.id,
        namespace: item.extensionNamespace,
        element: item.extensionElement ?? 'paletteItem',
        ...(item.extensionPrefix ? { prefix: item.extensionPrefix } : {}),
        attributes: attrs,
      });
    }

    applyCommandBatch(editor, batch, { diagramId, diagramKey });
    return;
  }

  throw new RangeError(`Unsupported helper operation "${op.type}".`);
}

export function executeOperations(editor, operations, options = {}) {
  const { diagramId = undefined, diagramKey = undefined, palette = [], api = undefined } = options;
  let commandBatch = [];
  let commandCount = 0;
  let editorMethodCount = 0;
  let helperCount = 0;

  const flushCommands = () => {
    if (commandBatch.length === 0) return;
    applyCommandBatch(editor, commandBatch, { diagramId, diagramKey });
    commandBatch = [];
  };

  for (const op of operations) {
    const { kind } = classifyOperation(op);
    if (kind === 'command') {
      commandBatch.push(op);
      commandCount += 1;
    } else if (kind === 'editorMethod') {
      flushCommands();
      editorMethodCount += 1;
      if (op.type === 'editor.moveSelection') {
        editor.moveSelection(op.moves, op.diagramKey, op.delta);
      } else if (op.type === 'editor.moveTaskGrowingSubprocess') {
        editor.moveTaskGrowingSubprocess(op.address, op.point);
      } else if (op.type === 'editor.moveTaskToLane') {
        editor.moveTaskToLane(op.address, op.laneId, op.point);
      } else if (op.type === 'editor.arrangeSelection') {
        editor.arrangeSelection(op.diKeys, op.diagramKey, op.mode);
      } else {
        throw new RangeError(`Unsupported editor method operation "${op.type}".`);
      }
    } else if (kind === 'helper') {
      flushCommands();
      helperCount += 1;
      executeHelperOperation(editor, op, { diagramId, diagramKey, palette, api });
    } else {
      throw new RangeError(`Unsupported operation "${op?.type ?? ''}".`);
    }
  }

  flushCommands();
  return {
    state: editor.state(),
    applied: {
      total: commandCount + editorMethodCount + helperCount,
      commands: commandCount,
      editorMethods: editorMethodCount,
      ...(helperCount > 0 ? { helpers: helperCount } : {}),
    },
  };
}

export function getOperationsSchema({ kind = 'all', name = undefined, includeHelpers = false } = {}) {
  let ops;
  if (kind === 'command') ops = COMMAND_OPERATIONS;
  else if (kind === 'editorMethod') ops = EDITOR_METHOD_OPERATIONS;
  else if (kind === 'helper') ops = HELPER_OPERATIONS;
  else if (kind === 'all') ops = includeHelpers ? ALL_SHARED_OPERATIONS : ALL_CLI_OPERATIONS;
  else {
    throw new RangeError(`Unsupported operation kind "${kind}". Expected "all", "command", "editorMethod", or "helper".`);
  }

  if (name !== undefined) ops = ops.filter((op) => op.type === name);

  const counts = {
    total: ops.length,
    command: ops.filter((op) => op.kind === 'command').length,
    editorMethod: ops.filter((op) => op.kind === 'editorMethod').length,
  };
  if (includeHelpers || kind === 'helper') {
    counts.helper = ops.filter((op) => op.kind === 'helper').length;
  }

  return {
    schemaVersion: '1.0',
    format: 'CliOperation',
    distinction: {
      command: 'Standard BPMN Editor Command[] items executed via Editor.applyBatch().',
      editorMethod: 'Extended Editor-specific methods executed via dedicated Editor.* calls (prefixed with "editor.").',
      ...(includeHelpers || kind === 'helper'
        ? { helper: 'High-level semantic helper operations expanded deterministically onto standard Editor commands/methods.' }
        : {}),
    },
    counts,
    operations: ops.map(({ method: _method, ...publicDef }) => publicDef),
    jsonSchema: {
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      title: 'BpmnCliOperationList',
      type: 'array',
      items: {
        oneOf: ops.map((op) => op.schema),
      },
    },
  };
}
