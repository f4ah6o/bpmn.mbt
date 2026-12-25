import { test, expect } from '@playwright/test';
const file='compat/fixtures/BFV-001.bpmn';
test('Business Flow projects the same model in Viewer and Compare',async({page})=>{
  await page.goto('/');
  const mode=name=>page.getByRole('button',{name,exact:true}).click();
  const profile=value=>page.getByLabel('Display profile').selectOption(value);
  await mode('Viewer');
  await page.getByLabel('Open BPMN').setInputFiles(file);
  await profile('business-flow');
  const diagram=page.getByTestId('business-flow');
  await expect(page.getByText('Human 6 · Automatic 1')).toBeVisible();
  await expect(diagram.locator('[data-node]')).toHaveCount(8);
  await expect(diagram.locator('[data-node="S"]')).toHaveAttribute('transform','translate(370 372)');
  await expect(diagram.locator('[data-lane="L1"] rect').first()).toHaveAttribute('fill','#eaf7f5');
  const read=diagram.locator('[data-edge="RS"] text');
  await expect(read).toHaveAttribute('x','676');
  await expect(read).toHaveAttribute('y','349');
  await page.evaluate(()=>document.fonts.ready);
  const original=await diagram.screenshot();
  await diagram.locator('[data-node="T1"]').click();
  await expect(diagram.locator('[data-node]')).toHaveCount(9);
  await mode('Collapse procedures');
  expect(await diagram.screenshot()).toEqual(original);
  await profile('standard');
  await expect(diagram).toHaveCount(0);
  await mode('Compare');
  await page.getByLabel('Before BPMN file').setInputFiles(file);
  await page.getByLabel('After BPMN file').setInputFiles(file);
  await profile('business-flow');
  await expect(diagram).toHaveCount(2);
  await expect(page.getByText('Human 6 · Automatic 1')).toHaveCount(2);
});

test('Comparison guides, material changes and aligned expansion',async({page})=>{
  const {readFileSync}=await import('node:fs');
  await page.goto('/');
  await page.getByRole('button',{name:'Compare',exact:true}).click();
  await page.getByLabel('Before BPMN file').setInputFiles(file);
  await page.getByLabel('After BPMN file').setInputFiles({name:'B.bpmn',mimeType:'application/xml',buffer:Buffer.from(readFileSync(file,'utf8').replace('Data Store A','Data Store C'))});
  await page.getByLabel('Display profile').selectOption('business-flow');
  const diagrams=page.getByTestId('business-flow');
  await expect(diagrams.locator('[data-node][data-change="modified"]')).toHaveCount(2);
  await expect(diagrams.locator('[data-guide]')).toHaveCount(12);
  const bridge=page.locator('[data-guide-bridge] line');
  const connected=async()=>{
    await expect(bridge).toHaveCount(6);
    await expect.poll(()=>bridge.evaluateAll(lines=>{
      const panes=[...document.querySelectorAll('.flow-view')];
      return lines.every((line,i)=>{
        const [a,b]=panes.map(p=>p.querySelectorAll('[data-guide]')[i].getBoundingClientRect());
        const box=line.getBoundingClientRect();
        return box.width>0 && Math.abs(box.left-a.right)<1 && Math.abs(box.right-b.left)<1 &&
          Math.abs(box.top-a.top)<1 && Math.abs(box.top-b.top)<1;
      });
    })).toBe(true);
  };
  await connected();
  await page.setViewportSize({width:1120,height:820});
  await connected();
  await page.getByLabel('Align rows and show guides').uncheck();
  await expect(bridge).toHaveCount(0);
  await expect(diagrams.locator('[data-guide]')).toHaveCount(0);
  await page.getByLabel('Highlight changes').uncheck();
  await expect(diagrams.locator('[data-change]')).toHaveCount(0);
  await page.getByLabel('Expand procedures').check();
  await expect(diagrams.first().locator('[data-node]')).toHaveCount(11);
});

test('Open an authored procedure and return to the parent',async({page})=>{
  await page.goto('/');
  const xml='<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test"><process id="P"><subProcess id="X" name="Procedure"><task id="A" name="Task A"/></subProcess></process></definitions>';
  await page.getByRole('button',{name:'Viewer',exact:true}).click();
  await page.getByLabel('Open BPMN').setInputFiles({name:'P.bpmn',mimeType:'application/xml',buffer:Buffer.from(xml)});
  await page.getByLabel('Display profile').selectOption('business-flow');
  const diagram=page.getByTestId('business-flow');
  await diagram.locator('[data-node="X"]').click();
  await page.getByRole('button',{name:'Open procedure'}).click();
  await expect(diagram.locator('[data-node="A"]')).toHaveCount(1);
  await page.getByRole('button',{name:'Back to parent'}).click();
  await expect(diagram.locator('[data-node="X"]')).toHaveCount(1);
});

test('Business Flow renders configured icons and locates diagnostics',async({page})=>{
  await page.goto('/');
  await page.getByRole('button',{name:'Viewer',exact:true}).click();
  const xml='<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bf="https://github.com/f4ah6o/bpmn.mbt/business-flow/1" targetNamespace="urn:test"><process id="P"><task id="A"><extensionElements><bf:view icon="printer"/></extensionElements></task><dataObject id="D"/></process></definitions>';
  await page.getByLabel('Open BPMN').setInputFiles({name:'P.bpmn',mimeType:'application/xml',buffer:Buffer.from(xml)});
  await page.getByLabel('Display profile').selectOption('business-flow');
  const diagram=page.getByTestId('business-flow');
  await expect(diagram.locator('[data-icon="printer"]')).toHaveCount(1);
  await page.getByRole('button',{name:/ambiguous-medium/}).click();
  await expect(diagram.locator('[data-node="D"]')).toHaveCSS('outline-style','solid');
});

test('Localized procedure dialog and text sizing', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button',{name:'Viewer',exact:true}).click();
  await page.getByLabel('Open BPMN').setInputFiles(file);
  await page.getByLabel('Display profile').selectOption('business-flow');
  await page.getByLabel('Language',{exact:true}).selectOption('ja');
  await page.getByRole('slider',{name:/文字サイズ/}).press('End');
  const node=page.getByTestId('business-flow').locator('[data-node="T3"]');
  await expect(node.locator("text[font-size='24']").first()).toBeVisible();
  await node.locator('[data-procedure]').click();
  await expect(page.getByRole('dialog').locator('li')).toHaveText(['Task 3','Task 4','Task 5']);
  await page.getByText('上位図へ戻る').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Comparison zoom and two-way scrolling work without guide overlays', async ({page}) => {
  await page.goto('/');
  const press = name => page.getByRole('button',{name,exact:true}).click();
  await press('Compare');
  for (const side of ['Before','After']) await page.getByLabel(side+' BPMN file').setInputFiles(file);
  await page.getByLabel('Display profile').selectOption('business-flow');
  await page.getByLabel('Align rows and show guides').uncheck();
  const panes = page.locator('.compare-files .flow-view');
  const widths = () => panes.locator('svg').evaluateAll(nodes => nodes.map(n=>n.getBoundingClientRect().width));
  const initial = await widths();
  expect(initial).toHaveLength(2);
  await press('Zoom in both');
  (await widths()).forEach((w,i)=>expect(w).toBeGreaterThan(initial[i]));
  await panes.first().evaluate(e=>e.scrollLeft=30);
  await expect.poll(()=>panes.last().evaluate(e=>e.scrollLeft)).toBe(30);
  await panes.last().evaluate(e=>e.scrollLeft=0);
  await expect.poll(()=>panes.first().evaluate(e=>e.scrollLeft)).toBe(0);
  await press('Zoom out both');
  expect(await widths()).toEqual(initial);
  await press('Zoom in both');
  await press('Fit both');
  expect(await widths()).toEqual(initial);
});

test('shared comparison opens without uploading local files', async ({page}) => {
  await page.goto('/');
  const press = name => page.getByRole('button',{name,exact:true}).click();
  await press('Compare');
  const load = async () => {
    for (const side of ['Before','After']) await page.getByLabel(side+' BPMN file').setInputFiles(file);
  };
  await load();
  await page.getByLabel('Display profile').selectOption('business-flow');
  await press('Zoom in both');
  await page.getByLabel('Highlight changes').uncheck();
  await press('Copy comparison link');
  const url=await page.getByLabel(/Copied link|Comparison link/).inputValue();
  expect(url).not.toContain('BFV-001');
  await page.goto(url);
  await page.reload();
  await expect(page.getByText(/Shared comparison settings/)).toBeVisible();
  await load();
  await expect(page.getByLabel('Highlight changes')).not.toBeChecked();
  await expect(page.locator('output').filter({hasText:'110%'})).toBeVisible();
  await expect(page.getByText(/differ from the shared/)).toHaveCount(0);
});
