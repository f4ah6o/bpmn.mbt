import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

const japanese = '工事承認';
// Shift_JIS bytes from the XSD-validated reproduction, independent of TextDecoder.
const japaneseShiftJis = Buffer.from('8d488e968fb39446', 'hex');
const utf8Declaration = '<?xml version="1.0" encoding="UTF-8"?>';
const shiftDeclaration = '<?xml version="1.0" encoding="Shift_JIS"?>';
const body = `<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
 xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" targetNamespace="urn:encoding-test">
  <bpmn:process id="Approval">
    <bpmn:userTask id="Approve" name="${japanese}"/>
    <bpmn:task id="Review" name="Review"/>
  </bpmn:process>
  <bpmndi:BPMNDiagram id="D"><bpmndi:BPMNPlane id="Plane" bpmnElement="Approval">
    <bpmndi:BPMNShape id="Approve_di" bpmnElement="Approve"><dc:Bounds x="80" y="80" width="120" height="60"/></bpmndi:BPMNShape>
    <bpmndi:BPMNShape id="Review_di" bpmnElement="Review"><dc:Bounds x="230" y="80" width="120" height="60"/></bpmndi:BPMNShape>
  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
</bpmn:definitions>
`;

const source = (declaration = utf8Declaration) => declaration + '\n' + body;
const utf8 = Buffer.from(source());
const withLabelBytes = (declaration, label) => {
  const [before, after] = source(declaration).split(japanese);
  return Buffer.concat([Buffer.from(before, 'ascii'), label, Buffer.from(after, 'ascii')]);
};
const shiftJis = withLabelBytes(shiftDeclaration, japaneseShiftJis);
const utf8Bom = bytes => Buffer.concat([Buffer.from('efbbbf', 'hex'), bytes]);
function utf16(declaration, endian, bom = true) {
  const bytes = Buffer.from((bom ? '\uFEFF' : '') + source(declaration), 'utf16le');
  return endian === 'BE' ? bytes.swap16() : bytes;
}

const button = (page, name) => page.getByRole('button', { name, exact: true });
const title = (page, name) => page.getByRole('heading', { level: 1, name, exact: true });
const task = (page, id) => page.getByTestId('diagram').locator(`svg [data-element="${id}"]`);
const taskItem = (page, name) => button(page.getByRole('complementary', { name: 'Diagram elements' }), name + ' Task');
const diffView = page => page.getByLabel('Difference view');
const xmlDiff = page => page.locator('pre.xml-diff');
const upload = (page, picker, name, buffer) => page.getByLabel(picker, { exact: true })
  .setInputFiles({ name: name + '.bpmn', mimeType: 'application/xml', buffer });
const open = (page, name, buffer) => upload(page, 'Open BPMN', name, buffer);
const compare = (page, side, name, buffer) => upload(page, side + ' BPMN file', name, buffer);

async function renameReview(page, from, name) {
  await taskItem(page, from).click();
  await page.keyboard.press('F2');
  const input = page.getByRole('textbox', { name: 'Name', exact: true });
  await input.fill(name);
  await input.press('Enter');
  await expect(task(page, 'Review')).toContainText(name);
}

test('Open preserves a Shift_JIS name through an unrelated edit and a UTF-8 download and reopen', async ({ page }) => {
  await page.goto('/');
  await open(page, 'shift-jis', shiftJis);
  await expect(title(page, 'shift-jis')).toBeVisible();
  await expect(task(page, 'Approve')).toContainText(japanese);
  await renameReview(page, 'Review', 'Reviewed');

  const pendingDownload = page.waitForEvent('download');
  await button(page, 'BPMN ↓').click();
  const saved = await readFile(await (await pendingDownload).path());
  const decoded = new TextDecoder('utf-8', { fatal: true }).decode(saved);
  expect(decoded.startsWith(utf8Declaration)).toBe(true);
  expect(decoded).toContain(`name="${japanese}"`);
  expect(decoded).toContain('name="Reviewed"');

  await open(page, 'saved', saved);
  await expect(title(page, 'saved')).toBeVisible();
  await expect(task(page, 'Approve')).toContainText(japanese);
  await expect(task(page, 'Review')).toContainText('Reviewed');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('Compare decodes Shift_JIS on either side and retains the original XML declaration', async ({ page }) => {
  await page.goto('/');
  await button(page, 'Compare').click();
  for (const side of ['Before', 'After']) {
    const other = side === 'Before' ? 'After' : 'Before';
    await compare(page, side, side + '-shift', shiftJis);
    await compare(page, other, other + '-utf8', utf8);
    await expect(page.getByText(side + '-shift.bpmn', { exact: true })).toBeVisible();
    await expect(page.getByText(other + '-utf8.bpmn', { exact: true })).toBeVisible();
    await expect(page.locator('.summary-item strong')).toHaveText(['0', '0', '0', '0']);
    await diffView(page).selectOption('geometry');
    await expect(page.getByText('No geometry changes.')).toBeVisible();
    await diffView(page).selectOption('xml');
    const lines = (await xmlDiff(page).textContent()).split('\n');
    expect(lines.filter(line => /^[+-]/.test(line))).toEqual(side === 'Before'
      ? ['-' + shiftDeclaration, '+' + utf8Declaration]
      : ['-' + utf8Declaration, '+' + shiftDeclaration]);
    expect(lines.some(line => line.startsWith(' ') && line.includes(japanese))).toBe(true);
  }
});

test('Open accepts BOMs, XML whitespace and quoting, and UTF-8 without a declaration', async ({ page }) => {
  await page.goto('/');
  for (const [name, bytes] of [
    ['default-utf8', Buffer.from(body)],
    ['utf8-bom', utf8Bom(utf8)],
    ['utf16le-bom', utf16('<?xml version="1.0" encoding="UTF-16"?>', 'LE')],
    ['utf16be-bom', utf16('<?xml version="1.0" encoding="UTF-16BE"?>', 'BE')],
    ['utf16be-no-declaration', utf16('', 'BE')],
    ['shift-jis-xml-whitespace', withLabelBytes("<?xml\tversion = '1.0'\r\nencoding\t= 'sHiFt_JiS' standalone = 'no' ?>", japaneseShiftJis)],
    ['declaration-lookalikes', Buffer.from(
      '<?xml-stylesheet encoding="Shift_JIS"?>\n<!-- <?xml version="1.0" encoding="Shift_JIS"?> -->\n' +
      body.replace('targetNamespace=', 'encoding="Shift_JIS" targetNamespace='),
    )],
  ]) {
    await open(page, name, bytes);
    await expect(title(page, name)).toBeVisible();
    await expect(task(page, 'Approve')).toContainText(japanese);
    await expect(page.getByRole('alert')).toHaveCount(0);
  }
});

const failures = [
  ['invalid-shift-jis', withLabelBytes(shiftDeclaration, Buffer.from([0x82])), /decode BPMN XML as shift_jis/],
  ['invalid-utf8', withLabelBytes(utf8Declaration, Buffer.from([0xc3])), /decode BPMN XML as utf-8/],
  ['us-ascii', withLabelBytes('<?xml version="1.0" encoding="US-ASCII"?>', Buffer.from([0x80])), /Unsupported.*US-ASCII/],
  ['windows-31j', withLabelBytes('<?xml version="1.0" encoding="windows-31j"?>', Buffer.from('eee0', 'hex')), /Unsupported.*windows-31j/],
  ['utf8-bom-conflict', utf8Bom(Buffer.from(source(shiftDeclaration))), /conflicts with the utf-8 byte order mark/],
  ['utf16be-bom-conflict', utf16('<?xml version="1.0" encoding="UTF-16LE"?>', 'BE'), /conflicts with the utf-16be byte order mark/],
  ['truncated-utf16', utf16('<?xml version="1.0" encoding="UTF-16"?>', 'LE').subarray(0, -1), /decode BPMN XML as utf-16le/],
  ['utf16-without-bom', utf16('<?xml version="1.0" encoding="UTF-16LE"?>', 'LE', false), /decode BPMN XML as utf-8/],
  ['utf16-label-without-bom', Buffer.from(source('<?xml version="1.0" encoding="UTF-16"?>')), /UTF-16 BPMN XML requires a byte order mark/],
  ['bad-label', Buffer.from(source('<?xml version="1.0" encoding=" UTF-8"?>')), /Invalid BPMN XML declaration/],
  ['wrong-case', Buffer.from(source('<?xml version="1.0" Encoding="Shift_JIS"?>')), /Invalid BPMN XML declaration/],
  ['non-xml-whitespace', Buffer.from(source('<?xml\u00a0version="1.0" encoding="Shift_JIS"?>')), /InvalidSyntax/],
  ['invalid-declaration-tail', withLabelBytes('<?xml version="1.0" encoding="Shift_JIS" junk="yes"?>', japaneseShiftJis), /Invalid BPMN XML declaration/],
  ['late-declaration', Buffer.from(body + shiftDeclaration), /InvalidSyntax/],
];

test('Open alerts on invalid encoding input and retains the dirty document, selection, and history', async ({ page }) => {
  await page.goto('/');
  await open(page, 'working', utf8);
  await expect(title(page, 'working')).toBeVisible();
  await renameReview(page, 'Review', 'Draft');
  await renameReview(page, 'Draft', 'Second edit');
  await button(page, 'Undo').click();
  const selected = taskItem(page, 'Draft');
  await expect(selected).toHaveAttribute('aria-pressed', 'true');

  for (const [name, bytes, message] of failures) {
    await open(page, name, bytes);
    await expect(page.getByRole('alert')).toHaveText(message);
    await expect(title(page, 'working')).toBeVisible();
    await expect(task(page, 'Approve')).toContainText(japanese);
    await expect(selected).toHaveAttribute('aria-pressed', 'true');
    await expect(button(page, 'Undo')).toBeEnabled();
    await expect(button(page, 'Redo')).toBeEnabled();
    await button(page, 'Dismiss error').click();
  }

  await button(page, 'Redo').click();
  await expect(task(page, 'Review')).toContainText('Second edit');
  await button(page, 'Undo').click();
  await expect(task(page, 'Review')).toContainText('Draft');
  await button(page, 'Undo').click();
  await expect(taskItem(page, 'Review')).toBeVisible();
});

test('Rejected encodings preserve the accepted Compare pair and view, including through global Open', async ({ page }) => {
  await page.goto('/');
  await button(page, 'Compare').click();
  await compare(page, 'Before', 'accepted-before', shiftJis);
  await compare(page, 'After', 'accepted-after', utf8);
  await diffView(page).selectOption('xml');
  await expect(xmlDiff(page)).toContainText(shiftDeclaration);
  const acceptedDiff = await xmlDiff(page).textContent();

  for (const [index, [name, bytes, message]] of failures.entries()) {
    const side = index % 2 === 0 ? 'Before' : 'After';
    await compare(page, side, name, bytes);
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(message);
    await expect(page.getByText('accepted-before.bpmn', { exact: true })).toBeVisible();
    await expect(page.getByText('accepted-after.bpmn', { exact: true })).toBeVisible();
    await expect(diffView(page)).toHaveValue('xml');
    expect(await xmlDiff(page).textContent()).toBe(acceptedDiff);
  }

  const [name, bytes, message] = failures[0];
  await open(page, name, bytes);
  const openAlert = page.getByRole('alert').filter({ has: button(page, 'Dismiss error') });
  await expect(openAlert).toHaveText(message);
  await expect(button(page, 'Compare')).toHaveAttribute('aria-pressed', 'true');
  await expect(diffView(page)).toHaveValue('xml');
  expect(await xmlDiff(page).textContent()).toBe(acceptedDiff);
});
