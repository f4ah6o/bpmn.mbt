///|
// A coarse grid bounds the search on long chains. Keep broad spans in a
// separate list to avoid allocating the full rectangle of a diagonal edge.
priv struct RouteIndex {
  cells : Map[(Int32, Int32), Array[Int32]]
  broad : Array[Int32]
}

///|
fn route_index() -> RouteIndex {
  { cells: Map([]), broad: [], }
}

///|
fn tiles(box : Bounds) -> (Int32, Int32, Int32, Int32) {
  (
    (box.x / 256.0).to_int(),
    (box.y / 256.0).to_int(),
    ((box.x + box.width) / 256.0).to_int(),
    ((box.y + box.height) / 256.0).to_int(),
  )
}

///|
fn RouteIndex::add(self : RouteIndex, box : Bounds, i : Int32) -> Unit {
  let (x, y, right, bottom) = tiles(box)
  if (right - x + 1).to_double() * (bottom - y + 1).to_double() > 1024.0 {
    self.broad.push(i)
    return
  }
  for a in x..<=right {
    for b in y..<=bottom {
      match self.cells.get((a, b)) {
        Some(indices) => indices.push(i)
        None => self.cells[(a, b)] = [i]
      }
    }
  }
}

///|
fn RouteIndex::nearby(
  self : RouteIndex,
  box : Bounds,
  count : Int32,
) -> Array[Int32] {
  let (x, y, right, bottom) = tiles(box)
  if (right - x + 1).to_double() * (bottom - y + 1).to_double() > 1024.0 {
    return Array::makei(count, i => i)
  }
  let seen : Map[Int32, Bool] = Map([])
  for i in self.broad {
    seen[i] = true
  }
  for a in x..<=right {
    for b in y..<=bottom {
      if self.cells.get((a, b)) is Some(indices) {
        for i in indices {
          seen[i] = true
        }
      }
    }
  }
  let result = seen.keys().to_array()
  result.sort()
  result
}

///|
fn envelope(points : Array[@di.Point], margin : Double) -> Bounds {
  let mut x = points[0].x
  let mut y = points[0].y
  let mut right = x
  let mut bottom = y
  for p in points {
    x = x.min(p.x)
    y = y.min(p.y)
    right = right.max(p.x)
    bottom = bottom.max(p.y)
  }
  {
    x: x - margin,
    y: y - margin,
    width: right - x + 2.0 * margin,
    height: bottom - y + 2.0 * margin,
  }
}
