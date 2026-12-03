import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { bpmn } from '../dist/bindings/js.mjs';

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const inspector = page => page.getByRole('complementary', { name: 'Inspector' });
const elements = page => page.getByRole('complementary', { name: 'Diagram elements' });
const field = (page, name) => inspector(page).getByRole('combobox', { name, exact: true });
const undo = page => button(page, 'Undo');
const redo = page => button(page, 'Redo');
const reviewFlow = page => button(elements(page), 'ToReview Sequence Flow');
const decisionFlow = page => button(elements(page), 'ToDecision Sequence Flow');

async function exportBpmnBytes(page) {
  const pending = page.waitForEvent('download');
  await button(page, 'BPMN ↓').click();
  return readFile(await (await pending).path());
}

async function exportBpmn(page) {
  return (await exportBpmnBytes(page)).toString('utf8');
}

async function openBpmn(page, xml) {
  await page.getByLabel('Open BPMN').setInputFiles({
    name: 'reconnect-fixture.bpmn', mimeType: 'application/xml', buffer: Buffer.from(xml),
  });
  await expect(page.getByRole('heading', { name: 'reconnect-fixture', exact: true })).toBeVisible();
}

async function arm(page, edge) {
  await edge.click();
  await button(inspector(page), 'Reconnect flow').click();
}

async function expectOrdinaryConnect(page) {
  await expect(inspector(page).getByText('Connect elements', { exact: true })).toBeVisible();
  await expect(button(inspector(page), 'Cancel reconnect')).toHaveCount(0);
  await expect(field(page, 'From')).toHaveValue('');
  await expect(field(page, 'To')).toHaveValue('');
  await expect(field(page, 'Source reference')).toHaveCount(0);
  await expect(field(page, 'Flow type')).toBeVisible();
}

function sequenceFlows(xml) {
  return Object.fromEntries(bpmn.parse(xml).model.elements
    .filter(entry => entry.type_name === 'bpmn:SequenceFlow')
    .map(entry => [entry.id, ['sourceRef', 'targetRef'].map(name =>
      entry.attributes.find(attribute => attribute.name === name && !attribute.uri).value)]));
}

function readAssociationSources(xml) {
  const { elements: entries, references } = bpmn.parse(xml).model;
  return references.filter(ref => entries[ref.owner].id === 'Read' && ref.property === 'sourceRef')
    .map(ref => entries[ref.target].id);
}

async function connect(page) {
  await field(page, 'From').selectOption('Received');
  await field(page, 'To').selectOption('Revise');
  await button(inspector(page), 'Connect').click();
  await expect(page.getByRole('alert')).toHaveCount(0);
}

test('keyboard cancellation preserves XML and both history directions', async ({ page }) => {
  await page.goto('/');
  const initial = await exportBpmnBytes(page);
  await button(elements(page), 'Task').click();
  const firstEdit = await exportBpmnBytes(page);
  await button(elements(page), 'User task').click();
  const secondEdit = await exportBpmnBytes(page);
  await undo(page).click();

  await arm(page, reviewFlow(page));
  await field(page, 'To').selectOption('Revise');
  await reviewFlow(page).press('Enter');
  await expect(field(page, 'To')).toHaveValue('Revise');
  const reconnect = button(inspector(page), 'Reconnect');
  await reconnect.focus();
  await reconnect.press('Tab');
  const cancel = button(inspector(page), 'Cancel reconnect');
  await expect(cancel).toBeFocused();
  await cancel.press('Enter');

  await expectOrdinaryConnect(page);
  await expect(inspector(page).getByText('Connect elements', { exact: true })).toBeFocused();
  await expect(reviewFlow(page)).toHaveAttribute('aria-pressed', 'true');
  expect(await exportBpmnBytes(page)).toEqual(firstEdit);
  await expect(undo(page)).toBeEnabled();
  await expect(redo(page)).toBeEnabled();
  await undo(page).click();
  expect(await exportBpmnBytes(page)).toEqual(initial);
  await expect(undo(page)).toBeDisabled();
  await redo(page).click();
  expect(await exportBpmnBytes(page)).toEqual(firstEdit);
  await redo(page).click();
  expect(await exportBpmnBytes(page)).toEqual(secondEdit);
  await expect(redo(page)).toBeDisabled();
});

test('leaving an edge rejects a stale submit and preserves an ordinary Connect draft', async ({ page }) => {
  await page.goto('/');
  const before = await exportBpmn(page);
  await arm(page, reviewFlow(page));
  await field(page, 'To').selectOption('Revise');

  // Submit the old form in the same browser task as the selection change.
  await decisionFlow(page).evaluate(edge => {
    const form = document.querySelector('select[name="source"]').form;
    edge.click();
    form.requestSubmit();
  });

  await expect(decisionFlow(page)).toHaveAttribute('aria-pressed', 'true');
  await expectOrdinaryConnect(page);
  await expect(undo(page)).toBeDisabled();
  expect(await exportBpmn(page)).toBe(before);

  await field(page, 'From').selectOption('Received');
  await field(page, 'To').selectOption('Revise');
  await field(page, 'Flow type').selectOption('Association');
  await button(elements(page), 'Request received Start Event').click();
  await expect(field(page, 'From')).toHaveValue('Received');
  await expect(field(page, 'To')).toHaveValue('Revise');
  await expect(field(page, 'Flow type')).toHaveValue('Association');
  await decisionFlow(page).click();
  await field(page, 'Flow type').selectOption('SequenceFlow');
  await button(inspector(page), 'Connect').click();

  expect(sequenceFlows(await exportBpmn(page))).toEqual({
    ...sequenceFlows(before), SequenceFlow_1: ['Received', 'Revise'],
  });
  await undo(page).click();
  expect(await exportBpmn(page)).toBe(before);
  await expect(undo(page)).toBeDisabled();
});

test('delete and history clear reconnect when the target disappears', async ({ page }) => {
  await page.goto('/');
  const before = await exportBpmn(page);
  await arm(page, reviewFlow(page));
  await button(inspector(page), 'Delete').click();
  await expectOrdinaryConnect(page);
  const deleted = await exportBpmn(page);
  const remaining = sequenceFlows(before);
  delete remaining.ToReview;
  expect(sequenceFlows(deleted)).toEqual(remaining);

  await undo(page).click();
  expect(await exportBpmn(page)).toBe(before);
  await expectOrdinaryConnect(page);
  await expect(undo(page)).toBeDisabled();

  await arm(page, reviewFlow(page));
  await redo(page).click();
  await expectOrdinaryConnect(page);
  expect(await exportBpmn(page)).toBe(deleted);
  await undo(page).click();
  await expectOrdinaryConnect(page);
  await connect(page);
  expect(sequenceFlows(await exportBpmn(page))).toEqual({
    ...sequenceFlows(before), SequenceFlow_1: ['Received', 'Revise'],
  });

  await arm(page, button(elements(page), 'SequenceFlow_1 Sequence Flow'));
  await undo(page).click();
  await expectOrdinaryConnect(page);
  expect(await exportBpmn(page)).toBe(before);
  await expect(undo(page)).toBeDisabled();
  await redo(page).click();
  await expectOrdinaryConnect(page);
});

test('undo clears reconnect when its generated diagram disappears but the edge survives', async ({ page }) => {
  await page.goto('/');
  await openBpmn(page, `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:example">
  <process id="P">
    <startEvent id="Start"><outgoing>F</outgoing></startEvent>
    <endEvent id="End"><incoming>F</incoming></endEvent>
    <sequenceFlow id="F" sourceRef="Start" targetRef="End"/>
  </process>
  <collaboration id="C"><participant id="Pool" processRef="P"/></collaboration>
</definitions>`);
  const before = await exportBpmn(page);
  const pool = button(elements(page), 'Pool Participant');
  const flow = button(elements(page), 'F Sequence Flow');
  const diagram = page.getByRole('combobox', { name: 'Diagram', exact: true });
  const alert = page.getByRole('alert');
  await expect(pool).toBeVisible();
  await pool.click();
  await button(inspector(page), 'Delete').click();
  await expect(pool).toHaveCount(0);
  await expect(diagram).toHaveValue('P_diagram');
  const deleted = await exportBpmn(page);
  expect(deleted).not.toBe(before);

  await diagram.selectOption('P_diagram');
  await arm(page, flow);
  await expect(inspector(page).getByText('Reconnect F', { exact: true })).toBeVisible();
  await expect(field(page, 'From')).toHaveValue('Start');
  await expect(field(page, 'To')).toHaveValue('End');
  await undo(page).click();

  await expect(alert).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: /^Edit undone$/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'reconnect-fixture', exact: true })).toBeVisible();
  await expect(diagram).toHaveCount(0);
  await expect(pool).toBeVisible();
  await expect(flow).toBeVisible();
  await expect(inspector(page).getByRole('heading', { name: 'F', exact: true })).toBeVisible();
  await expectOrdinaryConnect(page);
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeEnabled();
  expect(await exportBpmn(page)).toBe(before);

  await redo(page).click();
  await expect(alert).toHaveCount(0);
  await expect(diagram).toHaveValue('P_diagram');
  await expect(pool).toHaveCount(0);
  await expect(undo(page)).toBeEnabled();
  await expect(redo(page)).toBeDisabled();
  expect(await exportBpmn(page)).toBe(deleted);
  await arm(page, flow);
  await button(inspector(page), 'Cancel reconnect').click();
  await expectOrdinaryConnect(page);
  await expect(alert).toHaveCount(0);
  expect(await exportBpmn(page)).toBe(deleted);
});

test('explicit reconnect after changing selection updates only the newly armed edge', async ({ page }) => {
  await page.goto('/');
  const before = await exportBpmn(page);
  await arm(page, reviewFlow(page));
  await field(page, 'To').selectOption('Revise');
  await arm(page, decisionFlow(page));
  await expect(inspector(page).getByText('Reconnect ToDecision', { exact: true })).toBeVisible();
  await expect(field(page, 'From')).toHaveValue('Review');
  await expect(field(page, 'To')).toHaveValue('Decision');
  await field(page, 'To').selectOption('Revise');
  await button(inspector(page), 'Reconnect').click();

  expect(sequenceFlows(await exportBpmn(page))).toEqual({
    ...sequenceFlows(before), ToDecision: ['Review', 'Revise'],
  });
  await undo(page).click();
  expect(await exportBpmn(page)).toBe(before);
  await expect(undo(page)).toBeDisabled();
});

test('multi-selection and cutting the owner do not restore an abandoned reconnect', async ({ page }) => {
  await page.goto('/');
  const before = await exportBpmn(page);
  await arm(page, reviewFlow(page));
  await button(elements(page), 'Request received Start Event').click({ modifiers: ['Shift'] });
  await expectOrdinaryConnect(page);
  await button(elements(page), 'Review request User Task').click({ modifiers: ['Shift'] });
  await button(inspector(page), 'Cut selection').click();
  await expect(reviewFlow(page)).toHaveCount(0);
  await expectOrdinaryConnect(page);
  await undo(page).click();
  await expect(reviewFlow(page)).toBeVisible();
  await expectOrdinaryConnect(page);
  expect(await exportBpmn(page)).toBe(before);
  await expect(undo(page)).toBeDisabled();
});

test('opening a replacement document clears reconnect even when it has the same edge ID', async ({ page }) => {
  await page.goto('/');
  const before = await exportBpmn(page);
  await arm(page, reviewFlow(page));
  await openBpmn(page, before);
  await reviewFlow(page).click();
  await expectOrdinaryConnect(page);
  expect(await exportBpmn(page)).toBe(before);
  await expect(undo(page)).toBeDisabled();
  await expect(redo(page)).toBeDisabled();
});

test('selecting a second DI representation of the same edge abandons reconnect', async ({ page }) => {
  await page.goto('/');
  const source = await readFile(new URL('./fixtures/data-associations.bpmn', import.meta.url), 'utf8');
  const first = source.match(/<d:BPMNEdge id="Keep1".*?<\/d:BPMNEdge>/)[0];
  await openBpmn(page, source.replace(first, first + first.replace('Keep1', 'KeepDuplicate')));
  await arm(page, button(elements(page), 'Keep Sequence Flow · Keep1'));
  await expect(field(page, 'From')).toHaveValue('Work');
  const other = button(elements(page), 'Keep Sequence Flow · KeepDuplicate');
  await other.click();
  await expect(other).toHaveAttribute('aria-pressed', 'true');
  await expectOrdinaryConnect(page);
  await expect(undo(page)).toBeDisabled();
});

test('changing diagrams resets a multi-source occurrence and rearming edits only the chosen reference', async ({ page }) => {
  await page.goto('/');
  const fixture = await readFile(new URL('./fixtures/data-associations.bpmn', import.meta.url), 'utf8');
  await openBpmn(page, fixture);
  const before = await exportBpmn(page);
  const edge = button(elements(page), 'Read Data Input Association');
  const occurrence = field(page, 'Source reference');
  await arm(page, edge);
  await occurrence.selectOption('0');
  await field(page, 'From').selectOption('Third');

  await page.getByRole('combobox', { name: 'Diagram', exact: true }).selectOption('Diagram2');
  await edge.click();
  await expectOrdinaryConnect(page);
  await expect(undo(page)).toBeDisabled();
  expect(await exportBpmn(page)).toBe(before);

  await arm(page, edge);
  await expect(occurrence).toHaveValue('');
  await expect(field(page, 'From')).toBeDisabled();
  await expect(field(page, 'To')).toHaveValue('Work');
  await occurrence.selectOption('1');
  await expect(field(page, 'From')).toHaveValue('Second');
  await field(page, 'From').selectOption('Third');
  await button(inspector(page), 'Reconnect').click();

  expect(readAssociationSources(await exportBpmn(page))).toEqual(['First', 'Third']);
  await undo(page).click();
  await expectOrdinaryConnect(page);
  expect(await exportBpmn(page)).toBe(before);
});

test('changing a source occurrence rejects a submit before its From value renders', async ({ page }) => {
  await page.goto('/');
  const fixture = await readFile(new URL('./fixtures/data-associations.bpmn', import.meta.url), 'utf8');
  await openBpmn(page, fixture);
  const before = await exportBpmnBytes(page);
  const occurrence = field(page, 'Source reference');
  const from = field(page, 'From');
  await arm(page, button(elements(page), 'Read Data Input Association'));
  await occurrence.selectOption('0');
  await from.selectOption('Third');

  // Submit in the same browser task, while From still belongs to occurrence 0.
  await occurrence.evaluate(choice => {
    choice.value = '1';
    choice.dispatchEvent(new Event('change', { bubbles: true }));
    choice.form.requestSubmit();
  });

  const after = await exportBpmnBytes(page);
  expect(after).toEqual(before);
  expect(readAssociationSources(after.toString('utf8'))).toEqual(['First', 'Second']);
  await expect(undo(page)).toBeDisabled();

  await expect(occurrence).toHaveValue('1');
  await expect(from).toHaveValue('Second');
  await from.selectOption('Third');
  await button(inspector(page), 'Reconnect').click();
  expect(readAssociationSources(await exportBpmn(page))).toEqual(['First', 'Third']);
  await undo(page).click();
  expect(await exportBpmnBytes(page)).toEqual(before);
  await expect(undo(page)).toBeDisabled();
});
