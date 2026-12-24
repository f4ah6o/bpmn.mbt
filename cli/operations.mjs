/**
 * Explicit CliOperation definitions separating standard Editor Command[]
 * (from bindings/api.d.mts) from Editor-specific methods.
 *
 * Used by both `bpmn schema commands` and `bpmn apply`.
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

export const ALL_CLI_OPERATIONS = [...COMMAND_OPERATIONS, ...EDITOR_METHOD_OPERATIONS];

const COMMAND_MAP = new Map(COMMAND_OPERATIONS.map((op) => [op.type, op]));
const EDITOR_METHOD_MAP = new Map(EDITOR_METHOD_OPERATIONS.map((op) => [op.type, op]));

export function classifyOperation(op) {
  if (!op || typeof op !== 'object' || Array.isArray(op) || typeof op.type !== 'string') {
    return { kind: 'invalid', def: null };
  }
  if (COMMAND_MAP.has(op.type)) {
    return { kind: 'command', def: COMMAND_MAP.get(op.type) };
  }
  if (EDITOR_METHOD_MAP.has(op.type)) {
    return { kind: 'editorMethod', def: EDITOR_METHOD_MAP.get(op.type) };
  }
  return { kind: 'unknown', def: null };
}

export function validateCliOperations(operations) {
  const diagnostics = [];
  if (!Array.isArray(operations)) {
    return [{
      code: 'invalid-operations-payload',
      severity: 'error',
      message: 'Operations payload must be a JSON array of CliOperation objects (or { "operations": [...] }).',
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
    if (kind === 'unknown') {
      diagnostics.push({
        code: 'unknown-operation',
        severity: 'error',
        message: `Operation at index ${i} has unknown type "${op.type}". Run "bpmn schema commands" to inspect supported CliOperation types.`,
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
  }
  return diagnostics;
}

/**
 * Execute CliOperation[] on a temporary Editor instance.
 * Batches contiguous standard Command[] operations via Editor.applyBatch*
 * and dispatches Editor-specific methods explicitly.
 */
export function executeCliOperations(editor, operations, { diagramId = undefined, diagramKey = undefined } = {}) {
  let commandBatch = [];
  let commandCount = 0;
  let editorMethodCount = 0;

  const flushCommands = () => {
    if (commandBatch.length === 0) return;
    if (diagramKey !== undefined) {
      editor.applyBatchOnDiagram(commandBatch, diagramKey);
    } else {
      editor.applyBatch(commandBatch, diagramId);
    }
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
    } else {
      throw new RangeError(`Unsupported operation "${op?.type ?? ''}".`);
    }
  }

  flushCommands();
  return {
    state: editor.state(),
    applied: {
      total: commandCount + editorMethodCount,
      commands: commandCount,
      editorMethods: editorMethodCount,
    },
  };
}

export function getCliOperationsSchema({ kind = 'all', name = undefined } = {}) {
  let ops = ALL_CLI_OPERATIONS;
  if (kind === 'command') ops = COMMAND_OPERATIONS;
  else if (kind === 'editorMethod') ops = EDITOR_METHOD_OPERATIONS;
  else if (kind !== 'all') {
    throw new RangeError(`Unsupported operation kind "${kind}". Expected "all", "command", or "editorMethod".`);
  }

  if (name !== undefined) {
    ops = ops.filter((op) => op.type === name);
  }

  return {
    schemaVersion: '1.0',
    format: 'CliOperation',
    distinction: {
      command: 'Standard BPMN Editor Command[] items executed via Editor.applyBatch().',
      editorMethod: 'Extended Editor-specific methods executed via dedicated Editor.* calls (prefixed with "editor.").',
    },
    counts: {
      total: ops.length,
      command: ops.filter((op) => op.kind === 'command').length,
      editorMethod: ops.filter((op) => op.kind === 'editorMethod').length,
    },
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
