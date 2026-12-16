import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Parser } from 'saxen';
import { modelCatalog, modelType, availableChildren } from '@f12o/bpmn/catalog';

// Read the installed XSD directly; omitted declarations must fail even when
// both the generated command tables and the UI metadata omit the same field.
test('catalog preserves XSD declarations, inheritance, defaults and enumerations', () => {
  const kinds = new Set();
  const enumerations = new Map();
  for (const file of ['BPMN20.xsd', 'Semantic.xsd']) {
    const parser = new Parser();
    let type;
    let enumeration;
    let direct;
    parser.on('openTag', (tag, attributes) => {
      const attrs = attributes();
      if (tag === 'xsd:complexType') {
        type = modelCatalog[attrs.name];
        assert(type, attrs.name);
        kinds.add(type.kind);
        assert.equal(type.abstract, attrs.abstract === 'true', type.kind);
        direct = new Set();
      } else if (tag === 'xsd:extension') {
        assert.equal(type.base, attrs.base);
      } else if (tag === 'xsd:attribute') {
        direct.add(attrs.name);
        const attr = type.attributes.find(a => a.name === attrs.name);
        assert(attr, type.kind + '.' + attrs.name);
        assert.equal(attr.type, attrs.type);
        assert.equal(attr.required, attrs.use === 'required');
        assert.equal(attr.defaultValue, attrs.default);
      } else if (tag === 'xsd:simpleType' && attrs.name) {
        enumeration = [];
        enumerations.set(attrs.name, enumeration);
      } else if (tag === 'xsd:union') {
        // anyURI unions admit arbitrary URIs, not just the listed constants.
        enumeration = undefined;
      } else if (tag === 'xsd:enumeration') {
        enumeration?.push(attrs.value);
      }
    });
    parser.on('closeTag', tag => {
      if (tag !== 'xsd:complexType') return;
      const inherited = modelCatalog[type.base]?.attributes ?? [];
      for (const field of inherited) assert.deepEqual(type.attributes.find(a => a.name === field.name), field);
      assert.equal(type.attributes.length, inherited.length + direct.size, type.kind);
    });
    parser.on('error', error => { throw error; });
    parser.parse(readFileSync(new URL('../node_modules/bpmn-moddle/resources/bpmn/xsd/' + file, import.meta.url), 'utf8'));
  }
  assert.deepEqual(new Set(Object.keys(modelCatalog).filter(kind => !kind.startsWith('xsd:'))), kinds);
  for (const type of Object.values(modelCatalog)) {
    for (const attr of type.attributes) {
      if (enumerations.has(attr.type)) assert.deepEqual(attr.values, enumerations.get(attr.type));
    }
  }
});

test('all semantic child slots resolve, enforce their shared bounds and expose immutable metadata', () => {
  const tags = new Set();
  for (const type of Object.values(modelCatalog)) {
    assert(Object.isFrozen(type));
    assert(Object.isFrozen(type.attributes));
    assert(Object.isFrozen(type.children));
    for (const child of type.children) {
      tags.add(child.tag);
      assert.equal(modelType(child.tag, type.kind)?.kind, child.kind);
      if (child.max === null) continue;
      const available = availableChildren(type.kind, Array(child.max).fill(child.tag));
      assert(!available.some(sibling => sibling.slot === child.slot), type.kind + '.' + child.slot);
    }
  }
  assert.equal(tags.size, 170);
  assert.throws(() => { modelType('task').attributes[0].name = 'bad'; }, TypeError);
  assert.equal(modelType('dataInputRefs', 'tInputSet').textRequired, true);
  assert.equal(modelType('script', 'tScriptTask').text, true);
  assert.equal(modelType('task').text, false);
});

test('resource assignment excludes a separate role reference and its dependent bindings', () => {
  for (const kind of ['tResourceRole', 'tPerformer', 'tHumanPerformer', 'tPotentialOwner']) {
    const choices = tags => availableChildren(kind, tags).map(child => child.tag).filter(tag => tag.startsWith('resource'));
    assert.deepEqual(choices([]), ['resourceRef', 'resourceAssignmentExpression']);
    assert.deepEqual(choices(['resourceAssignmentExpression']), []);
    assert.deepEqual(choices(['resourceRef']), ['resourceParameterBinding']);
    assert.deepEqual(choices(['resourceRef', 'resourceParameterBinding']), ['resourceParameterBinding']);
  }
});

const tags = (children) => children.map((child) => child.tag);

test('abstract partitionElement metadata requires and supports xsiType resolution', () => {
  assert.ok(Object.hasOwn(modelCatalog, 'tLane'));
  const info = modelType('partitionElement', 'tLane');
  assert.equal(info?.kind, 'tBaseElement');
  assert.equal(info?.abstract, true);
  assert.ok(info.xsiTypes.includes('tDataAssociation'));
  assert.equal(modelType('partitionElement', 'tLane', 'tDataAssociation')?.kind, 'tDataAssociation');
});

test('exclusive choice children are all hidden once one choice exists', () => {
  const timer = ['timeDate', 'timeCycle', 'timeDuration'];
  for (const tag of timer) {
    assert.ok(tags(availableChildren('tTimerEventDefinition')).includes(tag));
    const remaining = tags(availableChildren('tTimerEventDefinition', [tag]));
    assert.deepEqual(remaining.filter((child) => timer.includes(child)), []);
  }

  const loops = ['standardLoopCharacteristics', 'multiInstanceLoopCharacteristics'];
  for (const tag of loops) assert.ok(tags(availableChildren('tTask')).includes(tag));
  const remaining = tags(availableChildren('tTask', ['standardLoopCharacteristics']));
  assert.deepEqual(remaining.filter((child) => loops.includes(child)), []);
});

test('condition is contextual; invalid, namespaced, and foreign names are rejected', () => {
  assert.equal(modelType('condition', 'tConditionalEventDefinition')?.kind, 'tExpression');
  assert.equal(modelType('condition', 'tComplexBehaviorDefinition')?.kind, 'tFormalExpression');
  assert.equal(modelType('constructor'), undefined);
  assert.equal(modelType('bpmn:standardLoopCharacteristics', 'tTask'), undefined);
  assert.equal(modelType('partitionElement', 'tLane', 'xsd:string'), undefined);
  assert.equal(modelType('partitionElement', 'tLane', 'other:tDataAssociation'), undefined);
  assert.ok(tags(availableChildren('tTask')).every((tag) => !tag.includes(':')));
});
