///|
pub(all) struct LayoutOptions {
  root_id : String?
  regenerate : Bool
}

///|
priv struct Placement {
  id : String
  bounds : Bounds
  expanded : Bool
}

///|
priv struct Block {
  width : Double
  height : Double
  placements : Array[Placement]
}

///|
fn shifted(
  placements : Array[Placement],
  x : Double,
  y : Double,
) -> Array[Placement] {
  placements.map(fn(p) {
    let b = p.bounds
    { ..p, bounds: { ..b, x: b.x + x, y: b.y + y, }, }
  })
}

///|
fn edges_of(doc : Document, scope : @model.Entry) -> Array[@model.Entry] {
  children_of(doc, scope, "SequenceFlow")
}

///|
fn rank_nodes(
  doc : Document,
  nodes : Array[@model.Entry],
  edges : Array[@model.Entry],
) -> Map[String, Int32] {
  let waiting : Map[String, Int32] = Map([])
  let successors : Map[String, Array[String]] = Map([])
  let ranks = Map([])
  for node in nodes {
    waiting[id(node)] = 0
    successors[id(node)] = []
    ranks[id(node)] = 0
  }
  for edge in edges {
    let source = node_ref(doc, edge, "sourceRef")
    let target = node_ref(doc, edge, "targetRef")
    if successors.get(source) is Some(next) &&
      waiting.get(target) is Some(degree) &&
      source != target {
      next.push(target)
      waiting[target] = degree + 1
    }
  }
  while !waiting.is_empty() {
    let mut chosen = ""
    let mut minimum = 2147483647
    // A zero-in-degree node advances normally. A cycle is cut at the earliest
    // remaining node with minimum in-degree, making its back edges routable.
    for node in nodes {
      let node_id = id(node)
      if waiting.get(node_id) is Some(degree) && degree < minimum {
        minimum = degree
        chosen = node_id
        if degree == 0 {
          break
        }
      }
    }
    waiting.remove(chosen)
    for target in successors[chosen] {
      if waiting.get(target) is Some(degree) {
        waiting[target] = degree - 1
        ranks[target] = @cmp.maximum(ranks[target], ranks[chosen] + 1)
      }
    }
  }
  ranks
}

///|
fn dimensions(doc : Document, node : @model.Entry) -> Block {
  if is_a(doc, node, "SubProcess") {
    let block = scope_block(doc, node)
    {
      width: block.width + 72.0,
      height: block.height + 92.0,
      placements: shifted(block.placements, 36.0, 52.0),
    }
  } else {
    let (width, height) = if is_a(doc, node, "Event") {
      (40.0, 40.0)
    } else if is_a(doc, node, "Gateway") {
      (54.0, 54.0)
    } else if kind(node, "DataObjectReference") ||
      kind(node, "DataStoreReference") {
      (52.0, 64.0)
    } else {
      (128.0, 76.0)
    }
    { width, height, placements: [], }
  }
}

///|
fn nested_lanes(doc : Document, owner : @model.Entry) -> Array[@model.Entry] {
  let result = []
  for lane_set in children_of(doc, owner, "LaneSet") {
    for lane in children_of(doc, lane_set, "Lane") {
      result.push(lane)
      result.append(nested_lanes(doc, lane))
    }
  }
  result
}

///|
fn lane_depth(doc : Document, lane : @model.Entry) -> Int32 {
  let mut count = 0
  let mut cursor = doc.parent(lane)
  while cursor is Some(entry) {
    if kind(entry, "Lane") {
      count += 1
    }
    cursor = doc.parent(entry)
  }
  count
}

///|
fn group_nodes(
  doc : Document,
  lanes : Array[@model.Entry],
  nodes : Array[@model.Entry],
) -> Map[String, String] {
  let owners = Map([])
  for lane in lanes {
    for child in lane.node.children() {
      if child.uri == @model.bpmn && child.name_part == "flowNodeRef" {
        if doc.resolve(lane, child.text().trim().to_owned()) is Some(node) {
          owners[id(node)] = id(lane)
        }
      }
    }
  }
  for node in nodes {
    if !owners.contains(id(node)) {
      owners[id(node)] = ""
    }
  }
  owners
}

///|
fn scope_block(doc : Document, scope : @model.Entry) -> Block {
  let children = doc.children(scope)
  let boundaries = children.filter(fn(e) {
    kind(e, "BoundaryEvent") && id(e) != ""
  })
  let nodes = children.filter(fn(e) {
    id(e) != "" &&
    (
      (is_a(doc, e, "FlowNode") && !kind(e, "BoundaryEvent")) ||
      kind(e, "TextAnnotation") ||
      kind(e, "DataObjectReference") ||
      kind(e, "DataStoreReference")
    )
  })
  let ranks = rank_nodes(doc, nodes, edges_of(doc, scope))
  let blocks = nodes.map(fn(e) { dimensions(doc, e) })
  let widths : Map[Int32, Double] = Map([])
  let mut last = -1
  for i, node in nodes {
    let rank = ranks[id(node)]
    last = @cmp.maximum(last, rank)
    widths[rank] = @cmp.maximum(
      widths.get(rank).unwrap_or(0.0),
      blocks[i].width,
    )
  }
  let lanes = nested_lanes(doc, scope)
  let lane_ids = lanes.map(id).filter(fn(x) { x != "" })
  lane_ids.push("")
  let owners = group_nodes(doc, lanes, nodes)
  let depths : Map[String, Int32] = Map([])
  let mut deepest = 0
  for lane in lanes {
    let depth = lane_depth(doc, lane)
    depths[id(lane)] = depth
    deepest = @cmp.maximum(deepest, depth)
  }
  let left = if lanes.is_empty() {
    32.0
  } else {
    64.0 + deepest.to_double() * 28.0
  }
  let columns = []
  let mut right = left
  for rank in 0..<=last {
    columns.push(right)
    right += widths.get(rank).unwrap_or(0.0) + 92.0
  }
  let width = @cmp.maximum(220.0, right - 44.0)
  let placements : Array[Placement] = []
  let mut top = 0.0
  let lane_bands : Map[String, (Double, Double)] = Map([])
  for lane_id in lane_ids {
    let rows : Map[Int32, Double] = Map([])
    let mut bottom = top + 44.0
    let mut row_height = 0.0
    for i, node in nodes {
      if owners[id(node)] == lane_id {
        row_height = @cmp.maximum(row_height, blocks[i].height)
      }
    }
    for i, node in nodes {
      if owners[id(node)] != lane_id {
        continue
      }
      let block = blocks[i]
      let rank = ranks[id(node)]
      let x = columns[rank]
      let y = rows
        .get(rank)
        .unwrap_or(top + 34.0 + (row_height - block.height) / 2.0)
      rows[rank] = y + block.height + 78.0
      bottom = @cmp.maximum(bottom, y + block.height + 68.0)
      placements.push({
        id: id(node),
        bounds: { x, y, width: block.width, height: block.height, },
        expanded: is_a(doc, node, "SubProcess"),
      })
      placements.append(shifted(block.placements, x, y))
    }
    if lane_id != "" {
      let nested = doc
        .lookup(lane_id)
        .map(fn(lane) { !nested_lanes(doc, lane).is_empty() })
        .unwrap_or(false)
      bottom = if nested && rows.is_empty() {
        top
      } else {
        @cmp.maximum(bottom, top + 115.0)
      }
      lane_bands[lane_id] = (top, bottom)
    }
    if lane_id != "" || !rows.is_empty() {
      top = bottom
    }
  }
  for lane in lanes.rev() {
    guard lane_bands.get(id(lane)) is Some((top, initial_bottom)) else {
      continue
    }
    let mut bottom = initial_bottom
    for child in nested_lanes(doc, lane) {
      if lane_bands.get(id(child)) is Some((_, end)) {
        bottom = @cmp.maximum(bottom, end)
      }
    }
    let left = 20.0 + depths[id(lane)].to_double() * 28.0
    placements.insert(0, {
      id: id(lane),
      bounds: { x: left, y: top, width: width - left, height: bottom - top, },
      expanded: false,
    })
  }
  let totals : Map[String, Int32] = Map([])
  for event in boundaries {
    let host = node_ref(doc, event, "attachedToRef")
    totals[host] = totals.get(host).unwrap_or(0) + 1
  }
  let attached : Map[String, Int32] = Map([])
  for event in boundaries {
    let activity = node_ref(doc, event, "attachedToRef")
    if placements.iter().find_first(fn(p) { p.id == activity }) is Some(p) {
      let offset = attached.get(activity).unwrap_or(0)
      attached[activity] = offset + 1
      let b = p.bounds
      let x = b.x +
        b.width *
        ((offset + 1).to_double() / (totals[activity] + 1).to_double()) -
        18.0
      placements.push({
        id: id(event),
        bounds: { x, y: b.y + b.height - 18.0, width: 36.0, height: 36.0, },
        expanded: false,
      })
    }
  }
  { width, height: @cmp.maximum(top, 140.0), placements, }
}

///|
fn collaboration_block(doc : Document, root : @model.Entry) -> Array[Placement] {
  let participants = children_of(doc, root, "Participant")
  let blocks = participants.map(fn(pool) {
    match doc.lookup(node_ref(doc, pool, "processRef")) {
      Some(process) => scope_block(doc, process)
      None => { width: 260.0, height: 106.0, placements: [], }
    }
  })
  let mut width = 400.0
  for block in blocks {
    width = @cmp.maximum(width, block.width + 36.0)
  }
  let result : Array[Placement] = []
  let mut y = 30.0
  for i, pool in participants {
    let block = blocks[i]
    if id(pool) != "" {
      result.push({
        id: id(pool),
        bounds: { x: 26.0, y, width, height: block.height, },
        expanded: false,
      })
    }
    result.append(shifted(block.placements, 62.0, y))
    y += block.height + 62.0
  }
  for annotation in children_of(doc, root, "TextAnnotation") {
    if id(annotation) != "" {
      result.push({
        id: id(annotation),
        bounds: { x: 26.0, y, width: 128.0, height: 76.0, },
        expanded: false,
      })
      y += 100.0
    }
  }
  result
}

///|
fn route(source : Bounds, target : Bounds, message : Bool) -> Array[Point] {
  let sx = source.x + source.width / 2.0
  let sy = source.y + source.height / 2.0
  let tx = target.x + target.width / 2.0
  let ty = target.y + target.height / 2.0
  if message &&
    (
      source.y + source.height <= target.y ||
      target.y + target.height <= source.y
    ) {
    let from = if sy <= ty { source.y + source.height } else { source.y }
    let to = if sy <= ty { target.y } else { target.y + target.height }
    let middle = (from + to) / 2.0
    [
      { x: sx, y: from, },
      { x: sx, y: middle, },
      { x: tx, y: middle, },
      { x: tx, y: to, },
    ]
  } else if source.x + source.width < target.x && (ty - sy).abs() > 110.0 {
    let down = ty > sy
    let from = if down { source.y + source.height } else { source.y }
    let middle = (from + ty) / 2.0
    let bend = target.x - 32.0
    [
      { x: sx, y: from, },
      { x: sx, y: middle, },
      { x: bend, y: middle, },
      { x: bend, y: ty, },
      { x: target.x, y: ty, },
    ]
  } else if source.x + source.width < target.x {
    let from = source.x + source.width
    let middle = (from + target.x) / 2.0
    [
      { x: from, y: sy, },
      { x: middle, y: sy, },
      { x: middle, y: ty, },
      { x: target.x, y: ty, },
    ]
  } else {
    let from = source.x + source.width
    let top = @cmp.minimum(source.y, target.y) - 24.0
    [
      { x: from, y: sy, },
      { x: from + 24.0, y: sy, },
      { x: from + 24.0, y: top, },
      { x: target.x - 24.0, y: top, },
      { x: target.x - 24.0, y: ty, },
      { x: target.x, y: ty, },
    ]
  }
}

///|
fn write_route(
  edge : @tree.Element,
  source : Bounds,
  target : Bounds,
  message : Bool,
) -> Unit {
  let mut previous : Point? = None
  for point in route(source, target, message) {
    if previous != Some(point) {
      append_waypoint(edge, point)
      previous = Some(point)
    }
  }
}

///|
fn diagram_node(name : String) -> @tree.Element {
  @tree.Element::new(name, @model.bpmndi, "bpmndi")
}

///|
fn model_node(name : String) -> @tree.Element {
  @tree.Element::new(name, @model.bpmn, "bpmn")
}

///|
fn make_shape(
  node_id : String,
  shape_id : String,
  bounds : Bounds,
  expanded : Bool,
) -> @tree.Element {
  let shape = diagram_node("BPMNShape")
  shape.set("id", shape_id)
  shape.set("bpmnElement", node_id)
  if expanded {
    shape.set("isExpanded", "true")
  }
  append_bounds(shape, bounds)
  shape
}

///|
fn is_edge(entry : @model.Entry) -> Bool {
  kind(entry, "SequenceFlow") ||
  kind(entry, "MessageFlow") ||
  kind(entry, "Association")
}

///|
fn drawable(doc : Document, entry : @model.Entry) -> Bool {
  is_a(doc, entry, "FlowNode") ||
  is_edge(entry) ||
  [
    "bpmn:Participant", "bpmn:Lane", "bpmn:TextAnnotation", "bpmn:Group", "bpmn:DataObjectReference",
    "bpmn:DataStoreReference", "bpmn:DataInputAssociation", "bpmn:DataOutputAssociation",
  ].contains(entry.kind)
}

///|
fn layout_root(
  doc : Document,
  root : @model.Entry,
  used : Map[String, Bool],
  diagnostics : Array[Diagnostic],
) -> Unit {
  let root_id = id(root)
  let result = diagram_node("BPMNDiagram")
  let plane = diagram_node("BPMNPlane")
  result.set("id", fresh_id(doc, used, root_id + "_diagram"))
  plane.set("id", fresh_id(doc, used, root_id + "_plane"))
  plane.set("bpmnElement", root_id)
  result.append(plane)
  let placements = if kind(root, "Collaboration") {
    collaboration_block(doc, root)
  } else {
    shifted(scope_block(doc, root).placements, 24.0, 24.0)
  }
  let bounds : Map[String, Bounds] = Map([])
  for p in placements {
    if bounds.contains(p.id) {
      continue
    }
    bounds[p.id] = p.bounds
    let shape = make_shape(
      p.id,
      fresh_id(doc, used, p.id + "_di"),
      p.bounds,
      p.expanded,
    )
    if doc.lookup(p.id) is Some(entry) &&
      (kind(entry, "Participant") || kind(entry, "Lane")) {
      shape.set("isHorizontal", "true")
    }
    plane.append(shape)
  }
  let scopes = Map([])
  scopes[root_id] = true
  if kind(root, "Collaboration") {
    for p in children_of(doc, root, "Participant") {
      let process = node_ref(doc, p, "processRef")
      if process != "" {
        scopes[process] = true
      }
    }
  }
  let included : Map[Int32, Bool] = Map([])
  for entry in doc.entries {
    let inside = scopes.contains(id(entry)) ||
      entry.parent.map(fn(i) { included.contains(i) }).unwrap_or(false)
    if !inside {
      continue
    }
    included[entry.index] = true
    if is_edge(entry) {
      let source = node_ref(doc, entry, "sourceRef")
      let target = node_ref(doc, entry, "targetRef")
      if id(entry) != "" &&
        bounds.get(source) is Some(a) &&
        bounds.get(target) is Some(b) {
        let edge = diagram_node("BPMNEdge")
        edge.set("id", fresh_id(doc, used, id(entry) + "_di"))
        edge.set("bpmnElement", id(entry))
        write_route(edge, a, b, kind(entry, "MessageFlow"))
        plane.append(edge)
      } else {
        diagnostics.push(
          entry.located(
            "layout-missing-endpoint", "Cannot route edge without two visible endpoints and an ID",
          ),
        )
      }
    } else if drawable(doc, entry) && !bounds.contains(id(entry)) {
      diagnostics.push(
        entry.located(
          "layout-unsupported",
          "Cannot place " + entry.kind + " in this diagram",
        ),
      )
    }
  }
  doc.tree.root.append(result)
}

///|
pub fn layout(
  doc : Document,
  options~ : LayoutOptions = { root_id: None, regenerate: false, },
) -> (Document, Array[Diagnostic]) raise Failure {
  let result = doc.copy()
  let diagnostics : Array[Diagnostic] = []
  let mut roots = doc.entries.filter(fn(e) {
    kind(e, "Process") || kind(e, "Collaboration")
  })
  if options.root_id is Some(root_id) {
    roots = roots.filter(fn(e) { id(e) == root_id })
    if roots.is_empty() {
      raise fail("unknown-root", "Unknown process or collaboration", id=root_id)
    }
  } else {
    let represented : Map[String, Bool] = Map([])
    for p in doc.entries {
      if kind(p, "Participant") {
        represented[node_ref(doc, p, "processRef")] = true
      }
    }
    roots = roots.filter(fn(e) {
      !kind(e, "Process") || !represented.contains(id(e))
    })
  }
  if options.regenerate && options.root_id is None {
    raise fail(
      "layout-root-required", "Select a root to regenerate its diagram",
    )
  }
  let existing : Map[String, Bool] = Map([])
  let replacements : Array[@tree.Element] = []
  for entry in diagrams(result) {
    if result
      .children(entry)
      .iter()
      .find_first(fn(e) { e.kind == "bpmndi:BPMNPlane" })
      is Some(plane) {
      let root_id = node_ref(result, plane, "bpmnElement")
      existing[root_id] = true
      if options.regenerate && options.root_id == Some(root_id) {
        replacements.push(entry.node)
      }
    }
  }
  let content = result.tree.root.content
  if !replacements.is_empty() {
    for index = content.length() - 1; index >= 0; index = index - 1 {
      if content[index] is @tree.Child(element) &&
        replacements.any(fn(node) {
          physical_equal(node.content, element.content)
        }) {
        ignore(content.remove(index))
      }
    }
    result.reindex()
  }
  for entry in doc.entries {
    if entry.parent == Some(0) &&
      is_a(doc, entry, "RootElement") &&
      (kind(entry, "Choreography") || kind(entry, "GlobalChoreographyTask")) &&
      !existing.contains(id(entry)) {
      diagnostics.push(
        entry.located(
          "layout-unsupported",
          "Cannot generate DI for " + entry.kind,
        ),
      )
    }
  }
  let used = Map([])
  for root in roots {
    if id(root) == "" {
      diagnostics.push(
        root.located("layout-missing-id", "Root requires an ID for a diagram"),
      )
    } else if (options.regenerate || !existing.contains(id(root))) &&
      result.lookup(id(root)) is Some(root) {
      layout_root(result, root, used, diagnostics)
    }
  }
  result.reindex()
  (result, diagnostics)
}
