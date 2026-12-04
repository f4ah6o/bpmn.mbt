///|
fn builtin_group_declaration(
  doc : Document,
  name : String,
  tag : String,
) -> Bool {
  let key = "bpmn:" + name
  let uri = @model.bpmn
  // Matching registry keys alone cannot distinguish a descriptor replacement.
  doc.registry.type_for(uri, tag) == key &&
  doc.registry.xsi_type(uri, "t" + name) == Some(key) &&
  !doc.extensions.any(descriptor => {
    guard descriptor is Object(fields) &&
      fields.get("types") is Some(Array(types)) else {
      return false
    }
    let bpmn_prefix = fields.get("prefix") is Some(String("bpmn"))
    types.any(entry => {
      guard entry is Object(fields) &&
        fields.get("name") is Some(String(type_name)) else {
        return false
      }
      type_name == key || (bpmn_prefix && type_name == name)
    })
  })
}

///|
fn standard_group_task(doc : Document, task : @model.Entry) -> Bool {
  guard task.kind.split_once(":") is Some((prefix, task_name)) &&
    prefix == "bpmn" else {
    return false
  }
  let name = task_name.to_owned()
  let tag = task.node.name_part
  guard task.node.uri == @model.bpmn &&
    task.property == "flowElements" &&
    name
    is ("Task"
    | "UserTask"
    | "ServiceTask"
    | "ManualTask"
    | "ScriptTask"
    | "BusinessRuleTask"
    | "SendTask"
    | "ReceiveTask") else {
    return false
  }
  let concrete_tag = name[:1].to_owned().to_lower() + name[1:].to_owned()
  let direct = tag == concrete_tag
  guard has_canonical_route_type(task, @model.bpmn, "t" + name, direct) &&
    builtin_group_declaration(doc, name, concrete_tag) else {
    return false
  }
  if direct {
    return true
  }
  if tag == "flowElement" {
    return builtin_group_declaration(doc, "FlowElement", tag)
  }
  tag == "task" &&
  builtin_group_declaration(doc, "Task", tag) &&
  doc.is_a(task, "bpmn:Task")
}

///|
fn standard_group_sequence_flow(doc : Document, flow : @model.Entry) -> Bool {
  standard_sequence_flow(flow) &&
  builtin_group_declaration(doc, "SequenceFlow", "sequenceFlow") &&
  (
    flow.node.name_part != "flowElement" ||
    builtin_group_declaration(doc, "FlowElement", "flowElement")
  )
}

///|
fn group_endpoint(
  doc : Document,
  members : Array[@model.Entry],
  edge : @model.Entry,
  endpoint : @model.Entry,
  property : String,
  moved : Map[Int32, Point],
) -> Point? {
  let shape = match edge.node.get(property) {
    Some(_) => doc.resolve_ref_attribute(edge, property)
    None => {
      guard unique_implicit_route_shape(doc, members, id(endpoint)) else {
        return None
      }
      members
      .iter()
      .find_first(candidate => {
        doc.is_a(candidate, "bpmndi:BPMNShape") &&
        node_ref(doc, candidate, "bpmnElement") == id(endpoint) &&
        bounds_node(candidate).bind(read_bounds) is Some(_)
      })
    }
  }
  guard shape is Some(shape) &&
    shape.parent == edge.parent &&
    doc.resolve_ref_attribute(shape, "bpmnElement").map(e => e.index) ==
    Some(endpoint.index) else {
    return None
  }
  moved.get(shape.index)
}

///|
fn copy_route_geometry(node : @tree.Element) -> @tree.Element {
  // History owns the original tree. Copy the route before changing coordinates.
  {
    ..node,
    attributes: node.attributes.map(a => { ..a, value: a.value, }),
    declarations: node.declarations.copy(),
    content: node.content.map(fn(item) {
      match item {
        @tree.Child(child) => @tree.Child(copy_route_geometry(child))
        _ => item
      }
    }),
  }
}

///|
fn group_label_translatable(edge : @tree.Element, delta : Point) -> Bool {
  let labels = edge
    .children()
    .filter(node => node.uri == @model.bpmndi && node.name_part == "BPMNLabel")
  match labels {
    [] => true
    [label] => {
      let bounds = label
        .children()
        .filter(node => node.uri == @model.dc && node.name_part == "Bounds")
      match bounds {
        [] => true
        [box] =>
          @di.number(box, "x") is Some(x) &&
          @di.number(box, "y") is Some(y) &&
          translated_coordinates(x, y, delta) is Some(_)
        _ => false
      }
    }
    _ => false
  }
}

///|
/// Translate authored routes using the selected shapes' actual final positions.
/// The candidate already contains the ordinary reroutes for all other edges.
pub fn preserve_group_routes(
  original : Document,
  candidate : Document,
  diagram_key : String,
  shape_keys : Array[String],
  delta : Point?,
) -> Unit raise Failure {
  if @di.diagrams(original).is_empty() {
    return
  }
  let diagram = @di.resolve_diagram(original, diagram_key)
  let edited = @di.resolve_diagram(candidate, diagram_key)
  guard diagram.plane is Some(plane) && edited.plane is Some(next_plane) else {
    return
  }
  let duplicates = duplicate_ids(original)
  guard standard_route_di(diagram.diagram, "BPMNDiagram") &&
    standard_route_di(plane, "BPMNPlane") &&
    !duplicates.contains(id(diagram.diagram)) &&
    !duplicates.contains(id(plane)) else {
    return
  }
  let selected = Set(shape_keys)
  guard selected.length() == shape_keys.length() else { return }
  let members = original.children(plane)
  let next_members = candidate.children(next_plane)
  // MoveDi only edits bounds and descendants of the existing plane members.
  // Their XML order stays stable even if rerouting shifts entry indices.
  guard members.length() == next_members.length() else { return }
  let moved : Map[Int32, Point] = Map([])
  let moved_tasks : Set[Int32] = Set([])
  for i, item in @di.addressed_entries(original, diagram) {
    let shape = item.entry
    if selected.contains(item.key) &&
      standard_route_di(shape, "BPMNShape") &&
      !duplicates.contains(id(shape)) &&
      original.resolve_ref_attribute(shape, "bpmnElement") is Some(task) &&
      identified_entry(task, duplicates) &&
      standard_group_task(original, task) &&
      unique_geometry_child(shape.node, @model.dc, "Bounds").bind(read_bounds)
      is Some(before) &&
      next_members.get(i).bind(bounds_node).bind(read_bounds) is Some(after) &&
      before.width == after.width &&
      before.height == after.height &&
      (before.x != after.x || before.y != after.y) {
      let shift = match delta {
        Some(shift) => {
          // Subtracting rounded Float64 positions can produce different
          // offsets for endpoints moved by the same operation.
          guard translated_coordinates(before.x, before.y, shift) is Some(next) &&
            next.x == after.x &&
            next.y == after.y else {
            continue
          }
          shift
        }
        None => { x: after.x - before.x, y: after.y - before.y, }
      }
      moved[shape.index] = shift
      moved_tasks.insert(task.index)
    }
  }
  guard !moved.is_empty() else { return }
  let representations : Map[Int32, Int32] = Map([])
  for item in members {
    if original.is_a(item, "bpmndi:BPMNEdge") &&
      original.resolve_ref_attribute(item, "bpmnElement") is Some(flow) {
      representations[flow.index] = representations.get(flow.index).unwrap_or(0) +
        1
    }
  }
  let mut changed = false
  for i, edge in members {
    guard standard_route_di(edge, "BPMNEdge") &&
      !duplicates.contains(id(edge)) &&
      original.resolve_ref_attribute(edge, "bpmnElement") is Some(flow) &&
      standard_group_sequence_flow(original, flow) &&
      identified_entry(flow, duplicates) &&
      representations.get(flow.index) == Some(1) &&
      original.resolve_ref_attribute(flow, "sourceRef") is Some(source) &&
      original.resolve_ref_attribute(flow, "targetRef") is Some(target) &&
      moved_tasks.contains(source.index) &&
      moved_tasks.contains(target.index) &&
      original.parent(flow) is Some(owner) &&
      kind(owner, "Process") &&
      owner.node.uri == @model.bpmn &&
      owner.node.name_part == "process" &&
      owner.parent == Some(0) &&
      has_canonical_route_type(owner, @model.bpmn, "tProcess", true) &&
      identified_entry(owner, duplicates) &&
      in_plane(original, plane, flow) &&
      source.parent == flow.parent &&
      target.parent == flow.parent &&
      group_endpoint(original, members, edge, source, "sourceElement", moved)
      is Some(delta) &&
      group_endpoint(original, members, edge, target, "targetElement", moved)
      is Some(other_delta) &&
      delta.x == other_delta.x &&
      delta.y == other_delta.y &&
      group_label_translatable(edge.node, delta) else {
      continue
    }
    let route = copy_route_geometry(edge.node)
    if translate_authored_route(route, delta) {
      let content = next_members[i].node.content
      content.clear()
      content.append(route.content)
      changed = true
    }
  }
  if changed {
    candidate.reindex()
  }
}
