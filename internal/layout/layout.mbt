///|
using @di {type Bounds, diagram_node, diagrams, fresh_id, make_shape}

///|
using @graph {drawable, is_edge}

///|
using @model_ops {children_of, fail, id, is_a, kind, node_ref}

///|
using @model {type Diagnostic, type Document, type Failure}

///|
pub(all) struct LayoutOptions {
  root_id : String?
  regenerate : Bool
}

///|
// Compute ranks and routes in flow coordinates. In vertical diagrams
// x measures progression down the page and y runs across the lanes.
priv struct Direction {
  vertical : Bool
  reverse : Bool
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
  let order : Map[String, Int32] = Map([])
  let queue = @priority_queue.PriorityQueue([])
  for i, node in nodes {
    order[id(node)] = i
    queue.push((-waiting[id(node)], -i))
  }
  while queue.pop() is Some((negative_degree, negative_index)) {
    let chosen = id(nodes[-negative_index])
    if waiting.get(chosen) != Some(-negative_degree) {
      continue
    }
    waiting.remove(chosen)
    for target in successors[chosen] {
      if waiting.get(target) is Some(degree) {
        waiting[target] = degree - 1
        queue.push((1 - degree, -order[target]))
        ranks[target] = @cmp.maximum(ranks[target], ranks[chosen] + 1)
      }
    }
  }
  ranks
}

///|
fn dimensions(doc : Document, node : @model.Entry, axis : Direction) -> Block {
  if is_a(doc, node, "SubProcess") {
    let block = scope_block(doc, node, axis)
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
    if axis.vertical {
      { width: height, height: width, placements: [], }
    } else {
      { width, height, placements: [], }
    }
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
    for child in doc.children(lane) {
      if child.node.uri == @model.bpmn && child.node.name_part == "flowNodeRef" {
        if doc.resolve(child, child.node.text().trim().to_owned()) is Some(node) {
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
fn scope_block(doc : Document, scope : @model.Entry, axis : Direction) -> Block {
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
  let blocks = nodes.map(fn(e) { dimensions(doc, e, axis) })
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
      // Reverse only the rank band, leaving pool and lane headers at the start.
      let x = if axis.reverse {
        width - 48.0 - (columns[rank] - left) - block.width
      } else {
        columns[rank]
      }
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
fn collaboration_block(
  doc : Document,
  root : @model.Entry,
  axis : Direction,
) -> Array[Placement] {
  let participants = children_of(doc, root, "Participant")
  let blocks = participants.map(fn(pool) {
    match doc.lookup(node_ref(doc, pool, "processRef")) {
      Some(process) => scope_block(doc, process, axis)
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
      let block = dimensions(doc, annotation, axis)
      result.push({
        id: id(annotation),
        bounds: { x: 26.0, y, width: block.width, height: block.height, },
        expanded: false,
      })
      y += block.height + 24.0
    }
  }
  result
}

///|
fn layout_root(
  doc : Document,
  root : @model.Entry,
  used : Map[String, Bool],
  diagnostics : Array[Diagnostic],
  axis : Direction,
) -> Unit {
  let root_id = id(root)
  let result = diagram_node("BPMNDiagram")
  let plane = diagram_node("BPMNPlane")
  result.set("id", fresh_id(doc, used, root_id + "_diagram"))
  plane.set("id", fresh_id(doc, used, root_id + "_plane"))
  plane.set("bpmnElement", root_id)
  result.append(plane)
  let placements = if kind(root, "Collaboration") {
    collaboration_block(doc, root, axis)
  } else {
    shifted(scope_block(doc, root, axis).placements, 24.0, 24.0)
  }
  let bounds : Map[String, Bounds] = Map([])
  let obstacles = []
  let pool_bounds : Map[String, Bounds] = Map([])
  let pool_boxes = []
  for p in placements {
    if bounds.contains(p.id) {
      continue
    }
    bounds[p.id] = p.bounds
    let shape = make_shape(
      p.id,
      fresh_id(doc, used, p.id + "_di"),
      if axis.vertical {
        {
          x: p.bounds.y,
          y: p.bounds.x,
          width: p.bounds.height,
          height: p.bounds.width,
        }
      } else {
        p.bounds
      },
      p.expanded,
    )
    if doc.lookup(p.id) is Some(entry) &&
      (kind(entry, "Participant") || kind(entry, "Lane")) {
      shape.set("isHorizontal", if axis.vertical { "false" } else { "true" })
    }
    if doc.lookup(p.id) is Some(participant) && kind(participant, "Participant") {
      pool_boxes.push(p.bounds)
      let process = node_ref(doc, participant, "processRef")
      if process != "" && !pool_bounds.contains(process) {
        pool_bounds[process] = p.bounds
      }
    } else if !doc
      .lookup(p.id)
      .map(e => kind(e, "Lane") || kind(e, "Group"))
      .unwrap_or(false) {
      obstacles.push(p.bounds)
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
  let routes : Array[GeneratedEdge] = []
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
        let scope = doc
          .parent(entry)
          .bind(owner => {
            @model_ops.first_some(
              bounds.get(id(owner)),
              pool_bounds.get(id(owner)),
            )
          })
        routes.push({
          node: edge,
          source: a,
          target: b,
          scope,
          points: if axis.reverse {
            @di.route_points(b, a, kind(entry, "MessageFlow")).rev()
          } else {
            @di.route_points(a, b, kind(entry, "MessageFlow"))
          },
        })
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
  reduce_crossings(routes, obstacles, pool_boxes)
  for edge in routes {
    @di.replace_waypoints(
      edge.node,
      if axis.vertical {
        edge.points.map(p => { x: p.y, y: p.x, })
      } else {
        edge.points
      },
    )
    plane.append(edge.node)
  }
  doc.tree.root.append(result)
}

///|
pub fn layout(
  doc : Document,
  options~ : LayoutOptions = { root_id: None, regenerate: false, },
  direction~ : String = "LR",
) -> (Document, Array[Diagnostic]) raise Failure {
  guard ["LR", "RL", "TB", "BT"].contains(direction) else {
    raise fail("invalid-layout-direction", "Expected LR, RL, TB or BT")
  }
  let axis : Direction = {
    vertical: direction == "TB" || direction == "BT",
    reverse: direction == "RL" || direction == "BT",
  }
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
      layout_root(result, root, used, diagnostics, axis)
    }
  }
  result.reindex()
  (result, diagnostics)
}
