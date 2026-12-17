// Opt-in structural profiles only. Never execute expressions, instantiate a
// listener, contact a service, or infer a namespace from a familiar prefix.
const MODEL = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const standard = new Set([MODEL, 'http://www.omg.org/spec/BPMN/20100524/DI',
  'http://www.omg.org/spec/DD/20100524/DI', 'http://www.omg.org/spec/DD/20100524/DC']);
const infrastructure = new Set(['http://www.w3.org/XML/1998/namespace', 'http://www.w3.org/2001/XMLSchema-instance',
  'http://www.w3.org/2000/xmlns/']);
const camunda = 'http://camunda.org/schema/1.0/bpmn';
const zeebe = 'http://camunda.org/schema/zeebe/1.0';
const flowable = 'http://flowable.org/bpmn';
const activiti = 'http://activiti.org/bpmn';
const fields = (names, type = 'nonempty') => Object.fromEntries(names.split(' ').map(name => [name, type]));
const listener = {
  attributes: fields('class delegateExpression expression event type id'),
  implementation: true,
};
// Listener and field constraints follow the Camunda 7.24 extension reference.
// Other Java engines share the implementation alternatives, with different
// task event names. Zeebe jobs allow a FEEL expression in place of retries.
const common = {
  attributes: {
    ...fields('async exclusive', 'boolean'),
    ...fields('class delegateExpression expression assignee candidateUsers candidateGroups formKey'),
  },
  elements: {
    executionListener: listener,
    taskListener: { ...listener, owners: ['userTask'], required: ['event'] },
    field: { required: ['name'], attributes: fields('stringValue expression', 'string') },
    string: { parents: ['field'], text: 'string' },
    expression: { parents: ['field'], text: 'nonempty' },
    formProperty: { required: ['id'], attributes: fields('name type variable expression default datePattern required readable writable') },
    failedJobRetryTimeCycle: { text: 'nonempty' },
  },
};
const java = {
  ...common,
  attributes: {
    ...common.attributes,
    ...fields('asyncBefore asyncAfter', 'boolean'),
    ...fields('type topic jobPriority taskPriority historyTimeToLive resultVariable decisionRef'),
  },
  elements: {
    ...common.elements,
    taskListener: { ...common.elements.taskListener, attributes: {
      ...listener.attributes, event: ['create', 'assignment', 'update', 'complete', 'delete', 'timeout'],
    } },
    field: { ...common.elements.field, fieldBinding: true },
    properties: {},
    property: { parents: ['properties'], attributes: fields('id name value', 'string') },
    inputOutput: {},
    inputParameter: { parents: ['inputOutput'], required: ['name'] },
    outputParameter: { parents: ['inputOutput'], required: ['name'] },
    connector: { children: { connectorId: { min: 1, max: 1 }, inputOutput: { max: 1 } } },
    list: { parents: ['inputParameter', 'outputParameter', 'entry', 'list'] },
    map: { parents: ['inputParameter', 'outputParameter', 'entry', 'list'] },
    entry: { parents: ['map'], required: ['key'] },
    value: { parents: ['list', 'formField'], attributes: fields('id name', 'string') },
    connectorId: { parents: ['connector'], text: 'nonempty' },
    script: { required: ['scriptFormat'], attributes: fields('resource') },
    formData: {},
    formField: { parents: ['formData'], required: ['id', 'type'], attributes: fields('label defaultValue') },
  },
};
const job = { required: ['type'], attributes: { retries: 'retries' } };
const mapping = { parents: ['ioMapping'], required: ['source', 'target'] };
const binding = { bindingType: ['latest', 'deployment', 'versionTag'], versionTag: 'nonempty' };
const bindingRules = [{ attribute: 'bindingType', equals: 'versionTag', required: ['versionTag'] }];
const profiles = new Map([
  [camunda, java], [flowable, common], [activiti, common],
  [zeebe, { elements: {
    taskDefinition: job,
    ioMapping: {}, input: mapping, output: mapping,
    taskHeaders: {}, header: { parents: ['taskHeaders'], required: ['key'], attributes: { value: 'string' } },
    properties: {}, property: { parents: ['properties'], required: ['name'], attributes: { value: 'string' } },
    executionListeners: { children: { executionListener: { uniqueBy: ['type', 'eventType'] } } },
    executionListener: { parents: ['executionListeners'], required: ['type', 'eventType'],
      attributes: { ...job.attributes, eventType: ['beforeAll', 'start', 'end', 'cancel'] } },
    taskListeners: {},
    taskListener: { parents: ['taskListeners'], required: ['type', 'eventType'], attributes: job.attributes },
    assignmentDefinition: { attributes: fields('assignee candidateUsers candidateGroups') },
    formDefinition: { oneOf: ['formId', 'formKey', 'externalReference'], attributes: binding, when: bindingRules },
    calledElement: { when: bindingRules, owners: ['callActivity'], required: ['processId'], attributes: {
      ...fields('propagateAllChildVariables propagateAllParentVariables', 'boolean'), ...binding,
    } },
    calledDecision: { required: ['decisionId', 'resultVariable'], attributes: binding, when: bindingRules },
    subscription: { attributes: fields('correlationKey') },
    script: { required: ['expression', 'resultVariable'] },
  } }],
]);

function accepts(rule, text) {
  if (Array.isArray(rule)) return rule.includes(text);
  const value = text.trim();
  switch (rule) {
    case 'string': return true;
    case 'nonempty': return !!value;
    case 'boolean': return ['true', 'false', '1', '0'].includes(value);
    case 'integer': return /^[+-]?\d+$/.test(value);
    case 'nonNegativeInteger': return /^(?:\+?\d+|-0+)$/.test(value);
    case 'positiveInteger': return /^\+?0*[1-9]\d*$/.test(value);
    case 'retries': return /^\+?\d+$/.test(value) || (value.startsWith('=') && !!value.slice(1).trim());
    default: throw new TypeError('Unsupported vendor declaration type');
  }
}

function own(record, key) {
  return record && Object.hasOwn(record, key) ? record[key] : undefined;
}

function checkListener(node, owner, attrs, report) {
  const event = attrs.get('event');
  if (node.tag === 'executionListener') {
    const sequence = owner.tag === 'sequenceFlow';
    if (!event && !sequence) report('vendor-required', 'An execution listener needs an event');
    else if (event && !(sequence ? ['take'] : ['start', 'end']).includes(event)) {
      report('vendor-value', 'Listener event is incompatible with its BPMN owner');
    }
  }
  const bindings = ['class', 'delegateExpression', 'expression'];
  if (node.uri === flowable && !node.children.some(n => n.uri === flowable && n.tag === 'script')) {
    bindings.push('type');
  }
  const implementations = bindings.filter(name => attrs.get(name)?.trim()).length +
    node.children.filter(n => n.uri === node.uri && n.tag === 'script').length;
  if (implementations !== 1) report('vendor-choice', 'A listener needs exactly one implementation');
}

export function validateVendors(document, options, location) {
  if (!options) return [];
  const diagnostics = [];
  const nodes = [];
  const symbols = new Set();
  const references = [];
  for (const element of document.model.elements) {
    const parent = nodes[element.parent];
    const node = { ...element, children: [], parent };
    parent?.children.push(node);
    nodes.push(node);
  }
  function lookup(uri, section, name) {
    const custom = own(options.namespaces, uri);
    return own(custom?.[section], name) ?? own(profiles.get(uri)?.[section], name);
  }
  function issue(owner, uri, code, message) {
    diagnostics.push({ code, severity: code === 'vendor-unknown' ? 'warning' : 'error',
      element_id: owner.id ?? '', message, namespace: uri, location });
  }
  function unknown(owner, uri, name) {
    if (options.warnUnknown) issue(owner, uri, 'vendor-unknown', 'No vendor declaration for ' + name);
  }
  for (const node of nodes) {
    const { parent, uri, tag } = node;
    if (parent?.opaque) { node.opaque = true; continue; }
    if (uri === MODEL && tag === 'documentation') { node.opaque = true; continue; }
    if (uri === MODEL && tag === 'extensionElements' && !parent?.owner) {
      node.owner = parent;
      continue;
    }
    node.owner = parent?.owner;
    const owner = node.owner ?? node;
    // Documentation, arbitrary embedded XML and DI payloads are not BPMN
    // extension declarations. Do not interpret matching tag names there.
    if (!node.owner && !standard.has(uri)) { node.opaque = true; continue; }
    for (const a of node.attributes) {
      if (!a.uri || standard.has(a.uri) || infrastructure.has(a.uri)) continue;
      const rule = lookup(a.uri, 'attributes', a.name);
      if (!rule) unknown(owner, a.uri, '@' + a.name);
      else if (!accepts(rule, a.value)) issue(owner, a.uri, 'vendor-value', 'Invalid vendor attribute ' + a.name);
    }
    if (!node.owner || standard.has(uri) || !uri) continue;
    const rule = lookup(uri, 'elements', tag);
    if (!rule) {
      unknown(owner, uri, tag);
      // Opaque application payloads can themselves contain XML examples.
      node.opaque = true;
      continue;
    }
    const report = (code, message) => issue(owner, uri, code, tag + ': ' + message);
    const attrs = new Map(node.attributes.filter(a => !a.uri).map(a => [a.name, a.value]));
    if (rule.owners && !rule.owners.includes(owner.tag)) report('vendor-owner', 'Unexpected BPMN owner');
    if (rule.parents && (!rule.parents.includes(parent.tag) ||
        (parent.uri !== uri && !(parent.uri === MODEL && parent.tag === 'extensionElements')))) {
      report('vendor-parent', 'Unexpected extension parent');
    }
    for (const key of rule.required ?? []) {
      if (!attrs.get(key)?.trim()) report('vendor-required', 'Missing ' + key);
    }
    if (rule.oneOf && rule.oneOf.filter(key => attrs.get(key)?.trim()).length !== 1) {
      report('vendor-choice', 'Expected exactly one of ' + rule.oneOf.join(', '));
    }
    if (rule.text && !accepts(rule.text, node.text)) report('vendor-value', 'Invalid text content');
    for (const [name, value] of attrs) {
      const type = own(rule.attributes, name);
      if (type && !accepts(type, value)) report('vendor-value', 'Invalid attribute ' + name);
      if (!type && !rule.required?.includes(name) && !rule.oneOf?.includes(name)) unknown(owner, uri, tag + '/@' + name);
    }
    if (rule.implementation) checkListener(node, owner, attrs, report);
    if (rule.fieldBinding) {
      const count = ['stringValue', 'expression'].filter(name => attrs.has(name)).length +
        node.children.filter(n => n.uri === uri && ['string', 'expression'].includes(n.tag)).length;
      if (count !== 1) report('vendor-choice', 'Expected a single field value');
    }
    for (const condition of rule.when ?? []) {
      if (attrs.get(condition.attribute) !== condition.equals) continue;
      for (const name of condition.required) {
        if (!attrs.get(name)?.trim()) report('vendor-required', 'Missing ' + name + ' for ' + condition.attribute);
      }
    }
    for (const [name, constraint] of Object.entries(rule.children ?? {})) {
      const children = node.children.filter(n => n.uri === uri && n.tag === name);
      if (children.length < (constraint.min ?? 0) || children.length > (constraint.max ?? Infinity)) {
        report('vendor-cardinality', 'Unexpected child count for ' + name);
      }
      if (!constraint.uniqueBy?.length) continue;
      const seen = new Set();
      for (const child of children) {
        const values = constraint.uniqueBy.map(attr => child.attributes.find(a => !a.uri && a.name === attr)?.value);
        if (values.some(v => !v?.trim())) continue;
        const key = JSON.stringify(values);
        if (seen.has(key)) report('vendor-duplicate', 'Duplicate child key for ' + name);
        seen.add(key);
      }
    }
    for (const [name, table] of Object.entries(rule.defines ?? {})) {
      const value = attrs.get(name)?.trim();
      if (!value) continue;
      const key = JSON.stringify([uri, table, value]);
      if (symbols.has(key)) report('vendor-duplicate', 'Duplicate declaration for ' + name);
      symbols.add(key);
    }
    for (const [name, table] of Object.entries(rule.references ?? {})) {
      const value = attrs.get(name)?.trim();
      if (value) references.push({ key: JSON.stringify([uri, table, value]), name, report });
    }
  }
  // Resolve after collecting every visible declaration, including forward references.
  for (const { key, name, report } of references) {
    if (!symbols.has(key)) report('vendor-reference', 'Unresolved reference in ' + name);
  }
  return diagnostics;
}
