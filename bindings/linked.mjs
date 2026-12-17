// Loaded only for explicit catalog validation. Document identity is part of
// every endpoint: unrelated definitions may use identical local IDs.
import { validateImportGraph } from './imports.mjs';

const MODEL = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const XSD = 'http://www.w3.org/2001/XMLSchema';

function indexModel(source, document) {
  const nodes = [], byId = new Map();
  for (const [index, element] of document.model.elements.entries()) {
    const parent = nodes[element.parent];
    if (element.uri !== MODEL || (index && !parent) ||
        ['extensionElements', 'documentation'].includes(element.tag.split(':').pop())) continue;
    const node = {
      source, parent, id: element.id, kind: element.type_name.slice(5),
      children: [], links: [], attributes: new Map(),
    };
    nodes[index] = node;
    if (node.id) byId.set(node.id, node);
    if (parent) parent.children.push(node);
    for (const a of element.attributes) if (!a.uri) node.attributes.set(a.name, a.value);
  }
  return { source, document, nodes, byId };
}

const children = (node, kind) => node?.children.filter(child => child.kind === kind) ?? [];
const child = (node, kind) => node?.children.find(child => child.kind === kind);
const link = (node, property) => node?.links.find(r => r.property === property);
const target = (node, property) => link(node, property)?.endpoint;
const flag = (node, name) => ['true', '1'].includes(node?.attributes.get(name));
function ancestor(node, kind) {
  for (let p = node?.parent; p; p = p.parent) if (p.kind === kind) return p;
}

function issue(node, other, code, message, severity = 'error') {
  return {
    code, message, severity, location: node.source.location, namespace: node.source.namespace,
    element_id: node.id ?? '', targetLocation: other.source.location, targetId: other.id ?? '',
  };
}

// Compare demonstrable conflicts only. Two custom names may be aliases.
function incompatible(a, b) {
  if (!a || !b || a === b) return false;
  if (flag(a, 'isCollection') !== flag(b, 'isCollection')) return true;
  const A = a.attributes.get('itemKind'), B = b.attributes.get('itemKind');
  if (A && B && A !== B) return true;
  const left = link(a, 'structureRef'), right = link(b, 'structureRef');
  return left?.uri === XSD && right?.uri === XSD && left.name !== right.name;
}

// Sets refer to ports by local ID. Compare their positions within each
// group so that an imported process can use independent IDs.
function signature(set) {
  const members = [];
  for (const { property, endpoint } of set.links) {
    if (!endpoint || endpoint.parent !== set.parent) return;
    const position = children(set.parent, endpoint.kind).indexOf(endpoint);
    members.push([property, endpoint.kind, position]);
  }
  return JSON.stringify(members.sort());
}

function checkCall(task, diagnostics) {
  const called = target(task, 'calledElement');
  const declaration = child(called, 'InputOutputSpecification');
  if (!declaration) return;
  const binding = child(task, 'InputOutputSpecification');
  for (const kind of ['DataInput', 'DataOutput', 'InputSet', 'OutputSet']) {
    const actual = children(binding, kind), required = children(declaration, kind);
    if (actual.length !== required.length) {
      if (called.source !== task.source) diagnostics.push(issue(task, called, 'call-io',
        'The ' + kind + ' count must match the called element'));
      return;
    }
    for (const [i, port] of actual.entries()) {
      const expected = required[i];
      if (kind.endsWith('Set')) {
        if (called.source === task.source) continue;
        const a = signature(port), b = signature(expected);
        if (a !== undefined && b !== undefined && a !== b) {
          diagnostics.push(issue(task, called, 'call-set', 'Call sets must reference corresponding ports'));
          return;
        }
        continue;
      }
      const a = target(port, 'itemSubjectRef'), b = target(expected, 'itemSubjectRef');
      if (called.source === task.source && (!a || a.source === task.source) && (!b || b.source === task.source)) continue;
      if (flag(port, 'isCollection') !== flag(expected, 'isCollection') || incompatible(a, b)) {
        diagnostics.push(issue(task, called, 'call-io', 'The data item must match the called element',
          flag(ancestor(task, 'Process'), 'isExecutable') ? 'error' : 'warning'));
        return;
      }
    }
  }
}

function checkTask(task, diagnostics) {
  const service = task.kind === 'ServiceTask';
  const operation = target(task, 'operationRef');
  const explicit = target(task, 'messageRef');
  if (service ? !operation : !explicit) return;
  const io = child(task, 'InputOutputSpecification');
  const custom = service && ![undefined, '', '##WebService', '##webService', '##unspecified']
    .includes(task.attributes.get('implementation'));
  for (const input of [true, false]) {
    if (!service && input !== (task.kind === 'SendTask')) continue;
    const message = service ? target(operation, input ? 'inMessageRef' : 'outMessageRef') : explicit;
    if (!message) continue;
    const items = children(io, input ? 'DataInput' : 'DataOutput');
    const sets = children(io, input ? 'InputSet' : 'OutputSet');
    const actual = target(items[0], 'itemSubjectRef'), expected = target(message, 'itemRef');
    const foreign = [operation, message, actual, expected].find(n => n && n.source !== task.source);
    if (!foreign) continue;
    if (service && operation.source !== task.source &&
        (items.length !== 1 || sets.length > 1 || (input && !sets.length))) {
      diagnostics.push(issue(task, operation, 'task-message-io',
        'The service task requires one ' + (input ? 'input' : 'output') + ' for this operation',
        custom ? 'warning' : 'error'));
    } else if (items.length && expected &&
        (!items[0].attributes.has('itemSubjectRef') || incompatible(actual, expected))) {
      diagnostics.push(issue(task, foreign, 'task-message-type',
        'The task data item must have the message item type', custom ? 'warning' : 'error'));
    }
  }
}

function triggers(event) {
  return [
    ...event.children.filter(n => n.kind.endsWith('EventDefinition')),
    ...event.links.filter(r => r.property === 'eventDefinitionRef' && r.endpoint).map(r => r.endpoint),
  ];
}

function checkEvent(event, diagnostics) {
  const defs = triggers(event);
  const throwing = ['EndEvent', 'IntermediateThrowEvent', 'ImplicitThrowEvent'].includes(event.kind);
  const ports = children(event, throwing ? 'DataInput' : 'DataOutput');
  const executable = flag(ancestor(event, 'Process'), 'isExecutable');
  const start = event.kind === 'StartEvent', boundary = event.kind === 'BoundaryEvent';
  const triggered = start && flag(event.parent, 'triggeredByEvent');
  for (const [index, def] of defs.entries()) {
    if (event.source !== def.source) {
      const invalid = {
        TerminateEventDefinition: event.kind !== 'EndEvent',
        CancelEventDefinition: !boundary && event.kind !== 'EndEvent',
        LinkEventDefinition: !['IntermediateCatchEvent', 'IntermediateThrowEvent'].includes(event.kind),
        TimerEventDefinition: throwing,
        ConditionalEventDefinition: throwing,
        ErrorEventDefinition: !boundary && event.kind !== 'EndEvent' && !triggered,
        EscalationEventDefinition: !boundary && !throwing && !triggered,
        CompensateEventDefinition: !boundary && !throwing && !triggered,
      };
      if (invalid[def.kind]) diagnostics.push(issue(event, def, 'event-trigger',
        'The imported event definition is not permitted in this context'));
      if (def.kind === 'CancelEventDefinition' &&
          (boundary ? target(event, 'attachedToRef') : event.parent)?.kind !== 'Transaction') {
        diagnostics.push(issue(event, def, 'cancel-scope', 'Cancellation requires a transaction'));
      }
      if (boundary && ['ErrorEventDefinition', 'CancelEventDefinition'].includes(def.kind) &&
          ['false', '0'].includes(event.attributes.get('cancelActivity'))) {
        diagnostics.push(issue(event, def, 'boundary-interrupting', 'Cancel and error boundaries must interrupt'));
      }
      if (start && def.kind === 'ErrorEventDefinition' && ['false', '0'].includes(event.attributes.get('isInterrupting'))) {
        diagnostics.push(issue(event, def, 'error-start-interrupting', 'An error start must interrupt'));
      }
      if (defs.length === 1 && flag(event, 'parallelMultiple')) {
        diagnostics.push(issue(event, def, 'parallel-multiple', 'A parallel multiple event requires multiple triggers'));
      }
    }
    const key = {
      MessageEventDefinition: 'messageRef', SignalEventDefinition: 'signalRef',
      ErrorEventDefinition: 'errorRef', EscalationEventDefinition: 'escalationRef',
    }[def.kind];
    if (!key) continue;
    const payload = target(def, key);
    const expected = target(payload, key === 'messageRef' ? 'itemRef' : 'structureRef');
    const actual = target(ports[index], 'itemSubjectRef');
    const other = [def, payload, expected, actual].find(n => n && n.source !== event.source);
    if (!other) continue;
    const field = { errorRef: 'errorCode', escalationRef: 'escalationCode' }[key];
    if (field && throwing && executable && !payload?.attributes.get(field)?.trim()) {
      diagnostics.push(issue(event, other, 'throw-code', 'An executable throw requires ' + field));
    }
    if (!expected) continue;
    if (defs.length > 1 && defs.length !== ports.length) {
      diagnostics.push(issue(event, other, 'event-port-count', 'Expected one data port per trigger'));
      return;
    }
    if (ports[index] && (!ports[index].attributes.has('itemSubjectRef') || incompatible(actual, expected))) {
      diagnostics.push(issue(ports[index], other, 'event-port-type', 'The port must match the event payload'));
    }
  }
}

function messages(endpoint) {
  const declarations = ['SendTask', 'ReceiveTask'].includes(endpoint.kind) ? [endpoint] :
    triggers(endpoint).filter(n => n.kind === 'MessageEventDefinition');
  const values = declarations.map(n => target(n, 'messageRef'));
  return values.includes(undefined) ? [] : values;
}

function checkFlow(flow, diagnostics, implicit) {
  const from = target(flow, 'sourceRef'), to = target(flow, 'targetRef');
  if (!from || !to) return;
  const message = target(flow, 'messageRef');
  const pools = children(flow.parent, 'Participant');
  const external = [from, to].find(n => n.source !== flow.source);
  const sent = messages(from), received = messages(to);
  const foreign = external ?? [message, ...sent, ...received].find(n => n && n.source !== flow.source);
  const mismatch = message
    ? [sent, received].some(list => list.length && !list.includes(message))
    : !flow.attributes.has('messageRef') && sent.length && received.length && !sent.some(m => received.includes(m));
  if (foreign && mismatch) diagnostics.push(issue(flow, foreign, 'message-flow-contract',
    'The sender, message flow and receiver have no common message'));
  if (!external) return;
  const owners = [];
  for (const [index, endpoint] of [from, to].entries()) {
    const event = endpoint.kind.endsWith('Event');
    const process = ancestor(endpoint, 'Process');
    const matches = pools.filter(p => p === endpoint || (process && target(p, 'processRef') === process));
    if (!matches.length) {
      if (!process || (implicit.has(flow.parent) && implicit.get(flow.parent) !== process)) {
        diagnostics.push(issue(flow, external, 'message-participant',
          'Message endpoints must belong to participants or one internal process'));
      } else implicit.set(flow.parent, process);
    }
    owners.push(matches.length === 1 ? matches[0] : matches.length ? undefined : process);
    const invalid = index === 0 ? ['ReceiveTask', 'StartEvent', 'IntermediateCatchEvent', 'BoundaryEvent']
      : ['SendTask', 'IntermediateThrowEvent', 'ImplicitThrowEvent', 'EndEvent'];
    if (invalid.includes(endpoint.kind) || (event && !triggers(endpoint).some(n => n.kind === 'MessageEventDefinition'))) {
      diagnostics.push(issue(flow, external, 'message-endpoint', 'Invalid direction or trigger for a message flow'));
    }
  }
  if (owners[0] && owners[0] === owners[1]) diagnostics.push(issue(flow, external, 'message-same-participant',
    'A message flow cannot connect a participant to itself'));
}

function checkMapping(node, diagnostics) {
  const inner = node.links.find(r => r.property.startsWith('inner'))?.endpoint;
  const outer = node.links.find(r => r.property.startsWith('outer'))?.endpoint;
  if (!inner || !outer || (inner.source === node.source && outer.source === node.source)) return;
  const parent = node.parent;
  const call = ['CallConversation', 'CallChoreography'].includes(parent.kind);
  const foreign = inner.source === node.source ? outer : inner;
  if (call) {
    const called = target(parent, parent.kind === 'CallConversation' ? 'calledCollaborationRef' : 'calledChoreographyRef');
    if (called && (inner.parent !== called || outer.parent !== parent.parent)) {
      diagnostics.push(issue(node, foreign, 'participant-mapping',
        'Participant mapping must use the calling and called collaborations'));
    }
  } else if (outer.parent !== parent || (inner.parent?.kind.endsWith('Choreography') &&
      !parent.links.some(r => r.property === 'choreographyRef' && r.endpoint === inner.parent))) {
    diagnostics.push(issue(node, foreign, 'collaboration-mapping',
      'The mapping must connect this collaboration to the referenced model'));
  }
}

function checkLinks(model, diagnostics) {
  const implicit = new Map();
  for (const node of model.nodes) {
    if (!node) continue;
    if (node.kind === 'CallActivity') checkCall(node, diagnostics);
    if (['SendTask', 'ReceiveTask', 'ServiceTask'].includes(node.kind)) checkTask(node, diagnostics);
    if (node.kind.endsWith('Event')) checkEvent(node, diagnostics);
    if (node.kind === 'MessageFlow') checkFlow(node, diagnostics, implicit);
    if (['ParticipantAssociation', 'ConversationAssociation', 'MessageFlowAssociation'].includes(node.kind)) {
      checkMapping(node, diagnostics);
    }
    if (node.kind === 'InputOutputBinding') {
      const operation = target(node, 'operationRef');
      if (operation && operation.source !== node.source && !node.parent.links.some(r =>
        r.property === 'supportedInterfaceRef' && r.endpoint === operation.parent)) {
        diagnostics.push(issue(node, operation, 'binding-interface', 'Operation must belong to a supported interface'));
      }
    }
    if (node.kind === 'CorrelationPropertyBinding') {
      const property = target(node, 'correlationPropertyRef'), key = target(node.parent, 'correlationKeyRef');
      if (key && property && (key.source !== node.source || property.source !== node.source) &&
          !key.links.some(r => r.property === 'correlationPropertyRef' && r.endpoint === property)) {
        diagnostics.push(issue(node, key, 'correlation-binding', 'The property must belong to the subscription key'));
      }
    }
    if (node.kind === 'ResourceParameterBinding') {
      const parameter = target(node, 'parameterRef'), resource = target(node.parent, 'resourceRef');
      if (resource && parameter && parameter.parent !== resource &&
          (resource.source !== node.source || parameter.source !== node.source)) {
        diagnostics.push(issue(node, parameter, 'resource-binding', 'Parameter must belong to the selected resource'));
      }
    }
    for (const { property, endpoint } of node.links) {
      if (!endpoint || node.source === endpoint.source) continue;
      if (['InputSet', 'OutputSet'].includes(node.kind)) {
        diagnostics.push(issue(node, endpoint, 'io-set', 'A set must reference ports in the same specification'));
      }
      if (property === 'dataObjectRef') {
        diagnostics.push(issue(node, endpoint, 'data-scope', 'A data object must be in the enclosing scope'));
      }
      if (property === 'choreographyRef' && flag(node, 'isClosed') !== flag(endpoint, 'isClosed')) {
        diagnostics.push(issue(node, endpoint, 'collaboration-closed',
          'A collaboration and its referenced choreography must agree on isClosed'));
      }
      if (property === 'calledCollaborationRef' && endpoint.kind.endsWith('Choreography')) {
        diagnostics.push(issue(node, endpoint, 'collaboration-reference', 'A call conversation requires a collaboration'));
      }
    }
  }
}

function locallyUnavailable(d, model) {
  if (d.code === 'unresolved-reference') {
    return model.source.resolved.has(JSON.stringify([d.element_id ?? '', d.message]));
  }
  if (['event-definition-external', 'process-reference-external'].includes(d.code)) {
    const related = model.source.references.filter(r => r.owner === (d.element_id ?? '') &&
      d.message === 'The external target for ' + r.property + ' is unavailable');
    return related.length > 0 && related.every(r => r.target);
  }
  // Replace only the missing-endpoint diagnostic that now has two linked
  // endpoints. Leave unrelated native semantic failures intact.
  if (d.code === 'message-endpoint' && d.element_id &&
      d.message === 'Message flow endpoints must resolve to interaction nodes') {
    const flow = model.byId.get(d.element_id);
    const a = target(flow, 'sourceRef'), b = target(flow, 'targetRef');
    return a && b && (a.source !== model.source || b.source !== model.source);
  }
  return false;
}

export async function validateLinked(api, root, options, validateSchema, collect) {
  const graph = validateImportGraph(root, options.imports, options);
  const diagnostics = [...graph.diagnostics];
  if (graph.models.some(model => model.imports.some(entry => entry.target && entry.target.type !== MODEL))) {
    const { compileSchemas } = await import('./schema-compile.mjs');
    diagnostics.push(...await compileSchemas(graph.models));
  }
  const models = new Map();
  for (const [index, source] of graph.models.entries()) {
    const { location, namespace } = source;
    if (index) {
      const schema = await validateSchema(source);
      if (!schema.valid) {
        for (const error of schema.errors) diagnostics.push({
          ...error, location, namespace, code: 'import-schema', severity: 'error',
          message: location + ' ' + error.message,
        });
        continue;
      }
    }
    const document = index ? api.parse(source.xml, source.extensions) : root;
    collect?.(source, document);
    if (options.vendors) {
      const { validateVendors } = await import('./vendors.mjs');
      diagnostics.push(...validateVendors(document, options.vendors, location));
    }
    models.set(source, indexModel(source, document));
  }
  for (const model of models.values()) {
    for (const ref of model.source.references) {
      const owner = model.nodes[ref.ownerIndex];
      const endpoint = models.get(ref.target)?.byId.get(ref.name);
      if (owner) owner.links.push({ ...ref, endpoint });
    }
  }
  for (const model of models.values()) {
    const { document, source } = model;
    const checks = [...document.diagnostics, ...api.validateSemantics(document), ...api.validateDiagram(document)];
    if (options.appearance) checks.push(...api.validateAppearance(document));
    for (const d of checks) {
      if (!locallyUnavailable(d, model)) diagnostics.push({ ...d, location: source.location, namespace: source.namespace });
    }
    checkLinks(model, diagnostics);
  }
  return diagnostics;
}
