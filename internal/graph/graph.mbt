///|
using @model_ops {children_of, has_child, is_a, kind}

///|
using @model {type Document}

///|
pub fn is_edge(entry : @model.Entry) -> Bool {
  kind(entry, "SequenceFlow") ||
  kind(entry, "MessageFlow") ||
  kind(entry, "Association")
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
