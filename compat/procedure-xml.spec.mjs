import {test,expect} from '@playwright/test';

test('read linear steps by connectivity and restore local bounds',async ({page})=>{
  await page.route('**/*',route=>route.request().url().endsWith('/procedure-xml.mjs')
    ? route.fulfill({path:'dist/bindings/procedure-xml.mjs',contentType:'text/javascript'})
    : route.fulfill({body:'<html></html>',contentType:'text/html'}));
  await page.goto('/');
  expect(await page.evaluate(async()=>{
    const {procedureXml,readProcedureXml}=await import('/procedure-xml.mjs');
    const {body,diagram}=procedureXml('P',[{id:'A',nextLabel:'a & b'},{id:'B',x:95,y:300}]);
    const doc=new DOMParser().parseFromString(`<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:di="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:d="http://www.omg.org/spec/DD/20100524/DI"><subProcess id="P">${body}</subProcess>${diagram}</definitions>`,'application/xml');
    const sub=doc.querySelector('subProcess');
    sub.prepend(sub.lastElementChild);
    sub.prepend(doc.getElementById('B'));
    const result=readProcedureXml(sub).steps.map(s=>[s.id,s.x,s.y,s.nextLabel ?? null]);
    sub.querySelector('sequenceFlow').setAttribute('targetRef','A');
    return [result,readProcedureXml(sub)];
  })).toEqual([[['A',50,80,'a & b'],['B',95,300,null]],null]);
});
