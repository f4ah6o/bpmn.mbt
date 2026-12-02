function descend(node, visit, owner) {
  visit(node, owner);
  for (const property of node.$descriptor.properties ?? []) {
    if (property.isAttr || property.isReference || property.isVirtual || property.isBody) continue;
    const children = property.isMany ? node.get(property.name) : [node.get(property.name)];
    for (const child of children ?? []) {
      if (child?.$descriptor) descend(child, visit, node);
    }
  }
}

export function upstreamProjection(root) {
  const elements = [];
  const references = [];
  descend(root, (node, parent) => {
    if (!node.id || node.$descriptor.isGeneric) return;
    elements.push([node.id, node.$type, parent?.id ?? '', node.name ?? ''].join('|'));
    for (const property of node.$descriptor.properties) {
      if (!property.isReference || property.isVirtual) continue;
      const values = property.isMany ? node.get(property.name) : [node.get(property.name)];
      for (const target of values)
        if (target?.id) references.push([node.id, property.name, target.id].join('|'));
    }
  });
  return { elements: elements.sort(), references: references.sort() };
}

export function localProjection(document) {
  const { elements, references } = document.model;
  return {
    elements: elements
      .filter((e) => e.id && e.type_name)
      .map((e) =>
        [
          e.id,
          e.type_name,
          elements[e.parent]?.id ?? '',
          e.attributes.find((attr) => attr.name === 'name' && attr.uri === '')?.value ?? '',
        ].join('|'),
      )
      .sort(),
    references: references
      .flatMap((r) => {
        const owner = elements[r.owner]?.id;
        const target = elements[r.target]?.id;
        return owner && target ? [[owner, r.property, target].join('|')] : [];
      })
      .sort(),
  };
}
