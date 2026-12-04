import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { bpmn as js } from '../dist/bindings/js.mjs';
import { loadBpmn } from '../dist/bindings/wasm.mjs';

const wasm = await loadBpmn(readFileSync(new URL('../dist/bindings/core.wasm', import.meta.url)));
const run = promisify(execFile);

// The original pair passed BPMN20.xsd and was executed unchanged in Camunda
// 7.24.0 and Flowable 7.2.0. Both routed to Escalate instead of Pay when
// both conditions were true, and routed identically in the other three cases.
const fixture = name => new URL(`./fixtures/compare-xor-order/${name}.bpmn`, import.meta.url);
const before = readFileSync(fixture('before'), 'utf8');
const after = readFileSync(fixture('after'), 'utf8');
const native = fileURLToPath(new URL('../dist/bin/bpmn', import.meta.url));
const property = '$conditionalBranchOrder';
const row = {
  id: 'Decision', property,
  before: ['ToPay', 'ToEscalate'], after: ['ToEscalate', 'ToPay'],
};
const empty = { added: [], removed: [], semantic: [], geometry: [] };
const withOrder = { ...empty, semantic: [row] };
const withReverseOrder = { ...empty, semantic: [{ ...row, before: row.after, after: row.before }] };

const swapLines = (source, first, second) => {
  const a = source.split('\n').find(line => line.includes(first));
  const b = source.split('\n').find(line => line.includes(second));
  assert.ok(a && b);
  return source.replace(a, '\0').replace(b, a).replace('\0', b);
};
const ordinaryReorder = swapLines(before, 'id="Pay" name=', 'id="Escalate" name=');
const defaultReorder = swapLines(before, 'id="ToDecision"', 'id="ToReview"');
const whitespace = before.replace(/^ +(?=<bpmn:)/gm, '  ');
const gateway = '<bpmn:exclusiveGateway id="Decision" name="Payment routing" default="ToReview"/>';
const withNil = value => xml => xml.replace(gateway, gateway.slice(0, -2) +
  ` xmlns:schema="http://www.w3.org/2001/XMLSchema-instance" schema:nil="${value}"/>`);
const withDefaultCondition = xml => xml.replace(
  '<bpmn:sequenceFlow id="ToReview" sourceRef="Decision" targetRef="Review"/>',
  '<bpmn:sequenceFlow id="ToReview" sourceRef="Decision" targetRef="Review">' +
  '<bpmn:conditionExpression xsi:type="bpmn:tFormalExpression">${needsReview}</bpmn:conditionExpression>' +
  '</bpmn:sequenceFlow>');
const withOutgoing = (xml, ids) => xml.replace(gateway, gateway.slice(0, -2) + '>' +
  ids.map(id => `<bpmn:outgoing>${id}</bpmn:outgoing>`).join('') + '</bpmn:exclusiveGateway>');
const explicitBefore = withOutgoing(before, ['ToPay', 'ToEscalate', 'ToReview']);
const withOrdinaryBranch = (xml, nextId) => xml.replace(
  `    <bpmn:sequenceFlow id="${nextId}"`,
  '    <bpmn:sequenceFlow id="U" sourceRef="Decision" targetRef="Review"/>\n' +
  `    <bpmn:sequenceFlow id="${nextId}"`);
const outgoingRow = (before, after) => ({ id: row.id, property: 'outgoing', before, after });

const withQNames = (xml, prefix) => xml
  .replaceAll(/\b(sourceRef|targetRef|default)="([^"]+)"/g, `$1=" &#x9;${prefix}:$2&#xD; "`)
  .replace('<bpmn:process ', '<bpmn:process xmlns:請求="urn:approval" xmlns:alias="urn:approval" ')
  .replace('id="Payment"', 'id="Payment_請求"');
const withLocalQNames = xml => withQNames(xml, 'loc')
  .replace('<bpmn:process ', '<bpmn:process xmlns:loc="urn:approval" ')
  .replace('id="ToPay"', 'xmlns:loc="urn:approval" id="ToPay"')
  // Keep the condition's in-scope bindings identical when rebinding the flow.
  .replace(payCondition, `xmlns:loc="urn:approval" ${payCondition}`);
const withGeometry = xml => xml.replace('</bpmn:definitions>', `
  <bpmndi:BPMNDiagram xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI">
    <bpmndi:BPMNPlane bpmnElement="Payment">
      <bpmndi:BPMNShape id="DecisionShape" bpmnElement="Decision">
        <dc:Bounds xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" x="100" y="50" width="50" height="50"/>
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`);
const inSubprocess = xml => xml.replace('isExecutable="true">', 'isExecutable="true"><bpmn:subProcess id="Nested">')
  .replace('</bpmn:process>', '</bpmn:subProcess></bpmn:process>');
const inOpaqueContent = xml => xml
  .replace('<bpmn:process ', '<bpmn:extensionElements><ext:payload xmlns:ext="urn:opaque"><bpmn:process ')
  .replace('</bpmn:process>', '</bpmn:process></ext:payload></bpmn:extensionElements>');
const foreignGateway = xml => xml.replace(gateway,
  '<ext:exclusiveGateway xmlns:ext="urn:foreign" id="Decision" default="ToReview"/>');
const foreignCondition = xml => xml.replace('bpmn:conditionExpression xsi:type="bpmn:tFormalExpression"',
  'ext:conditionExpression xmlns:ext="urn:foreign"').replace('</bpmn:conditionExpression>', '</ext:conditionExpression>');
const expression = '${invoiceVerified}';
const withXPath = (xml, declarationSite, uri) => xml
  .replace(`>${expression}`, ' language="http://www.w3.org/1999/XPath">boolean(/d:invoice)')
  .replace(declarationSite, `${declarationSite} xmlns:d="${uri}"`);
const xpathCondition = 'language="http://www.w3.org/1999/XPath"';
const withNilAt = (xml, site, value) => xml.replace(site, `xsi:nil="${value}" ${site}`);
const payCondition = `xsi:type="bpmn:tFormalExpression">${expression}`;
const withoutPay = after.replace(/^    <bpmn:sequenceFlow id="ToPay"[^]*?^    <\/bpmn:sequenceFlow>\n/m, '');
assert.notEqual(withoutPay, after);

const controls = [
  ['changed condition', before, after.replace(expression, '${other}')],
  ['changed target', before, after.replace('targetRef="Pay"', 'targetRef="Review"')],
  ['renamed branch ID', before, after.replace('id="ToPay"', 'id="ToPayAgain"')],
  ['branch removed', before, withoutPay],
  ['branch added', before, after.replace('    <bpmn:sequenceFlow id="ToReview"',
    '    <bpmn:sequenceFlow id="Added" sourceRef="Decision" targetRef="Pay"/>\n    <bpmn:sequenceFlow id="ToReview"')],
  ['different scope', inSubprocess(before), inSubprocess(after).replace('id="Nested"', 'id="Moved"')],
  ['non-exclusive gateway', before.replaceAll('exclusiveGateway', 'inclusiveGateway'), after.replaceAll('exclusiveGateway', 'inclusiveGateway')],
  ['foreign gateway', foreignGateway(before), foreignGateway(after)],
  ['foreign condition', foreignCondition(before), foreignCondition(after)],
  ['opaque process', inOpaqueContent(before), inOpaqueContent(after)],
  ['contradictory outgoing', explicitBefore, withOutgoing(after, ['ToPay', 'ToEscalate', 'ToReview'])],
  ['partial outgoing', withOutgoing(before, ['ToPay']), withOutgoing(after, ['ToEscalate'])],
  ['foreign default namespace on QName', explicitBefore,
    withOutgoing(after, ['ToEscalate', 'ToPay', 'ToReview']).replace(
      '<bpmn:outgoing>ToPay', '<bpmn:outgoing xmlns="urn:foreign">ToPay')],
  ['duplicate authored gateway ID', before, after.replace('id="Done"', 'id="Decision"')],
  ['duplicate authored target ID', before, after.replace('id="Done"', 'id="Pay"')],
  ['opaque duplicate branch ID', before, after.replace('<bpmn:process ',
    '<bpmn:extensionElements><ext:opaque xmlns:ext="urn:opaque" id="ToPay"/></bpmn:extensionElements><bpmn:process ')],
  ['malformed qualified name', before, after.replace('sourceRef="Decision"', 'sourceRef="a:b:Decision"')],
  ['non-XML whitespace in local reference', before, after.replace('sourceRef="Decision"', 'sourceRef="&#160;Decision"')],
  ['foreign sequence flow', before, after.replace('id="ToPay"', 'xmlns:bpmn="urn:foreign" id="ToPay"')],
];

for (const [name, api] of [['Native', null], ['JS', js], ['Wasm GC', wasm]]) {
  test(`Compare reports only stable conditional XOR branch order · ${name}`, async t => {
    const dir = api ? null : mkdtempSync(join(tmpdir(), 'bpmn-compare-xor-'));
    if (dir) t.after(() => rmSync(dir, { recursive: true, force: true }));
    async function diff(a, b) {
      if (api) return api.diffDetailed(api.parse(a), api.parse(b));
      const left = join(dir, 'before.bpmn');
      const right = join(dir, 'after.bpmn');
      writeFileSync(left, a);
      writeFileSync(right, b);
      const { stdout } = await run(native, ['diff', '--di-identity', left, right], { encoding: 'utf8' });
      return JSON.parse(stdout);
    }

    assert.deepEqual(await diff(before, after), withOrder);
    assert.deepEqual(await diff(after, before), withReverseOrder);
    assert.deepEqual(await diff(before, before), empty);
    assert.deepEqual(await diff(before, whitespace), empty);
    assert.deepEqual(await diff(before, ordinaryReorder), empty);
    assert.deepEqual(await diff(before, defaultReorder), empty);
    assert.deepEqual(await diff(withGeometry(before), withGeometry(after)), withOrder);
    assert.deepEqual(await diff(inSubprocess(before), inSubprocess(after)), withOrder);
    assert.deepEqual(await diff(withQNames(before, '請求'), withQNames(after, 'alias')), withOrder);
    assert.deepEqual(await diff(explicitBefore, withOutgoing(after, ['ToEscalate', 'ToPay', 'ToReview'])), withOrder);

    await t.test('mixed XOR candidates use physical order only when eligible', async () => {
      // Executed unchanged in Camunda 7.24 and Flowable 7.2: verified
      // invoices go to Pay before the reorder and to Review after it.
      const mixedFixture = name => new URL(`./fixtures/compare-xor-mixed-order/${name}.bpmn`, import.meta.url);
      const a = readFileSync(mixedFixture('before'), 'utf8');
      const b = readFileSync(mixedFixture('after'), 'utf8');
      const mixed = {
        id: 'Decision', property: '$branchSelectionOrder',
        before: ['ToPay', 'ToReview'], after: ['ToReview', 'ToPay'],
      };
      assert.deepEqual(await diff(a, b), { ...empty, semantic: [mixed] });
      assert.deepEqual(await diff(b, a), { ...empty, semantic: [{ ...mixed, before: mixed.after, after: mixed.before }] });
      assert.deepEqual(await diff(a, a), empty);
      assert.deepEqual(await diff(a, swapLines(a, 'id="Pay" name=', 'id="Review" name=')), empty);
      const standardGateway = '<bpmn:exclusiveGateway id="Decision" name="Payment routing"/>';
      const asExplicit = (xml, ids) => xml.replace(standardGateway, standardGateway.slice(0, -2) + '>' +
        ids.map(id => `<bpmn:outgoing>${id}</bpmn:outgoing>`).join('') + '</bpmn:exclusiveGateway>');
      const withIncoming = (xml, incoming) => xml.replace(standardGateway, standardGateway.slice(0, -2) +
        `><bpmn:incoming>${incoming}</bpmn:incoming></bpmn:exclusiveGateway>`);
      assert.deepEqual(await diff(withIncoming(a, 'ToDecision'), withIncoming(b, 'ToDecision')), { ...empty, semantic: [mixed] });
      const executableOne = xml => xml.replace('isExecutable="true"', 'isExecutable="1"');
      assert.deepEqual(await diff(executableOne(a), executableOne(b)), { ...empty, semantic: [mixed] });
      const absent = [
        ['default', xml => xml.replace('name="Payment routing"', 'name="Payment routing" default="ToReview"')],
        ['non-executable', xml => xml.replace('isExecutable="true"', 'isExecutable="false"')],
        ['missing executable', xml => xml.replace(' isExecutable="true"', '')],
        ['foreign executable marker', xml => xml.replace('isExecutable="true"', 'bpmn:isExecutable="true"')],
        ['outgoing edge declared as incoming', xml => withIncoming(xml, 'ToReview')],
        ['nested', inSubprocess],
        ['non-exclusive', xml => xml.replace('exclusiveGateway', 'inclusiveGateway')],
        ['foreign gateway attribute', xml => xml.replace('name="Payment routing"', 'name="Payment routing" xmlns:ext="urn:vendor" ext:order="custom"')],
        ['nil gateway', xml => withNilAt(xml, 'id="Decision"', 'false')],
        ['duplicate destination id', xml => xml.replace('id="Done"', 'id="Pay"')],
        ['unresolved target', xml => xml.replace('targetRef="Review"', 'targetRef="Unknown"')],
        ['invalid condition', xml => xml.replace(expression, ' ')],
        ['unsupported condition extension', foreignCondition],
        ['all unconditional', xml => xml.replace(/ *<bpmn:conditionExpression[^\n]+\n/, '')],
        ['third outgoing', xml => withOrdinaryBranch(xml, 'PayDone')],
      ];
      for (const [label, transform] of absent) {
        assert.notEqual(transform(a), a, label);
        assert.notEqual(transform(b), b, label);
        assert.deepEqual((await diff(transform(a), transform(b))).semantic.filter(change => change.property === mixed.property), [], label);
      }
      assert.deepEqual(await diff(asExplicit(a, mixed.before), asExplicit(b, mixed.after)), {
        ...empty, semantic: [outgoingRow(mixed.before, mixed.after)],
      });
      assert.deepEqual(await diff(asExplicit(a, mixed.before), asExplicit(b, mixed.before)), empty);
      assert.deepEqual((await diff(a, b.replace(expression, '${differentCondition}'))).semantic
        .filter(change => change.property === mixed.property), []);
      assert.deepEqual(await diff(a, b.replace('Payment routing', 'Invoice routing')), {
        ...empty, semantic: [
          { id: mixed.id, property: '@name', before: 'Payment routing', after: 'Invoice routing' }, mixed,
        ],
      });
    });

    await t.test('a branch-local foreign QName binding prevents comparison', async () => {
      const a = withLocalQNames(before);
      const b = withLocalQNames(after);
      assert.deepEqual(await diff(a, b), withOrder);
      const foreign = b.replace('xmlns:loc="urn:approval" id="ToPay"',
        'xmlns:loc="urn:foreign" id="ToPay"');
      assert.notEqual(foreign, b);
      assert.deepEqual((await diff(a, foreign)).semantic.filter(change => change.property === property), []);
    });

    await t.test('XPath condition order requires matching in-scope namespaces', async () => {
      const a = withXPath(before, xpathCondition, 'urn:paid');
      const same = withXPath(after, xpathCondition, 'urn:paid');
      const inherited = withXPath(after, 'id="ToPay"', 'urn:paid');
      const changed = withXPath(after, xpathCondition, 'urn:open');
      const changedAncestor = withXPath(after, 'id="ToPay"', 'urn:open');
      assert.deepEqual(await diff(a, same), withOrder);
      assert.deepEqual(await diff(a, inherited), withOrder);
      assert.deepEqual(await diff(a, changed), empty);
      assert.deepEqual(await diff(changed, a), empty);
      assert.deepEqual(await diff(a, changedAncestor), empty);
      assert.deepEqual(await diff(a, same.replace('xmlns:d="urn:paid"', 'xmlns:d="urn:paid" xmlns:unused="urn:unused"')), empty);
    });

    await t.test('xsi:nil must be absent from the gateway, its branches and their enclosing path', async () => {
      for (const [label, a, b, site] of [
        ['definitions', before, after, 'targetNamespace="urn:approval"'],
        ['process', before, after, 'id="Payment"'],
        ['nested scope', inSubprocess(before), inSubprocess(after), 'id="Nested"'],
        ['gateway', before, after, 'id="Decision"'],
        ['destination', before, after, 'id="Pay"'],
        ['sequence flow', before, after, 'id="ToPay"'],
        ['default flow', before, after, 'id="ToReview"'],
        ['condition', before, after, payCondition],
      ]) {
        for (const value of ['false', '0', ' &#x9;false&#xD; ', 'true', '1', 'invalid']) {
          assert.deepEqual(await diff(withNilAt(a, site, value), withNilAt(b, site, value)), empty, `${label} ${value}`);
        }
      }
    });

    await t.test('unrelated xsi:nil and eligible foreign:nil preserve branch comparison', async () => {
      assert.deepEqual(await diff(withNilAt(before, 'id="Done"', 'true'), withNilAt(after, 'id="Done"', 'true')), withOrder);
      const foreignNil = xml => xml.replace(gateway, gateway.slice(0, -2) +
        ' xmlns:foreign="urn:foreign" foreign:nil="true"/>');
      assert.deepEqual(await diff(foreignNil(before), foreignNil(after)), withOrder);
    });

    await t.test('explicit outgoing preserves ordinary branch movement', async () => {
      const beforeIds = ['ToPay', 'ToEscalate', 'U', 'ToReview'];
      const afterIds = ['U', 'ToEscalate', 'ToPay', 'ToReview'];
      const a = withOutgoing(withOrdinaryBranch(before, 'ToReview'), beforeIds);
      const b = withOutgoing(withOrdinaryBranch(after, 'ToEscalate'), afterIds);
      assert.deepEqual(await diff(a, b), {
        ...empty, semantic: [outgoingRow(beforeIds, afterIds), row],
      });
      assert.deepEqual(await diff(b, a), {
        ...empty, semantic: [outgoingRow(afterIds, beforeIds), ...withReverseOrder.semantic],
      });
      const fixedBefore = withOutgoing(withOrdinaryBranch(before, 'ToEscalate'), ['ToPay', 'U', 'ToEscalate', 'ToReview']);
      const fixedAfter = withOutgoing(withOrdinaryBranch(after, 'ToPay'), ['ToEscalate', 'U', 'ToPay', 'ToReview']);
      assert.deepEqual(await diff(fixedBefore, fixedAfter), withOrder);
    });

    await t.test('explicit outgoing preserves default branch movement', async () => {
      const beforeIds = ['ToPay', 'ToEscalate', 'ToReview'];
      const defaultOnlyIds = ['ToReview', 'ToPay', 'ToEscalate'];
      const afterIds = ['ToReview', 'ToEscalate', 'ToPay'];
      const defaultOnly = withOutgoing(defaultReorder, defaultOnlyIds);
      const b = withOutgoing(swapLines(after, 'id="ToDecision"', 'id="ToReview"'), afterIds);
      assert.deepEqual(await diff(explicitBefore, defaultOnly), {
        ...empty, semantic: [outgoingRow(beforeIds, defaultOnlyIds)],
      });
      assert.deepEqual(await diff(explicitBefore, b), {
        ...empty, semantic: [outgoingRow(beforeIds, afterIds), row],
      });
    });

    for (const [label, a, b] of controls) {
      assert.deepEqual((await diff(a, b)).semantic.filter(change => change.property === property), [], label);
    }

    for (const [label, transform, forward, reverse] of [
      ['schema:nil true', withNil(' &#x9;true&#xD; '), empty, empty],
      ['schema:nil one', withNil('1'), empty, empty],
      ['schema:nil false', withNil(' &#x9;false&#xA; '), empty, empty],
      ['schema:nil zero', withNil('0'), empty, empty],
      ['schema:nil with non-XML whitespace', withNil('&#160;false'), empty, empty],
      ['condition on the active default', withDefaultCondition, empty, empty],
    ]) {
      await t.test(label, async () => {
        const a = transform(before);
        const b = transform(after);
        assert.notEqual(a, before);
        assert.notEqual(b, after);
        assert.deepEqual(await diff(a, b), forward);
        assert.deepEqual(await diff(b, a), reverse);
      });
    }

    await t.test('suppression preserves ordinary semantic changes', async () => {
      const a = withDefaultCondition(before);
      const b = withDefaultCondition(after).replace('Payment routing', 'Approval routing');
      const nameChange = { id: 'Decision', property: '@name', before: 'Payment routing', after: 'Approval routing' };
      assert.deepEqual(await diff(a, b), { ...empty, semantic: [nameChange] });

      const beforeIds = ['ToPay', 'ToEscalate', 'ToReview'];
      const afterIds = ['ToEscalate', 'ToPay', 'ToReview'];
      const changedOutgoing = withOutgoing(after, afterIds).replace('Payment routing', 'Approval routing');
      const ordinaryChanges = { ...empty, semantic: [nameChange, outgoingRow(beforeIds, afterIds)] };
      const nilTarget = xml => withNilAt(xml, 'id="Pay"', 'true');
      assert.deepEqual(await diff(nilTarget(explicitBefore), nilTarget(changedOutgoing)), ordinaryChanges);
      assert.deepEqual(await diff(
        withXPath(explicitBefore, xpathCondition, 'urn:paid'),
        withXPath(changedOutgoing, xpathCondition, 'urn:open'),
      ), ordinaryChanges);
    });
  });
}
