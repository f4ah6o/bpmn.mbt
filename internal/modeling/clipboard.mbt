///|
fn clipboard_error(message : String) -> Failure {
  fail("invalid-clipboard", message)
}

///|
fn clipboard_node(doc : Document, entry : @model.Entry) -> Bool {
  is_a(doc, entry, "FlowNode") &&
  !is_a(doc, entry, "SubProcess") &&
  !kind(entry, "BoundaryEvent")
}

///|
fn clipboard_scoped(entry : @model.Entry) -> @tree.Element {
  for prefix, uri in entry.scope {
    if prefix != "xml" {
      entry.node.declarations[prefix] = uri
    }
  }
  entry.node
}

///|
fn process_plane(
  doc : Document,
  key : String,
) -> (@model.Entry, @model.Entry) raise Failure {
  guard @di.resolve_diagram(doc, key).plane is Some(plane) &&
    doc.resolve(plane, attr(plane, "bpmnElement")) is Some(process) &&
    kind(process, "Process") &&
    children_of(doc, process, "LaneSet").is_empty() else {
    raise clipboard_error(
      "Choose an unpartitioned process diagram for the clipboard",
    )
  }
  (process, plane)
}

///|
pub fn capture_clipboard(
  source : Document,
  key : String,
  ids : Array[String],
  cut~ : Bool = false,
) -> String raise Failure {
  let doc = source.copy()
  let (process, plane) = process_plane(doc, key)
  if doc.diagnostics.any(issue => issue.code == "duplicate-id") {
    raise clipboard_error("Resolve duplicate IDs before copying")
  }
  let nodes = Set([])
  let edges = Set([])
  for id in ids {
    let entry = required(doc, id)
    guard entry.parent == Some(process.index) else {
      raise clipboard_error("Choose elements directly inside one process")
    }
    if clipboard_node(doc, entry) {
      nodes.insert(id)
    } else if kind(entry, "SequenceFlow") {
      edges.insert(id)
    } else {
      raise clipboard_error("Select flow nodes and sequence flows")
    }
  }
  if nodes.is_empty() {
    raise clipboard_error("Select at least one flow node")
  }
  if doc.entries.any(entry => {
      kind(entry, "BoundaryEvent") &&
      nodes.contains(node_ref(doc, entry, "attachedToRef"))
    }) {
    raise clipboard_error(
      "Attached boundary events are outside the clipboard scope",
    )
  }
  let internal_flows = Set([])
  let roots = doc
    .children(process)
    .filter(entry => {
      if kind(entry, "SequenceFlow") &&
        nodes.contains(node_ref(doc, entry, "sourceRef")) &&
        nodes.contains(node_ref(doc, entry, "targetRef")) {
        internal_flows.insert(id(entry))
        true
      } else {
        nodes.contains(id(entry))
      }
    })
  if edges.iter().any(edge => !internal_flows.contains(edge)) {
    raise clipboard_error(
      "Select both endpoints of every selected sequence flow",
    )
  }
  let geometry = []
  for root in roots {
    let matches = doc
      .children(plane)
      .filter(entry => {
        geometry_entry(entry) && node_ref(doc, entry, "bpmnElement") == id(root)
      })
    guard matches.length() == 1 else {
      raise clipboard_error(
        "Each copied element requires one DI representation",
      )
    }
    let representation = matches[0]
    if kind(root, "SequenceFlow") {
      if representation.kind != "bpmndi:BPMNEdge" ||
        representation.node.children().filter_map(waypoint).length() < 2 {
        raise clipboard_error(
          "A copied sequence flow requires two DI waypoints",
        )
      }
    } else if representation.kind != "bpmndi:BPMNShape" ||
      bounds_node(representation).bind(read_bounds) is None {
      raise clipboard_error("A copied flow node requires valid DI bounds")
    }
    geometry.push(representation)
  }
  let references = doc.references()
  if cut {
    // Validate zero-offset paste before removing any source entries.
    for entry in geometry {
      ignore(clipboard_di_positions(entry, 0.0, 0.0))
    }
    // Cutting deletes model entries globally. Reject if that would also erase
    // geometry not captured by this single-diagram clipboard fragment.
    let removed = Map([])
    for entry in roots {
      removed[entry.index] = true
    }
    deletion_closure(doc, removed, references)
    for other in planes(doc) {
      if other.index != plane.index &&
        doc
        .children(other)
        .any(entry => geometry_entry(entry) && removed.contains(entry.index)) {
        raise clipboard_error(
          "Cut would remove geometry from another diagram; copy instead",
        )
      }
    }
  }
  let included = roots + geometry
  fn contains(entry : @model.Entry) -> Bool {
    included.any(root => descendant(doc, entry, root))
  }
  for reference in references {
    if !contains(reference.owner) ||
      reference.target.map(contains).unwrap_or(false) {
      continue
    }
    if ["incoming", "outgoing"].contains(reference.property) {
      @model.remove_reference(doc, reference)
    } else {
      raise clipboard_error(
        "The selection depends on a reference outside the clipboard",
      )
    }
  }
  let definitions = model_node("definitions")
  if doc.tree.root.get("targetNamespace") is Some(uri) {
    definitions.set("targetNamespace", uri)
  }
  let used = Map([])
  let owner = model_node("process")
  let owner_id = fresh_id(doc, used, "ClipboardProcess")
  owner.set("id", owner_id)
  for entry in roots {
    owner.append(clipboard_scoped(entry))
  }
  definitions.append(owner)
  let fragment_diagram = diagram_node("BPMNDiagram")
  let fragment_plane = diagram_node("BPMNPlane")
  fragment_plane.set("bpmnElement", owner_id)
  for entry in geometry {
    fragment_plane.append(clipboard_scoped(entry))
  }
  fragment_diagram.append(fragment_plane)
  definitions.append(fragment_diagram)
  @tree.write({ content: [@tree.Child(definitions)], root: definitions, }) catch {
    _ => raise clipboard_error("Cannot serialize the selected XML")
  }
}

///|
/// Compute the destination of an authored rectangle without imposing a resize minimum.
fn clipboard_bounds_position(
  bounds : @tree.Element,
  dx : Double,
  dy : Double,
) -> Point raise Failure {
  guard @di.number(bounds, "x") is Some(x) &&
    @di.number(bounds, "y") is Some(y) &&
    @di.number(bounds, "width") is Some(width) &&
    @di.number(bounds, "height") is Some(height) &&
    width >= 0.0 &&
    height >= 0.0 &&
    finite(x + dx) &&
    finite(y + dy) &&
    finite(x + dx + width) &&
    finite(y + dy + height) else {
    raise clipboard_error(
      "Clipboard bounds require finite coordinates and nonnegative dimensions",
    )
  }
  { x: x + dx, y: y + dy, }
}

///|
/// Shared validation for non-destructive cut preflight and paste translation.
fn clipboard_di_positions(
  entry : @model.Entry,
  dx : Double,
  dy : Double,
) -> Array[(@tree.Element, Point)] raise Failure {
  let positions = []
  if entry.kind == "bpmndi:BPMNShape" {
    if bounds_node(entry) is Some(bounds) {
      positions.push((bounds, clipboard_bounds_position(bounds, dx, dy)))
    }
  } else if entry.kind == "bpmndi:BPMNEdge" {
    for node in entry.node.children() {
      if node.uri == @model.di && node.name_part == "waypoint" {
        guard waypoint(node) is Some(point) &&
          finite(point.x + dx) &&
          finite(point.y + dy) else {
          raise clipboard_error("Clipboard waypoints must be finite")
        }
        positions.push((node, { x: point.x + dx, y: point.y + dy, }))
      }
    }
  }
  if own_child(entry.node, @model.bpmndi, "BPMNLabel") is Some(label) &&
    own_child(label, @model.dc, "Bounds") is Some(bounds) {
    positions.push((bounds, clipboard_bounds_position(bounds, dx, dy)))
  }
  positions
}

///|
pub fn insert_clipboard(
  doc : Document,
  key : String,
  xml : String,
  dx : Double,
  dy : Double,
) -> Unit raise Failure {
  let (process, plane) = process_plane(doc, key)
  let (fragment, diagnostics) = @model.parse(xml, extensions=doc.extensions)
  if !finite(dx) ||
    !finite(dy) ||
    diagnostics.any(issue => issue.code == "duplicate-id") {
    raise clipboard_error(
      "Clipboard IDs must be unique and the paste offset finite",
    )
  }
  guard @di.addressed_diagrams(fragment) is [diagram] else {
    raise clipboard_error("Expected one clipboard diagram")
  }
  let (owner, _) = process_plane(fragment, diagram.key)
  if fragment.children(owner).is_empty() ||
    fragment
    .children(owner)
    .any(entry => {
      !(clipboard_node(fragment, entry) || kind(entry, "SequenceFlow"))
    }) {
    raise clipboard_error("Expected flow nodes and sequence flows")
  }
  // Validate the supplied fragment with the same rules as a copy operation.
  let checked = capture_clipboard(
    fragment,
    diagram.key,
    fragment.children(owner).map(id),
  )
  let (copy, _) = @model.parse(checked, extensions=doc.extensions)
  let used = Map([])
  let ids = copy.entries.filter_map(entry => entry.id())
  for id in ids {
    used[id] = true
  }
  for id in ids {
    copy.rename_id(id, fresh_id(doc, used, id + "_copy"))
  }
  // Local qualified references must continue to resolve under a new document namespace.
  let (normalized, _) = @model.parse(
    @model.stringify_clipboard_references(copy),
    extensions=doc.extensions,
  )
  if doc.tree.root.get("targetNamespace") !=
    normalized.tree.root.get("targetNamespace") &&
    normalized
    .references()
    .any(reference => {
      reference.target is Some(_) && reference.text.contains(":")
    }) {
    raise clipboard_error(
      "A qualified extension reference depends on the source namespace",
    )
  }
  let clip_diagram = @di.addressed_diagrams(normalized)[0]
  let (clip_owner, clip_plane) = process_plane(normalized, clip_diagram.key)
  let geometry = normalized.children(clip_plane)
  for entry in geometry {
    for position in clipboard_di_positions(entry, dx, dy) {
      let (node, point) = position
      node.set("x", point.x.to_string())
      node.set("y", point.y.to_string())
    }
  }
  for entry in normalized.children(clip_owner) {
    insert_semantic_node(doc, process, clipboard_scoped(entry), "flowElement")
  }
  for entry in geometry {
    plane.node.append(clipboard_scoped(entry))
  }
}
