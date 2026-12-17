import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bpmn } from '../dist/bindings/js.mjs';
import { validateModel } from '../dist/bindings/schema.mjs';

const model = 'http://www.omg.org/spec/BPMN/20100524/MODEL';
const camunda = 'http://camunda.org/schema/1.0/bpmn';
const zeebe = 'http://camunda.org/schema/zeebe/1.0';
const cases = [
  ['c', 'http://camunda.org/schema/1.0/bpmn', '<c:executionListener event="start" class="example.Listener" />', '<c:executionListener event="start" />'],
  ['f', 'http://flowable.org/bpmn', '<f:executionListener event="start" class="example.Listener" />', '<f:executionListener event="start" />'],
  ['a', 'http://activiti.org/bpmn', '<a:executionListener event="start" class="example.Listener" />', '<a:executionListener event="start" />'],
  ['z', 'http://camunda.org/schema/zeebe/1.0', '<z:taskDefinition type="worker" retries="3" />', '<z:taskDefinition type="worker" retries="-1" />'],
  ['z', 'http://camunda.org/schema/zeebe/1.0', '<z:ioMapping><z:input source="=order.id" target="id" /></z:ioMapping>', '<z:ioMapping><z:input source="=order.id" /></z:ioMapping>'],
];
function xml(prefix, uri, payload = '', attrs = '', owner = 'serviceTask') {
  return `<definitions xmlns="${model}" xmlns:${prefix}="${uri}" targetNamespace="urn:example">
    <process id="P"><${owner} id="T" ${attrs}>
      <extensionElements>${payload}</extensionElements>
    </${owner}></process>
  </definitions>`;
}
const validate = (xml, vendors = true) => validateModel(bpmn, { xml }, { vendors });
const codes = result => result.diagnostics.filter(d => d.code.startsWith('vendor-')).map(d => d.code);

for (const [prefix, uri, valid, invalid] of cases) {
  test('declarations use the namespace URI ' + uri + ' ' + valid.slice(0, 22), async () => {
    const ok = await validate(xml(prefix, uri, valid), { warnUnknown: true });
    assert.equal(ok.valid, true, JSON.stringify(ok));
    assert.deepEqual(codes(ok), []);
    const bad = await validate(xml(prefix, uri, invalid));
    assert.equal(bad.valid, false, JSON.stringify(bad));
    const diagnostic = bad.diagnostics.find(d => d.code.startsWith('vendor-'));
    assert.equal(diagnostic.namespace, uri);
    assert.equal(diagnostic.element_id, 'T');
  });
}

test('no unsolicited diagnostics for arbitrary namespaces, application metadata or disabled checking', async () => {
  const document = xml('camunda', 'urn:example:application', '<camunda:taskDefinition/>', 'camunda:async="not-a-boolean"');
  for (const options of [{}, { vendors: false }, { vendors: true }]) {
    const result = await validateModel(bpmn, { xml: document }, options);
    assert.equal(result.valid, true, JSON.stringify(result));
    assert.deepEqual(codes(result), []);
  }
  const warned = await validate(document, { warnUnknown: true });
  assert.equal(warned.valid, true);
  assert.deepEqual(codes(warned), ['vendor-unknown', 'vendor-unknown']);
  assert.ok(warned.diagnostics.filter(d => d.code === 'vendor-unknown').every(d => d.severity === 'warning'));
  const disabled = await validateModel(bpmn, { xml: xml('c', camunda, '<c:executionListener/>') });
  assert.equal(disabled.valid, true, JSON.stringify(disabled));
});

test('custom declarations check exact attributes, parent, owner and values with no expression execution', async () => {
  const ns = 'urn:example:custom';
  const options = {
    warnUnknown: true,
    namespaces: {
      [ns]: {
        attributes: { count: 'positiveInteger' },
        elements: {
          policy: { owners: ['serviceTask'], parents: ['extensionElements'], required: ['id'],
            oneOf: ['role', 'group'], attributes: { action: ['approve', 'reject'] } },
          retries: { parents: ['policy'], text: 'nonNegativeInteger' },
        },
      },
    },
  };
  const payload = '<p:policy id="local" role="manager" action="approve"><p:retries>3</p:retries></p:policy>';
  const document = xml('p', ns, payload, 'p:count="5"');
  const ok = await validate(document, options);
  assert.equal(ok.valid, true, JSON.stringify(ok));
  assert.deepEqual(codes(ok), []);
  for (const [source, expected] of [
    [document.replace('role="manager"', 'role="manager" group="ops"'), 'vendor-choice'],
    [document.replace('id="local"', 'p:id="local"'), 'vendor-required'],
    [document.replace('approve', 'unknown'), 'vendor-value'],
    [document.replace('>3<', '>-1<'), 'vendor-value'],
    [document.replace('count="5"', 'count="0"'), 'vendor-value'],
    [document.replaceAll('serviceTask', 'userTask'), 'vendor-owner'],
    [xml('p', ns, '<p:retries>3</p:retries>'), 'vendor-parent'],
  ]) {
    const result = await validate(source, options);
    assert.equal(result.valid, false);
    assert.ok(codes(result).includes(expected), JSON.stringify(result));
  }
});

test('linked BPMN models report their own locations and support expression-valued retries', async () => {
  const root = `<definitions xmlns="${model}" targetNamespace="urn:root">
    <import namespace="urn:example" location="worker.bpmn" importType="${model}"/>
  </definitions>`;
  const check = retries => validateModel(bpmn, { xml: root }, { vendors: true, imports: {
    'worker.bpmn': xml('x', zeebe, `<x:taskDefinition type="worker" retries="${retries}"/>`),
  } });
  const good = await check('=retryCount');
  assert.equal(good.valid, true, JSON.stringify(good));
  const failed = await check('1.5');
  assert.equal(failed.valid, false);
  assert.equal(failed.diagnostics.find(d => d.code === 'vendor-value').location, 'worker.bpmn');
});

test('built-in profiles reject conflicting implementations and invalid direct flags', async () => {
  const result = await validate(xml('c', camunda,
    '<c:executionListener event="start" class="example.Work" expression="x"/>', 'c:asyncBefore="sometimes"'));
  assert.deepEqual(codes(result), ['vendor-value', 'vendor-choice']);
});

test('nested examples remain opaque and only exact namespace matches select a profile', async () => {
  const source = xml('metadata', 'urn:application',
    `<metadata:sample><z:taskDefinition xmlns:z="${zeebe}" retries="bad"/></metadata:sample>`);
  assert.deepEqual(codes(await validate(source)), []);
  const result = await validate(source, { warnUnknown: true });
  assert.deepEqual(codes(result), ['vendor-unknown']);
});

test('field choices and listener identity are checked in the owning vendor namespace', async () => {
  const field = '<c:field name="mode" expression="x"><c:string>duplicate</c:string></c:field>';
  const result = await validate(xml('c', camunda, field));
  assert.deepEqual(codes(result), ['vendor-choice']);
  const listener = '<z:executionListener type="audit" eventType="start"/>';
  const listeners = value => xml('z', zeebe, '<z:executionListeners>' + listener + value + '</z:executionListeners>');
  assert.deepEqual(codes(await validate(listeners(listener))), ['vendor-duplicate']);
  assert.deepEqual(codes(await validate(listeners(listener.replace('start', 'end')))), []);
});

test('custom child bounds and uniqueness use exact namespaces and unqualified keys', async () => {
  const ns = 'urn:example:rules';
  const options = { namespaces: { [ns]: { elements: {
    rules: { children: { rule: { min: 1, max: 3, uniqueBy: ['id'] } } },
    rule: { parents: ['rules'], required: ['id'] },
  } } } };
  for (const [payload, expected] of [
    ['<x:rules><x:rule id="alpha"/></x:rules>', true],
    ['<x:rules><x:rule id="alpha"/><x:rule id="beta"/><x:rule id="gamma"/></x:rules>', true],
    ['<x:rules/>', false],
    ['<x:rules><x:rule id="alpha"/><x:rule id="beta"/><x:rule id="gamma"/><x:rule id="delta"/></x:rules>', false],
    ['<x:rules><x:rule id="alpha"/><x:rule id="alpha"/></x:rules>', false],
    ['<x:rules><x:rule id=""/></x:rules>', false],
    ['<x:rules><y:rule xmlns:y="urn:other" id="alpha"/></x:rules>', false],
    ['<x:rules><x:rule x:id="alpha"/></x:rules>', false],
  ]) {
    const result = await validate(xml('x', ns, payload), options);
    assert.equal(result.valid, expected, JSON.stringify(result));
    assert.equal(codes(result).length, expected ? 0 : 1);
  }
});

test('symbols resolve forward within a document and never cross namespaces or symbol tables', async () => {
  const ns = 'urn:example:rules';
  const profile = { elements: {
    use: { references: { ref: 'rules' } },
    rule: { defines: { name: 'rules' } },
    variable: { defines: { name: 'variables' } },
  } };
  const options = { namespaces: { [ns]: profile, 'urn:other': profile } };
  const check = async payload => codes(await validate(xml('x', ns, '<x:use ref="abc"/>' + payload), options));
  const rule = '<x:rule name="abc"/>';
  assert.deepEqual(await check(rule), []);
  assert.deepEqual(await check(rule + rule), ['vendor-duplicate']);
  assert.deepEqual(await check('<y:rule xmlns:y="urn:other" name="abc"/>'), ['vendor-reference']);
  assert.deepEqual(await check('<x:variable name="abc"/>'), ['vendor-reference']);
  assert.deepEqual(await check('<x:unknown>' + rule + '</x:unknown>'), ['vendor-reference']);
});

test('Camunda connector identity and nested parameter structures', async () => {
  const check = async payload => codes(await validate(xml('c', camunda,
    '<c:connector>' + payload + '</c:connector>'), { warnUnknown: true }));
  const id = '<c:connectorId>example</c:connectorId>';
  assert.deepEqual(await check(''), ['vendor-cardinality']);
  assert.deepEqual(await check(id + id), ['vendor-cardinality']);
  const input = '<c:inputOutput><c:inputParameter name="items"><c:list><c:map><c:entry key="label">value</c:entry></c:map></c:list></c:inputParameter></c:inputOutput>';
  assert.deepEqual(await check(id + input), []);
  assert.deepEqual(await check(id + input.replace(' key="label"', '')), ['vendor-required']);
});

test('Zeebe version tag bindings require a tag for calls, decisions and forms', async () => {
  for (const [owner, declaration] of [
    ['callActivity', 'calledElement processId="p"'],
    ['businessRuleTask', 'calledDecision decisionId="d" resultVariable="v"'],
    ['userTask', 'formDefinition formId="f"'],
  ]) {
    const check = async attrs => codes(await validate(xml('z', zeebe, '<z:' + declaration + ' ' + attrs + '/>', '', owner)));
    assert.deepEqual(await check('bindingType="versionTag"'), ['vendor-required']);
    assert.deepEqual(await check('bindingType="versionTag" versionTag="v1"'), []);
    assert.deepEqual(await check('bindingType="deployment"'), []);
    assert.deepEqual(await check('bindingType="invalid"'), ['vendor-value']);
  }
});
