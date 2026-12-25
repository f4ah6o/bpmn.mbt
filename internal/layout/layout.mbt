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
  related : Bool
  store_lanes : Json
  lane_roles : Json
  issues : Array[Diagnostic]
  vertical : Bool
  reverse : Bool
  copies : Map[String, Int32]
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
    // Boundary events occupy their host rank. Their exception paths should
    // start after the host rather than in the first column.
    let source = node_ref(doc, edge, "sourceRef")
    let source = match doc.lookup(source) {
      Some(event) if kind(event, "BoundaryEvent") =>
        node_ref(doc, event, "attachedToRef")
      _ => source
    }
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
fn placement_value(config : Json, key : String) -> String {
  if config is Object(fields) && fields.get(key) is Some(String(value)) {
    value
  } else {
    ""
  }
}

///|
fn system_lane(lane : @model.Entry, axis : Direction) -> Bool {
  let role = placement_value(axis.lane_roles, id(lane))
  if role != "" {
    return role == "system"
  }
  for ext in lane.node.children() {
    if ext.uri == @model.bpmn && ext.name_part == "extensionElements" {
      for child in ext.children() {
        if child.uri == "https://github.com/f4ah6o/bpmn.mbt/business-flow/1" &&
          child.name_part == "view" &&
          child.get("role") == Some("system") {
          return true
        }
      }
    }
  }
  false
}

///|
// Only the local placement map is updated. Data stores are not flow nodes.
fn display_store_lanes(
  doc : Document,
  lanes : Array[@model.Entry],
  stores : Array[@model.Entry],
  users : Map[String, Array[@model.Entry]],
  owners : Map[String, String],
  axis : Direction,
) -> Unit {
  let leaves = lanes.filter(l => id(l) != "" && nested_lanes(doc, l).is_empty())
  for store in stores {
    let key = id(store)
    let requested = placement_value(axis.store_lanes, key)
    let scores : Map[String, Int32] = Map([])
    let services : Map[String, Int32] = Map([])
    let seen = Map([])
    for user in users[key] {
      if seen.contains(id(user)) {
        continue
      }
      seen[id(user)] = true
      let lane = owners[id(user)]
      if kind(user, "ServiceTask") {
        services[lane] = services.get(lane).unwrap_or(0) + 1
      }
      scores[lane] = scores.get(lane).unwrap_or(0) + 1
    }
    let mut best = (0, 0, 0)
    let mut choice = ""
    let mut tied = false
    for lane in leaves {
      let name = id(lane)
      if requested != "" {
        if requested == name {
          choice = name
        }
        continue
      }
      let score = (
        services.get(name).unwrap_or(0),
        if system_lane(lane, axis) {
          1
        } else {
          0
        },
        scores.get(name).unwrap_or(0),
      )
      if score > best {
        best = score
        choice = name
        tied = false
      } else if score == best && choice != "" {
        tied = true
      }
    }
    if choice == "" || tied {
      axis.issues.push(
        store.located(
          "ambiguous-store-lane", "Specify a unique leaf lane in storeLanes.",
        ),
      )
    } else {
      owners[key] = choice
    }
  }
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
  // Place flow nodes first even when references precede their users in XML.
  let stores = nodes.filter(e => kind(e, "DataStoreReference"))
  let nodes = if stores.is_empty() {
    nodes
  } else {
    let ordered = nodes.filter(e => !kind(e, "DataStoreReference"))
    ordered.append(stores)
    ordered
  }
  let lanes = nested_lanes(doc, scope)
  let owners = group_nodes(doc, lanes, nodes)
  let ranks = rank_nodes(doc, nodes, edges_of(doc, scope))
  // The lower median minimizes total absolute rank distance. Work in flow
  // coordinates so the same rule applies to all directions and nested scopes.
  if !stores.is_empty() {
    let users : Map[String, Array[@model.Entry]] = Map([])
    let uses : Map[String, Array[Int32]] = Map([])
    for store in stores {
      uses[id(store)] = []
      users[id(store)] = []
    }
    for node in nodes {
      if !is_a(doc, node, "FlowNode") {
        continue
      }
      for edge in doc.children(node) {
        if !@graph.data_association(edge) {
          continue
        }
        let (source, target) = @graph.edge_endpoints(doc, edge)
        let ref = if kind(edge, "DataInputAssociation") {
          source
        } else {
          target
        }
        if ref is Some(store) && uses.get(id(store)) is Some(values) {
          values.push(ranks[id(node)])
          users[id(store)].push(node)
        }
      }
    }
    if axis.related && !lanes.is_empty() {
      display_store_lanes(doc, lanes, stores, users, owners, axis)
    }
    for store in stores {
      let values = uses[id(store)]
      if !values.is_empty() {
        values.sort()
        let lower = values[(values.length() - 1) / 2]
        let upper = values[values.length() / 2]
        let lane = owners[id(store)]
        // Both medians have equal distance cost. Prefer a free band so
        // stores on either side of a service can share its center line.
        ranks[id(store)] = if axis.related &&
          lane != "" &&
          lower != upper &&
          users[id(store)].any(n => {
            owners[id(n)] == lane && ranks[id(n)] == lower
          }) &&
          !users[id(store)].any(n => {
            owners[id(n)] == lane && ranks[id(n)] == upper
          }) {
          upper
        } else {
          lower
        }
      }
    }
  }
  let nearby = locate_artifacts(doc, scope, nodes, ranks, owners)
  let nodes = if nearby.is_empty() {
    nodes
  } else {
    nodes.filter(n => !nearby.contains(id(n))) +
    nodes.filter(n => nearby.contains(id(n)))
  }
  let totals : Map[String, Int32] = Map([])
  for event in boundaries {
    let host = node_ref(doc, event, "attachedToRef")
    totals[host] = totals.get(host).unwrap_or(0) + 1
  }
  let blocks = nodes.map(fn(e) {
    let block = dimensions(doc, e, axis)
    let count = totals.get(id(e)).unwrap_or(0)
    // Reserve one strip per boundary event along the flow coordinate.
    // A 36px circle must not overlap its neighbours even on vertical tasks.
    if count >= 2 {
      { ..block, width: block.width.max((count + 1).to_double() * 42.0), }
    } else {
      block
    }
  })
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
  let lane_ids = lanes.map(id).filter(fn(x) { x != "" })
  lane_ids.push("")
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
  // Empty scopes still need a visible lane body beyond nested headers.
  let width = @cmp.maximum(
    220.0,
    if nodes.is_empty() {
      left + 48.0
    } else {
      right - 44.0
    },
  )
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
    let mut side = top + 34.0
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
      // A plane may show multiple occurrences of one semantic task or
      // data object. Reserve real rows for each addressed shape.
      let count = if is_a(doc, node, "SubProcess") {
        1
      } else {
        axis.copies.get(id(node)).unwrap_or(1)
      }
      for _ in 0..<count {
        let y = rows
          .get(rank)
          .unwrap_or(top + 34.0 + (row_height - block.height) / 2.0)
        // Keep the main sequence corridor free even at an intermediate rank.
        let y = if nearby.contains(id(node)) {
          y.max(side)
        } else {
          side = side.max(y + block.height + 44.0)
          y
        }
        rows[rank] = y + block.height + 78.0
        bottom = @cmp.maximum(bottom, y + block.height + 68.0)
        placements.push({
          id: id(node),
          bounds: { x, y, width: block.width, height: block.height, },
          expanded: is_a(doc, node, "SubProcess"),
        })
        placements.append(shifted(block.placements, x, y))
      }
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
    // Pools share their trailing edge. Extend all process lanes, including
    // child lanes, but never stretch the lanes of an embedded subprocess.
    for placed in shifted(block.placements, 62.0, y) {
      let b = placed.bounds
      if doc.lookup(placed.id) is Some(lane) &&
        kind(lane, "Lane") &&
        (b.x + b.width - 62.0 - block.width).abs() < 0.000001 {
        result.push({ ..placed, bounds: { ..b, width: 26.0 + width - b.x, }, })
      } else {
        result.push(placed)
      }
    }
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
  previous : @model.Entry?,
) -> Unit {
  let root_id = id(root)
  // Regenerate each authored plane in place. Never drop sibling diagrams,
  // extension elements, label styles or DI addresses when changing direction.
  let shapes : Map[String, Array[@model.Entry]] = Map([])
  let edges : Map[String, Array[@model.Entry]] = Map([])
  let copies = Map([])
  let plane = match previous {
    Some(p) => {
      for geometry in doc.children(p) {
        let target_id = node_ref(doc, geometry, "bpmnElement")
        if geometry.kind == "bpmndi:BPMNShape" {
          let entries = shapes.get(target_id).unwrap_or([])
          entries.push(geometry)
          shapes[target_id] = entries
          copies[target_id] = entries.length()
        } else if geometry.kind == "bpmndi:BPMNEdge" {
          let entries = edges.get(target_id).unwrap_or([])
          entries.push(geometry)
          edges[target_id] = entries
        }
      }
      p.node
    }
    None => {
      let result = diagram_node("BPMNDiagram")
      let plane = diagram_node("BPMNPlane")
      result.set("id", fresh_id(doc, used, root_id + "_diagram"))
      plane.set("id", fresh_id(doc, used, root_id + "_plane"))
      plane.set("bpmnElement", root_id)
      result.append(plane)
      doc.tree.root.append(result)
      plane
    }
  }
  let axis = { ..axis, copies, }
  let placements = if kind(root, "Collaboration") {
    collaboration_block(doc, root, axis)
  } else {
    shifted(scope_block(doc, root, axis).placements, 24.0, 24.0)
  }
  let bounds : Map[String, Bounds] = Map([])
  let obstacles = []
  let pool_bounds : Map[String, Bounds] = Map([])
  let pool_boxes = []
  let addressed : Map[String, Bounds] = Map([])
  let offsets : Map[String, Int32] = Map([])
  for p in placements {
    let index = offsets.get(p.id).unwrap_or(0)
    let original = shapes.get(p.id).bind(list => list.get(index))
    if index > 0 && original is None {
      continue
    }
    offsets[p.id] = index + 1
    if index == 0 {
      bounds[p.id] = p.bounds
    }
    let box : Bounds = if axis.vertical {
      {
        x: p.bounds.y,
        y: p.bounds.x,
        width: p.bounds.height,
        height: p.bounds.width,
      }
    } else {
      p.bounds
    }
    let shape = match original {
      Some(geometry) => {
        if id(geometry) != "" {
          addressed[id(geometry)] = p.bounds
        }
        let node = geometry.node
        if @model_ops.own_child(node, @model.dc, "Bounds") is Some(b) {
          if @di.read_bounds(b) is Some(old) {
            translate_label(node, box.x - old.x, box.y - old.y)
          }
          @di.set_bounds(b, box)
        } else {
          let b = @tree.Element::new("Bounds", @model.dc, "dc")
          @di.set_bounds(b, box)
          node.content.insert(0, @tree.Child(b))
        }
        if p.expanded {
          node.set("isExpanded", "true")
        }
        node
      }
      None => {
        let node = make_shape(
          p.id,
          fresh_id(doc, used, p.id + "_di"),
          box,
          p.expanded,
        )
        plane.append(node)
        node
      }
    }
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
  let secondary : Array[GeneratedEdge] = []
  for entry in doc.entries {
    let inside = scopes.contains(id(entry)) ||
      entry.parent.map(fn(i) { included.contains(i) }).unwrap_or(false)
    if !inside {
      continue
    }
    included[entry.index] = true
    if is_edge(entry) || @graph.data_association(entry) {
      let authored = edges.get(id(entry)).unwrap_or([])
      for occurrence in 0..<@cmp.maximum(1, authored.length()) {
        let geometry = authored.get(occurrence)
        let (from, to) = match geometry {
          Some(g) => @graph.visual_edge_endpoints(doc, entry, g)
          None => @graph.edge_endpoints(doc, entry)
        }
        fn endpoint(name : String, semantic : @model.Entry?) -> Bounds? {
          if geometry is Some(g) &&
            addressed.get(node_ref(doc, g, name)) is Some(box) {
            return Some(box)
          }
          semantic.bind(e => bounds.get(id(e)))
        }
        if id(entry) != "" &&
          endpoint("sourceElement", from) is Some(a) &&
          endpoint("targetElement", to) is Some(b) {
          let edge = match geometry {
            Some(g) => g.node
            None => {
              let edge = diagram_node("BPMNEdge")
              edge.set("id", fresh_id(doc, used, id(entry) + "_di"))
              edge.set("bpmnElement", id(entry))
              plane.append(edge)
              edge
            }
          }
          let container = if @graph.data_association(entry) {
            doc.parent(entry).bind(owner => doc.parent(owner))
          } else {
            doc.parent(entry)
          }
          let scope = container.bind(owner => {
            @model_ops.first_some(
              bounds.get(id(owner)),
              pool_bounds.get(id(owner)),
            )
          })
          // Dock side-by-side artifacts laterally. Solve the sequence
          // skeleton before associations so notes cannot displace it.
          let artifact = axis.vertical &&
            (kind(entry, "Association") || @graph.data_association(entry))
          let across = (artifact && a.x < b.x + b.width && b.x < a.x + a.width) ||
            kind(entry, "MessageFlow") ||
            (
              @graph.data_association(entry) &&
              (
                from.map(e => kind(e, "DataStoreReference")).unwrap_or(false) ||
                to.map(e => kind(e, "DataStoreReference")).unwrap_or(false)
              )
            )
          let group = if artifact { secondary } else { routes }
          group.push({
            node: edge,
            source: a,
            source_task: from.map(e => is_a(doc, e, "Task")).unwrap_or(false),
            target_task: to.map(e => is_a(doc, e, "Task")).unwrap_or(false),
            target: b,
            scope,
            points: if axis.reverse {
              @di.route_points(b, a, across).rev()
            } else {
              @di.route_points(a, b, across)
            },
          })
        } else {
          diagnostics.push(
            entry.located(
              "layout-missing-endpoint", "Cannot route edge without two visible endpoints and an ID",
            ),
          )
        }
      }
    } else if drawable(doc, entry) &&
      !bounds.contains(id(entry)) &&
      id(entry) != root_id {
      diagnostics.push(
        entry.located(
          "layout-unsupported",
          "Cannot place " + entry.kind + " in this diagram",
        ),
      )
    }
  }
  reduce_crossings(routes, obstacles, pool_boxes)
  if !secondary.is_empty() {
    let fixed = routes.length()
    routes.append(secondary)
    reduce_crossings(routes, obstacles, pool_boxes, fixed~)
  }
  for edge in routes {
    let points : Array[@di.Point] = if axis.vertical {
      edge.points.map(p => { x: p.y, y: p.x, })
    } else {
      edge.points
    }
    if @di.label_bounds(edge.node) is Some(_) {
      let old = edge.node.children().filter_map(@di.waypoint)
      if old.length() >= 2 && points.length() >= 2 {
        let a = old[0]
        let b = old[old.length() - 1]
        let c = points[0]
        let d = points[points.length() - 1]
        translate_label(
          edge.node,
          (c.x + d.x - a.x - b.x) / 2.0,
          (c.y + d.y - a.y - b.y) / 2.0,
        )
      }
    }
    @di.replace_waypoints(edge.node, points)
  }
}

///|
fn translate_label(node : @tree.Element, dx : Double, dy : Double) -> Unit {
  if @model_ops.own_child(node, @model.bpmndi, "BPMNLabel") is Some(label) &&
    @model_ops.own_child(label, @model.dc, "Bounds") is Some(bounds) &&
    @di.read_bounds(bounds) is Some(b) {
    @di.set_bounds(bounds, { ..b, x: b.x + dx, y: b.y + dy, })
  }
}

///|
pub fn layout(
  doc : Document,
  options~ : LayoutOptions = { root_id: None, regenerate: false, },
  direction~ : String = "LR",
  data_store_placement~ : String = "outside",
  store_lanes~ : Json = Json::null(),
  lane_roles~ : Json = Json::null(),
) -> (Document, Array[Diagnostic]) raise Failure {
  guard ["LR", "RL", "TB", "BT"].contains(direction) else {
    raise fail("invalid-layout-direction", "Expected LR, RL, TB or BT")
  }
  guard ["outside", "related-lane"].contains(data_store_placement) else {
    raise fail("invalid-store-placement", "Expected outside or related-lane")
  }
  let axis : Direction = {
    related: data_store_placement == "related-lane",
    store_lanes,
    lane_roles,
    issues: [],
    vertical: direction == "TB" || direction == "BT",
    copies: Map([]),
    reverse: direction == "RL" || direction == "BT",
  }
  let result = doc.copy()
  let diagnostics = axis.issues
  let mut roots = doc.entries.filter(fn(e) {
    kind(e, "Process") || kind(e, "Collaboration")
  })
  if options.root_id is Some(root_id) {
    roots = doc.entries.filter(fn(e) {
      id(e) == root_id &&
      (
        kind(e, "Process") ||
        kind(e, "Collaboration") ||
        is_a(doc, e, "SubProcess")
      )
    })
    if roots.is_empty() {
      raise fail(
        "unknown-root",
        "Unknown process, subprocess or collaboration",
        id=root_id,
      )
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
  let replacements : Array[@model.Entry] = []
  for entry in diagrams(result) {
    if result
      .children(entry)
      .iter()
      .find_first(fn(e) { e.kind == "bpmndi:BPMNPlane" })
      is Some(plane) {
      let root_id = node_ref(result, plane, "bpmnElement")
      existing[root_id] = true
      if options.regenerate && options.root_id == Some(root_id) {
        replacements.push(plane)
      }
    }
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
      if replacements.is_empty() {
        layout_root(result, root, used, diagnostics, axis, None)
      } else {
        for plane in replacements {
          layout_root(result, root, used, diagnostics, axis, Some(plane))
        }
      }
    }
  }
  result.reindex()
  (result, diagnostics)
}
