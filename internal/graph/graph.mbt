///|
using @model_ops {children_of, has_child, attr, is_a, kind}

///|
using @model {type Document}

///|
pub fn is_edge(entry : @model.Entry) -> Bool {
  kind(entry, "SequenceFlow") ||
  kind(entry, "MessageFlow") ||
  kind(entry, "Association")
}

///|
pub fn data_association(entry : @model.Entry) -> Bool {
  kind(entry, "DataInputAssociation") || kind(entry, "DataOutputAssociation")
}

///|
pub fn reference_child(
  doc : Document,
  entry : @model.Entry,
  name : String,
) -> @model.Entry? {
  doc
  .children(entry)
  .iter()
  .find_first(fn(child) {
    child.node.uri == @model.bpmn && child.node.name_part == name
  })
}

///|
pub fn edge_endpoints(
  doc : Document,
  edge : @model.Entry,
) -> (@model.Entry?, @model.Entry?) {
  fn child_ref(name : String) -> @model.Entry? {
    reference_child(doc, edge, name).bind(fn(child) {
      doc.resolve(child, child.node.text().trim().to_owned())
    })
  }
  if kind(edge, "DataInputAssociation") {
    (child_ref("sourceRef"), doc.parent(edge))
  } else if kind(edge, "DataOutputAssociation") {
    (doc.parent(edge), child_ref("targetRef"))
  } else if is_edge(edge) {
    (
      doc.resolve(edge, attr(edge, "sourceRef")),
      doc.resolve(edge, attr(edge, "targetRef")),
    )
  } else {
    (None, None)
  }
}

///|
pub fn drawable(doc : Document, entry : @model.Entry) -> Bool {
  is_a(doc, entry, "FlowNode") ||
  is_edge(entry) ||
  [
    "bpmn:Participant", "bpmn:Lane", "bpmn:TextAnnotation", "bpmn:Group", "bpmn:DataObjectReference",
    "bpmn:DataStoreReference", "bpmn:DataInputAssociation", "bpmn:DataOutputAssociation",
  ].contains(entry.kind)
}

///|
pub struct Connections {
  incoming : Map[Int32, Array[@model.Entry]]
  outgoing : Map[Int32, Array[@model.Entry]]
}

///|
fn record_connection(
  map : Map[Int32, Array[@model.Entry]],
  index : Int32,
  flow : @model.Entry,
) -> Unit {
  let items = map.get(index).unwrap_or([])
  items.push(flow)
  map[index] = items
}

///|
pub fn connections(
  references : Array[@model.Reference],
  from_endpoints~ : Bool = false,
) -> Connections {
  let result = { incoming: {}, outgoing: {}, }
  for reference in references {
    guard reference.descriptor.uri == @model.bpmn &&
      reference.target is Some(target) else {
      continue
    }
    if from_endpoints {
      if !kind(reference.owner, "SequenceFlow") {
        continue
      }
      if reference.property == "sourceRef" {
        record_connection(result.outgoing, target.index, reference.owner)
      }
      if reference.property == "targetRef" {
        record_connection(result.incoming, target.index, reference.owner)
      }
    } else {
      if reference.property == "outgoing" {
        record_connection(result.outgoing, reference.owner.index, target)
      }
      if reference.property == "incoming" {
        record_connection(result.incoming, reference.owner.index, target)
      }
    }
  }
  result
}

///|
pub fn event_defs(doc : Document, entry : @model.Entry) -> Array[@model.Entry] {
  let defs = children_of(doc, entry, "EventDefinition")
  for r in doc.references_from(entry) {
    if r.descriptor.uri == @model.bpmn &&
      r.property == "eventDefinitionRef" &&
      r.target is Some(target) {
      defs.push(target)
    }
  }
  defs
}

///|
pub fn has_condition(entry : @model.Entry) -> Bool {
  has_child(entry, "conditionExpression")
}
