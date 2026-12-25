///|
fn artifact(e : @model.Entry) -> Bool {
  kind(e, "DataObjectReference") || kind(e, "TextAnnotation")
}

///|
/// Associate artifacts with local flow nodes only. Rank and lane assignments
/// are geometry hints and never change reference ownership in the document.
fn locate_artifacts(
  doc : Document,
  scope : @model.Entry,
  nodes : Array[@model.Entry],
  ranks : Map[String, Int32],
  owners : Map[String, String],
) -> Map[String, Bool] {
  let users : Map[String, Array[String]] = {}
  let placed : Map[String, Bool] = {}
  for n in nodes {
    if artifact(n) {
      users[id(n)] = []
    }
  }
  if users.is_empty() {
    return placed
  }
  fn add(key : String, other : String) -> Unit {
    if users.get(key) is Some(list) &&
      ranks.contains(other) &&
      !list.contains(other) {
      list.push(other)
    }
  }
  for n in nodes {
    if !is_a(doc, n, "FlowNode") {
      continue
    }
    for edge in doc.children(n) {
      if !@graph.data_association(edge) {
        continue
      }
      let field = if kind(edge, "DataInputAssociation") {
        "sourceRef"
      } else {
        "targetRef"
      }
      for child in @graph.reference_children(doc, edge, field) {
        if @graph.resolve_child_ref(doc, child) is Some(item) {
          add(id(item), id(n))
        }
      }
    }
  }
  for edge in children_of(doc, scope, "Association") {
    let a = node_ref(doc, edge, "sourceRef")
    let b = node_ref(doc, edge, "targetRef")
    add(a, b)
    add(b, a)
  }
  // Place references before annotations, including notes on documents.
  for category in ["DataObjectReference", "TextAnnotation"] {
    for n in nodes {
      if !kind(n, category) {
        continue
      }
      let key = id(n)
      let related = users[key].filter(k => {
        !users.contains(k) || placed.contains(k)
      })
      if related.is_empty() {
        continue
      }
      let order = related.map(k => ranks[k])
      order.sort()
      let mid = (order[(order.length() - 1) / 2] + order[order.length() / 2]) /
        2
      let mut nearest = related[0]
      for k in related {
        if (ranks[k] - mid).abs() < (ranks[nearest] - mid).abs() {
          nearest = k
        }
      }
      ranks[key] = mid
      owners[key] = owners[nearest]
      placed[key] = true
    }
  }
  placed
}
