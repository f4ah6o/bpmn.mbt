///|
priv struct GeneratedEdge {
  node : @tree.Element
  source : Bounds
  target : Bounds
  source_task : Bool
  target_task : Bool
  scope : Bounds?
  mut points : Array[@di.Point]
}

///|
fn orientation(a : @di.Point, b : @di.Point, c : @di.Point) -> Double {
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
}

///|
fn proper_crossing(
  a : @di.Point,
  b : @di.Point,
  c : @di.Point,
  d : @di.Point,
) -> Bool {
  orientation(a, b, c) * orientation(a, b, d) < 0.0 &&
  orientation(c, d, a) * orientation(c, d, b) < 0.0
}

///|
fn overlap(a : @di.Point, b : @di.Point, c : @di.Point, d : @di.Point) -> Bool {
  if a.x == b.x && c.x == d.x && a.x == c.x {
    a.y.max(b.y).min(c.y.max(d.y)) > a.y.min(b.y).max(c.y.min(d.y))
  } else if a.y == b.y && c.y == d.y && a.y == c.y {
    a.x.max(b.x).min(c.x.max(d.x)) > a.x.min(b.x).max(c.x.min(d.x))
  } else {
    false
  }
}

///|
fn crossings(
  points : Array[@di.Point],
  edges : Array[GeneratedEdge],
  index : Int32,
  limit : Int32,
  collinear~ : Bool = false,
) -> Int32 {
  let mut count = 0
  for j, edge in edges {
    if j == index {
      continue
    }
    let other = edge.points
    for a = 1; a < points.length(); a = a + 1 {
      for b = 1; b < other.length(); b = b + 1 {
        let hits = if collinear {
          overlap(points[a - 1], points[a], other[b - 1], other[b])
        } else {
          proper_crossing(points[a - 1], points[a], other[b - 1], other[b])
        }
        if hits {
          count += 1
          if count >= limit {
            return count
          }
        }
      }
    }
  }
  count
}

///|
fn compact_points(points : Array[@di.Point]) -> Array[@di.Point] {
  let result = []
  for point in points {
    guard result.last() is Some(last) else {
      result.push(point)
      continue
    }
    if point == last {
      continue
    }
    if result.get(result.length() - 2) is Some(previous) &&
      (
        (
          point.x == last.x &&
          last.x == previous.x &&
          (point.y - last.y) * (last.y - previous.y) >= 0.0
        ) ||
        (
          point.y == last.y &&
          last.y == previous.y &&
          (point.x - last.x) * (last.x - previous.x) >= 0.0
        )
      ) {
      ignore(result.pop())
    }
    result.push(point)
  }
  result
}

///|
fn route_length(points : Array[@di.Point]) -> Double {
  let mut result = 0.0
  for i = 1; i < points.length(); i = i + 1 {
    result += (points[i].x - points[i - 1].x).abs() +
      (points[i].y - points[i - 1].y).abs()
  }
  result
}

///|
fn passes_interior(a : @di.Point, b : @di.Point, box : Bounds) -> Bool {
  let right = box.x + box.width
  let bottom = box.y + box.height
  if a.x == b.x {
    box.x < a.x && a.x < right && a.y.max(b.y) > box.y && a.y.min(b.y) < bottom
  } else {
    box.y < a.y && a.y < bottom && a.x.max(b.x) > box.x && a.x.min(b.x) < right
  }
}

///|
fn valid_corridor(
  points : Array[@di.Point],
  scope : Bounds?,
  obstacles : Array[Bounds],
) -> Bool {
  if points.length() < 2 {
    return false
  }
  if scope is Some(box) &&
    points.any(p => {
      p.x < box.x ||
      p.y < box.y ||
      p.x > box.x + box.width ||
      p.y > box.y + box.height
    }) {
    return false
  }
  for i = 1; i < points.length(); i = i + 1 {
    if obstacles.any(box => passes_interior(points[i - 1], points[i], box)) {
      return false
    }
  }
  true
}

///|
fn separate_ports(edge : GeneratedEdge) -> Array[Array[@di.Point]] {
  let a = edge.source
  let b = edge.target
  let ax = a.x + a.width / 2.0
  let ay = a.y + a.height / 2.0
  let bx = b.x + b.width / 2.0
  let by = b.y + b.height / 2.0
  let ar = a.x + a.width
  let br = b.x + b.width
  let ad = a.y + a.height
  let bd = b.y + b.height
  let result : Array[Array[@di.Point]] = []
  let sx = if ax < bx { ar } else { a.x }
  let tx = if ax < bx { b.x } else { br }
  // Fan out shared trunks at rectangular ports. Keep event and gateway
  // contacts at their cardinal points, on the actual outline.
  // A pool or expanded subprocess may have a header or boundary
  // markers near a port. Leave their docking points unchanged.
  let a_rect = edge.source_task
  let b_rect = edge.target_task
  if a_rect || b_rect {
    for offset in [-12.0, 12.0, -24.0, 24.0] {
      let da = if a_rect { offset } else { 0.0 }
      let db = if b_rect { offset } else { 0.0 }
      let x = (sx + tx) / 2.0
      if (x > ar && x < b.x) || (x > br && x < a.x) {
        result.push([
          { x: sx, y: ay + da, },
          { x, y: ay + da, },
          { x, y: by + db, },
          { x: tx, y: by + db, },
        ])
      }
      let y = if ay < by { (ad + b.y) / 2.0 } else { (bd + a.y) / 2.0 }
      if (y > ad && y < b.y) || (y > bd && y < a.y) {
        result.push([
          { x: ax + da, y: if ay < by { ad } else { a.y }, },
          { x: ax + da, y, },
          { x: bx + db, y, },
          { x: bx + db, y: if ay < by { b.y } else { bd }, },
        ])
      }
    }
  }
  result
}

///|
fn corridors(
  a : Bounds,
  b : Bounds,
  obstacles : Array[Bounds],
) -> Array[Array[@di.Point]] {
  let ax = a.x + a.width / 2.0
  let ay = a.y + a.height / 2.0
  let bx = b.x + b.width / 2.0
  let by = b.y + b.height / 2.0
  let ar = a.x + a.width
  let br = b.x + b.width
  let ad = a.y + a.height
  let bd = b.y + b.height
  let result : Array[Array[@di.Point]] = []
  let min_x = a.x.min(b.x)
  let max_x = ar.max(br)
  let min_y = a.y.min(b.y)
  let max_y = ad.max(bd)
  let xs = [(ar + b.x) / 2.0, (br + a.x) / 2.0, min_x - 22.0, max_x + 22.0]
  let ys = [(ad + b.y) / 2.0, (bd + a.y) / 2.0, min_y - 22.0, max_y + 22.0]
  // Include the outside corridors and a bounded number of nearby obstacles.
  for box in obstacles {
    if box.x < max_x + 40.0 &&
      box.x + box.width > min_x - 40.0 &&
      box.y < max_y + 40.0 &&
      box.y + box.height > min_y - 40.0 {
      xs.push(box.x - 16.0)
      xs.push(box.x + box.width + 16.0)
      ys.push(box.y - 16.0)
      ys.push(box.y + box.height + 16.0)
      if xs.length() >= 14 {
        break
      }
    }
  }
  for x in xs {
    let start = if x >= ax { ar } else { a.x }
    let end = if x >= bx { br } else { b.x }
    result.push([
      { x: start, y: ay, },
      { x, y: ay, },
      { x, y: by, },
      { x: end, y: by, },
    ])
  }
  for y in ys {
    let start = if y >= ay { ad } else { a.y }
    let end = if y >= by { bd } else { b.y }
    result.push([
      { x: ax, y: start, },
      { x: ax, y, },
      { x: bx, y, },
      { x: bx, y: end, },
    ])
  }
  let sx = if ax < bx { ar } else { a.x }
  let tx = if ax < bx { b.x } else { br }
  let sy = if ay < by { ad } else { a.y }
  let ty = if ay < by { b.y } else { bd }
  result.push([{ x: sx, y: ay, }, { x: bx, y: ay, }, { x: bx, y: ty, }])
  result.push([{ x: ax, y: sy, }, { x: ax, y: by, }, { x: tx, y: by, }])
  // Alternate docking axes are useful when a boundary event occupies
  // one side of the host, or a long skip edge spans several ranks.
  let mut above = min_y
  let mut below = max_y
  for box in obstacles {
    if box.x < max_x && box.x + box.width > min_x {
      above = above.min(box.y)
      below = below.max(box.y + box.height)
    }
  }
  for y in [min_y - 28.0, max_y + 28.0, above - 18.0, below + 18.0] {
    let exit = if y > ay { ad } else { a.y }
    let enter = if y > by { bd } else { b.y }
    for side in [-1.0, 1.0] {
      let start = if side > 0.0 { ar } else { a.x }
      let end = if side > 0.0 { br } else { b.x }
      let x1 = start + side * 22.0
      let x2 = end + side * 22.0
      result.push([
        { x: start, y: ay, },
        { x: x1, y: ay, },
        { x: x1, y, },
        { x: bx, y, },
        { x: bx, y: enter, },
      ])
      result.push([
        { x: ax, y: exit, },
        { x: ax, y, },
        { x: x2, y, },
        { x: x2, y: by, },
        { x: end, y: by, },
      ])
    }

    let direction = if ax < bx { 1.0 } else { -1.0 }
    let x1 = sx + direction * 18.0
    let x2 = tx - direction * 18.0
    result.push([
      { x: sx, y: ay, },
      { x: x1, y: ay, },
      { x: x1, y, },
      { x: x2, y, },
      { x: x2, y: by, },
      { x: tx, y: by, },
    ])
  }
  result
}

///|
fn covers_endpoint(box : Bounds, shape : Bounds) -> Bool {
  box != shape &&
  box.x <= shape.x &&
  box.y <= shape.y &&
  shape.x + shape.width <= box.x + box.width &&
  shape.y + shape.height <= box.y + box.height
}

///|
fn reduce_crossings(
  edges : Array[GeneratedEdge],
  obstacles : Array[Bounds],
  pools : Array[Bounds],
  fixed~ : Int32 = 0,
) -> Unit {
  // On large planes score against a conservative spatial neighbourhood.
  // The window includes the original path. Reject detours leaving it.
  let indexed = edges.length() > 128 ||
    obstacles.length() + pools.length() > 192
  let paths = route_index()
  let shapes = route_index()
  if indexed {
    for i, edge in edges {
      paths.add(envelope(edge.points, 0.0), i)
    }
    for i, box in obstacles {
      shapes.add(box, i)
    }
  }
  for pass in 0..<3 {
    for position, edge in edges {
      if position < fixed {
        continue
      }
      let window = envelope(edge.points, 256.0)
      let obstacles = if indexed {
        shapes.nearby(window, obstacles.length()).map(i => obstacles[i])
      } else {
        obstacles
      }
      let edges = if indexed {
        paths
        .nearby(window, edges.length())
        .filter(i => i != position)
        .map(i => edges[i])
      } else {
        edges
      }
      let index = if indexed { -1 } else { position }
      let count = crossings(edge.points, edges, index, 2147483647)
      if edge.source == edge.target {
        continue
      }
      let barriers = obstacles.filter(box => {
        !(covers_endpoint(box, edge.source) && covers_endpoint(box, edge.target))
      })
      barriers.append(
        pools.filter(box => {
          !covers_endpoint(box, edge.source) &&
          !covers_endpoint(box, edge.target)
        }),
      )
      // Even a diagram without edge crossings can route through a task.
      // Prefer any legal corridor to one that cuts through a shape.
      let initial_valid = valid_corridor(edge.points, edge.scope, barriers)
      let mut best_overlap = crossings(
        edge.points,
        edges,
        index,
        2147483646,
        collinear=true,
      )
      if initial_valid && count == 0 && best_overlap == 0 {
        continue
      }
      let mut best = edge.points
      let mut best_count = if initial_valid { count } else { 2147483646 }
      let mut best_length = route_length(best)
      // Apply port offsets only after the two main passes have settled.
      // Keep earlier corridors unless a shared trunk can be removed.
      let candidates = if pass == 2 {
        if !initial_valid || best_overlap == 0 {
          continue
        }
        separate_ports(edge)
      } else {
        corridors(edge.source, edge.target, barriers)
      }
      for raw in candidates {
        let candidate = compact_points(raw)
        if (indexed && !valid_corridor(candidate, Some(window), [])) ||
          !valid_corridor(candidate, edge.scope, barriers) {
          continue
        }
        let next_count = crossings(candidate, edges, index, best_count + 1)
        if next_count > best_count {
          continue
        }
        let next_overlap = crossings(
          candidate,
          edges,
          index,
          2147483646,
          collinear=true,
        )
        if pass == 2 && next_overlap >= best_overlap {
          continue
        }
        let next_length = route_length(candidate)
        // Do not exchange a short shared segment for a large detour.
        if initial_valid &&
          next_count == count &&
          next_length > route_length(edge.points) * 1.4 {
          continue
        }
        if next_count < best_count ||
          (
            next_count == best_count &&
            (
              next_overlap < best_overlap ||
              (
                next_overlap == best_overlap &&
                (
                  candidate.length() < best.length() ||
                  (
                    candidate.length() == best.length() &&
                    next_length < best_length
                  )
                )
              )
            )
          ) {
          best = candidate
          best_overlap = next_overlap
          best_count = next_count
          best_length = next_length
        }
      }
      // Stale cells are conservative. nearby deduplicates by edge index.
      if indexed && best != edge.points {
        paths.add(envelope(best, 0.0), position)
      }
      edge.points = best
    }
  }
}
