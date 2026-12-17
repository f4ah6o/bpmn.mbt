import { test, expect } from '@playwright/test';
import { evaluateXPath } from '../bindings/xpath.mjs';

// Match the JSON projection to a real XML tree, then use Chromium as an
// independent XPath 1.0 implementation. Both sides run the same source.
test('XPath axes, predicates and conversions agree with the browser over a common tree', async ({ page }) => {
  const xml = '<order><line sku="A"><qty>1</qty></line><line sku="B"><qty>5</qty></line><line sku="A"><qty>3</qty></line></order>';
  const data = { order: { line: [
    { '@sku': 'A', qty: 1 }, { '@sku': 'B', qty: 5 }, { '@sku': 'A', qty: 3 },
  ] } };
  const queries = [
    'sum(//line[@sku="A"]/qty)', 'count(//line[qty > 2])',
    'sum(/order/line[position() mod 2 = 1]/qty)',
    'count(//qty/parent::line)', 'count(//qty/ancestor-or-self::*)',
    'count(//line/ancestor::order)', 'count(//line/self::line)',
    'count(//line/descendant-or-self::node())',
    'string(//line[3]/preceding-sibling::*[1])',
    'string((//line[3]/preceding-sibling::*)[1])',
    'number(//line[2]/following-sibling::line/qty)',
    'string(//qty[1]/following::line[1]/@sku)',
    'number(//line[last()]/preceding::qty[1])',
    'count(descendant::line/attribute::sku)',
    'count(//line/qty | //line/qty)', 'string((//line[3] | //line[1])/qty)',
    'number(//line[2]/child::qty/text())', 'name(//line/qty/..)',
    'string(//line[1]/qty/../@sku)', 'string(//order)',
    'string(//line[1]/@sku | //qty)', 'local-name(//qty)',
    'boolean(//missing)', 'not(//qty[. > 5])',
    '//qty = 1 and //qty != 1', '//qty < //qty', '//qty = true()',
    '//qty[. = 3] = //line[3]/qty', 'count(//line[not(@sku="B")])',
    'substring("12345",1.5,2.6)', 'translate("abc","aba","XYZ")',
    'normalize-space("  a    b  ")',
  ];
  const expected = await page.evaluate(({ xml, queries }) => {
    const tree = new DOMParser().parseFromString(xml, 'application/xml');
    return queries.map(source => {
      const result = tree.evaluate(source, tree, null, XPathResult.ANY_TYPE, null);
      switch (result.resultType) {
        case XPathResult.NUMBER_TYPE: return result.numberValue;
        case XPathResult.BOOLEAN_TYPE: return result.booleanValue;
        case XPathResult.STRING_TYPE: return result.stringValue;
        default: throw new Error('expected scalar result');
      }
    });
  }, { xml, queries });
  queries.forEach((query, index) => expect(evaluateXPath(query, data), query).toEqual(expected[index]));
});
