///|
/// Keep inherited XSD properties before subtype-specific content.
fn insert_io(
  parent : @tree.Element,
  node : @tree.Element,
  role : String,
) -> Unit {
  let order = [
    "documentation", "extensionElements", "auditing", "monitoring", "categoryValueRef",
    "incoming", "outgoing", "ioSpecification", "property", "dataInput", "dataOutput",
    "dataInputAssociation", "dataOutputAssociation", "inputSet", "outputSet", "dataInputRefs",
    "dataOutputRefs",
  ]
  let rank = order.search_by(n => n == role).unwrap()
  let index = parent.content
    .search_by(item => {
      match item {
        @tree.Child(child) if child.uri == @model.bpmn =>
          order.search_by(n => n == child.name_part).unwrap_or(order.length()) >
          rank
        _ => false
      }
    })
    .unwrap_or(parent.content.length())
  parent.content.insert(index, @tree.Child(node))
}

///|
fn create_association(
  doc : @model.Document,
  plane : @model.Entry,
  flow_id : String,
  source : @model.Entry,
  target : @model.Entry,
  input : Bool,
) -> Unit raise @model.Failure {
  available(doc, flow_id)
  let (data, owner) = if input { (source, target) } else { (target, source) }
  let activity = @model_ops.is_a(doc, owner, "Activity")
  let event = if input { "ThrowEvent" } else { "CatchEvent" }
  guard (activity || @model_ops.is_a(doc, owner, event)) &&
    @model_ops.is_a(doc, data, "ItemAwareElement") &&
    flow_scope(doc, owner) is Some(scope) &&
    flow_scope(doc, data) == Some(scope) &&
    in_plane(doc, plane, owner) &&
    in_plane(doc, plane, data) else {
    raise @model_ops.fail(
      "invalid-containment",
      "Connect a data item to a compatible activity or event in the same scope",
      id=flow_id,
    )
  }
  let port_id = match association_ports(doc, owner, input) {
    [port] if port.id() is Some(key) &&
      @model_ops.required(doc, key).index == port.index => key
    [] => {
      let spec = if activity {
        match @model_ops.children_of(doc, owner, "InputOutputSpecification") {
          [entry] => entry.node
          [] => {
            let spec = @model_ops.model_node("ioSpecification")
            spec.append(@model_ops.model_node("inputSet"))
            spec.append(@model_ops.model_node("outputSet"))
            insert_io(owner.node, spec, "ioSpecification")
            spec
          }
          _ =>
            raise @model_ops.fail(
              "invalid-data-port",
              "Ambiguous IO specification",
              id=flow_id,
            )
        }
      } else {
        owner.node
      }
      let role = if input { "dataInput" } else { "dataOutput" }
      let group = if input { "inputSet" } else { "outputSet" }
      let port = @model_ops.model_node(role)
      let key = @di.fresh_id(doc, {}, flow_id + "_port")
      port.set("id", key)
      insert_io(spec, port, role)
      let sets = spec.content.filter_map(item => {
        match item {
          @tree.Child(child) if child.uri == @model.bpmn &&
            child.name_part == group => Some(child)
          _ => None
        }
      })
      let set = match sets {
        [one] => one
        [] => {
          let one = @model_ops.model_node(group)
          insert_io(spec, one, group)
          one
        }
        _ =>
          raise @model_ops.fail(
            "invalid-data-port",
            "Cannot infer an IO set",
            id=flow_id,
          )
      }
      let ref_node = @model_ops.model_node(role + "Refs")
      ref_node.set_text(key)
      insert_io(set, ref_node, role + "Refs")
      key
    }
    _ =>
      raise @model_ops.fail(
        "invalid-data-port",
        "Cannot infer a unique port",
        id=flow_id,
      )
  }
  let role = if input {
    "dataInputAssociation"
  } else {
    "dataOutputAssociation"
  }
  let association = @model_ops.model_node(role)
  association.set("id", flow_id)
  let from = @model_ops.model_node("sourceRef")
  from.set_text(if input { @model_ops.id(data) } else { port_id })
  association.append(from)
  let to = @model_ops.model_node("targetRef")
  to.set_text(if input { port_id } else { @model_ops.id(data) })
  association.append(to)
  insert_io(owner.node, association, role)
  reroute_connection(
    doc,
    plane,
    flow_id,
    @model_ops.id(source),
    @model_ops.id(target),
    false,
    false,
  )
}
