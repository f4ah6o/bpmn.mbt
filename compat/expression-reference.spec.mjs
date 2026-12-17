import { test, expect } from '@playwright/test';
import { evaluateExpressions } from '../dist/bindings/expressions.mjs';

// XPath 1.0, sections 3 and 4. The browser evaluator has no variable
// resolver. Bind the numeric inputs as literals on the reference side.
test('conditional results agree with native XPath on scalar samples', async ({ page }) => {
  const samples = [-5, 0, 0.25, 1, 3, 9, 10, 10.5, 19, 30];
  const tests = [
    '$x >= 10', '$x + 1 = 11', '$x < 1 or $x >= 10 and $x != 19',
    'not($x < 0) and $x mod 2 = 1', '($x + 5) * 2 > 11',
    '$x div 2 >= 5', 'boolean($x)', 'round($x) = 11',
    'floor($x) = 10', 'ceiling($x) = 1', 'number(" 10 ") = $x',
    'string-length("total") = $x', 'contains("abc", "b") and $x != 0',
    'starts-with("invoice", "inv") or $x = 5',
  ];
  const reference = await page.evaluate(({ tests, samples }) => {
    const doc = new DOMParser().parseFromString('<sample/>', 'application/xml');
    return tests.map(expr => samples.map(x => {
      const literal = expr.replaceAll('$x', '(' + x + ')');
      return doc.evaluate(literal, doc, null, XPathResult.BOOLEAN_TYPE, null).booleanValue;
    }));
  }, { tests, samples });
  for (const [i, source] of tests.entries()) {
    const xml = `<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:test">
      <process id="p"><task id="a"/><task id="b"/><task id="c"/>
        <sequenceFlow id="f" sourceRef="a" targetRef="b">
          <conditionExpression><![CDATA[${source}]]></conditionExpression>
        </sequenceFlow><sequenceFlow id="g" sourceRef="a" targetRef="c"/>
      </process></definitions>`;
    for (const [j, x] of samples.entries()) {
      const rows = evaluateExpressions({ xml }, { x });
      expect(rows, source).toHaveLength(1);
      expect(rows[0], source + ' at ' + x).toMatchObject({
        element_id: 'f', status: 'evaluated', value: reference[i][j],
      });
    }
  }
});
