///|
#derive(ToJson)
pub struct ViewNode {
  id : String
  kind : String
  name : String
  lane : String
  mut column : String
  icon : String
  descendants : Array[String]
  members : Array[String]
  steps : Array[String]
  mut label : String
  mut lines : Array[String]
  mut height : Int32
  medium : String
  mut x : Int32
  mut y : Int32
}

///|
#derive(ToJson)
pub struct ViewLane {
  id : String
  pool : String
  name : String
  mut system : Bool
  mut x : Int32
}

///|
#derive(ToJson)
pub struct ViewEdge {
  id : String
  kind : String
  name : String
  source : String
  target : String
  mut omitted : String
  points : Array[Array[Int32]]
  path : Array[String]
  inherited : Array[String]
  origin : Array[String]
  anchor : Array[Int32]
  mut caption : String
}

///|
#derive(ToJson)
pub struct BusinessView {
  lanes : Array[ViewLane]
  nodes : Array[ViewNode]
  edges : Array[ViewEdge]
  diagnostics : Array[Diagnostic]
  counts : Map[String, Int32]
  width : Int32
  height : Int32
}

///|
priv struct FlowInput {
  lanes : Array[ViewLane]
  owners : Map[String, String]
  elements : Map[String, @tree.Element]
  order : Array[String]
  pools : Map[String, String]
  edges : Array[ViewEdge]
  metadata : Map[String, Map[String, String]]
  blocked : Map[String, Bool]
  issues : Array[Diagnostic]
}

///|
fn FlowInput::warn(
  self : FlowInput,
  id : String,
  code : String,
  msg : String,
) -> Unit {
  self.issues.push(
    @model.diagnostic(
      code,
      msg,
      element_id=id,
      severity=if code == "invalid-view-metadata" {
        "error"
      } else if code == "missing-system-id" {
        "info"
      } else {
        "warning"
      },
    ),
  )
}

///|
fn FlowInput::field(self : FlowInput, id : String, key : String) -> String {
  self.metadata.get(id).unwrap_or({}).get(key).unwrap_or("")
}

///|
fn FlowInput::put(
  self : FlowInput,
  id : String,
  key : String,
  v : Json,
) -> Unit {
  let s = @schema.string(v)
  let valid = match key {
    "role" => ["system", "human"].contains(s)
    "medium" => ["paper", "electronic"].contains(s)
    "collapse" => ["never", "auto"].contains(s)
    "operation" =>
      [
        "reentry", "import", "export", "send", "receive", "share", "approve", "print",
        "scan", "handoff", "independent",
      ].contains(s)
    "icon" | "system" | "handoff" => s != ""
    _ => false
  }
  if !valid {
    self.warn(
      id,
      "invalid-view-metadata",
      "Invalid " + key + ". Check the business-flow schema.",
    )
    return
  }
  if self.field(id, key) != "" && self.field(id, key) != s {
    self.warn(
      id,
      "conflicting-view-metadata",
      "Conflicting " + key + ". Align embedded and external values.",
    )
  }
  if !self.metadata.contains(id) {
    self.metadata[id] = {}
  }
  self.metadata[id][key] = s
}

///|
fn FlowInput::config(self : FlowInput, c : Json) -> Unit {
  guard c is Object(obj) else {
    self.warn("", "invalid-view-metadata", "Supply a profile object.")
    return
  }
  guard obj.get("elements") is Some(Object(items)) else {
    self.warn("", "invalid-view-metadata", "Supply elements.")
    return
  }
  if obj.length() != 3 ||
    @schema.string(@schema.get(c, "version")) != "1.0" ||
    @schema.string(@schema.get(c, "profile")) != "business-flow" {
    self.warn(
      "", "invalid-view-metadata", "Use business-flow version 1.0 and elements.",
    )
  }
  for id, item in items {
    guard self.elements.contains(id) && item is Object(fields) else {
      self.warn(id, "invalid-view-metadata", "Check element ID and properties.")
      continue
    }
    for key, v in fields {
      self.put(id, key, v)
    }
  }
}

///|
fn bf_attr(e : @tree.Element, k : String) -> String {
  e.get(k).unwrap_or("")
}

///|
fn bf_task(k : String) -> Bool {
  k == "task" || k.has_suffix("Task")
}

///|
fn bf_object(k : String) -> Bool {
  k == "dataObjectReference" || k == "dataObject"
}

///|
fn FlowInput::collect(
  self : FlowInput,
  e : @tree.Element,
  parent : String,
  pool : String,
  scope : String,
  root : String,
) -> Unit {
  if e.uri != @model.bpmn ||
    ["extensionElements", "documentation"].contains(e.name_part) {
    return
  }
  let k = e.name_part
  let id = if bf_attr(e, "id") == "" {
    "@" + self.elements.length().to_string()
  } else {
    bf_attr(e, "id")
  }
  if self.elements.contains(id) {
    self.warn(
      id, "invalid-view-metadata", "Duplicate BPMN ID. Assign a unique ID.",
    )
    return
  }
  let p = if k == "process" { id } else { pool }
  self.elements[id] = e
  self.pools[id] = p
  for ext in e.children() {
    if ext.uri == @model.bpmn && ext.name_part == "extensionElements" {
      for child in ext.children() {
        if child.uri == "https://github.com/f4ah6o/bpmn.mbt/business-flow/1" &&
          child.name_part == "view" {
          for a in child.attributes {
            self.put(id, a.name_part, Json::string(a.value))
          }
        }
      }
    }
  }
  if scope == root {
    if k == "participant" && e.get("processRef") is Some(proc) {
      self.pools[id] = proc
    }
    if k == "lane" {
      self.lanes.push({
        id,
        pool: p,
        name: e.get("name").unwrap_or(id),
        system: false,
        x: 0,
      })
      for c in e.children() {
        if c.name_part == "flowNodeRef" {
          self.owners[c.text().trim().to_owned()] = id
        }
      }
    } else if k == "sequenceFlow" || k == "messageFlow" {
      let source = bf_attr(e, "sourceRef")
      let target = bf_attr(e, "targetRef")
      self.edges.push({
        id,
        kind: k,
        name: bf_attr(e, "name"),
        source,
        target,
        omitted: "",
        points: [],
        path: [],
        inherited: [],
        origin: [],
        caption: "",
        anchor: [],
      })
      if k == "messageFlow" ||
        e.children().any(fn(c) { c.name_part == "conditionExpression" }) {
        self.blocked[source] = true
        self.blocked[target] = true
      }
    } else if k == "dataInputAssociation" || k == "dataOutputAssociation" {
      let input = k == "dataInputAssociation"
      for c in e.children() {
        if c.name_part == (if input { "sourceRef" } else { "targetRef" }) {
          let endpoint = c.text().trim().to_owned()
          self.edges.push({
            id,
            kind: k,
            name: bf_attr(e, "name"),
            source: if input {
              endpoint
            } else {
              parent
            },
            target: if input {
              parent
            } else {
              endpoint
            },
            omitted: "",
            points: [],
            path: [],
            inherited: [],
            origin: [],
            caption: "",
            anchor: [],
          })
        }
      }
    } else if bf_task(k) ||
      k.has_suffix("Gateway") ||
      k.has_suffix("Event") ||
      [
        "subProcess", "callActivity", "transaction", "adHocSubProcess", "dataObjectReference",
        "dataStoreReference", "dataObject",
      ].contains(k) ||
      (k == "participant" && e.get("processRef") is None) {
      self.order.push(id)
      if k == "boundaryEvent" {
        self.blocked[bf_attr(e, "attachedToRef")] = true
      }
    }
  }
  for child in e.children() {
    self.collect(
      child,
      id,
      p,
      if ["subProcess", "transaction", "adHocSubProcess"].contains(k) {
        id
      } else {
        scope
      },
      root,
    )
  }
}

///|
fn FlowInput::kind(self : FlowInput, id : String) -> String {
  match self.elements.get(id) {
    Some(e) => e.name_part
    None => ""
  }
}

///|
fn FlowInput::links(
  self : FlowInput,
  id : String,
  incoming : Bool,
) -> Array[String] {
  self.edges
  .filter(fn(e) {
    e.kind == "sequenceFlow" &&
    (if incoming { e.target } else { e.source }) == id
  })
  .map(fn(e) { if incoming { e.source } else { e.target } })
}

///|
fn FlowInput::prepare(self : FlowInput) -> Unit {
  let refs : Map[String, Bool] = Map([])
  for _, e in self.elements {
    if e.name_part == "dataObjectReference" {
      refs[bf_attr(e, "dataObjectRef")] = true
    }
  }
  for id in self.order {
    if self.kind(id) == "dataObjectReference" {
      let base = bf_attr(self.elements[id], "dataObjectRef")
      let medium = self.field(base, "medium")
      if medium != "" && self.field(id, "medium") == "" {
        self.put(id, "medium", Json::string(medium))
      }
    }
  }
  let visible = self.order.filter(fn(id) { !refs.contains(id) })
  self.order.clear()
  for id in visible {
    self.order.push(id)
    let pool = self.pools[id]
    if self.kind(id) == "boundaryEvent" {
      let attached = bf_attr(self.elements[id], "attachedToRef")
      if self.owners.get(attached) is Some(l) {
        self.owners[id] = l
      }
    }
    if !self.lanes.any(fn(l) { l.pool == pool }) {
      self.lanes.push({
        id: "@pool:" + pool,
        pool,
        name: pool,
        system: false,
        x: 0,
      })
    }
    if !self.owners.contains(id) ||
      !self.lanes.any(fn(l) { l.id == self.owners[id] && l.pool == pool }) {
      self.owners[id] = self.lanes.filter(fn(l) { l.pool == pool })[0].id
    }
    if !["task", "manualTask", "userTask"].contains(self.kind(id)) ||
      self.field(id, "operation") != "" ||
      self.field(id, "collapse") == "never" ||
      self.links(id, true).length() > 1 ||
      self.links(id, false).length() > 1 {
      self.blocked[id] = true
    }
    if bf_object(self.kind(id)) && self.field(id, "medium") == "" {
      self.warn(id, "ambiguous-medium", "Specify paper or electronic medium.")
    }
  }
  for id in self.order {
    if !bf_object(self.kind(id)) {
      continue
    }
    let incoming = self.edges.filter(fn(e) { e.target == id })
    let outgoing = self.edges.filter(fn(e) { e.source == id })
    if incoming.length() > 0 &&
      !incoming.any(fn(e) { bf_object(self.kind(e.source)) }) &&
      !outgoing.any(fn(e) { bf_object(self.kind(e.target)) }) &&
      outgoing.length() > 0 &&
      !self.edges.any(fn(e) {
        e.kind == "sequenceFlow" &&
        incoming.any(fn(i) { i.source == e.source }) &&
        outgoing.any(fn(o) { o.target == e.target })
      }) {
      self.warn(
        id, "ambiguous-handoff", "No direct sequence links these uses. Keep sequence flow.",
      )
    }
  }
  for l in self.lanes {
    let tasks = self.order.filter(fn(id) {
      self.owners[id] == l.id && bf_task(self.kind(id))
    })
    let auto = tasks.filter(fn(id) { self.kind(id) == "serviceTask" }).length()
    let role = self.field(l.id, "role")
    l.system = role == "system" ||
      (
        role == "" &&
        auto > 0 &&
        auto == tasks.length() &&
        !l.id.has_prefix("@pool:")
      )
    if role == "" && auto > 0 && auto < tasks.length() {
      self.warn(
        l.id,
        "ambiguous-system-lane",
        "Mixed automation. Specify lane role.",
      )
    }
  }
  for e in self.edges {
    if bf_object(self.kind(e.source)) {
      self.blocked[e.target] = true
    }
    if bf_object(self.kind(e.target)) {
      self.blocked[e.source] = true
    }
  }
  let uncertain = []
  for edge in self.edges {
    let a = edge.source
    let b = edge.target

    if edge.kind != "sequenceFlow" {
      continue
    }
    let sa = self.field(a, "system")
    let sb = self.field(b, "system")
    if sa != sb &&
      bf_task(self.kind(a)) &&
      bf_task(self.kind(b)) &&
      !self.blocked.contains(a) &&
      !self.blocked.contains(b) {
      if sa == "" || sb == "" {
        self.warn(edge.id, "missing-system-id", "Identify both systems.")
      } else {
        self.warn(
          edge.id,
          "possible-reentry",
          "Different systems. Specify the transfer operation.",
        )
      }
      self.warn(
        edge.id,
        "ambiguous-collapse",
        "Clarify the handoff before grouping.",
      )
      uncertain.push(a)
      uncertain.push(b)
    }
    let paths : Array[Array[String]] = []
    let hand = self.field(edge.id, "handoff")
    let mut ambiguous = false
    for first in self.edges {
      if first.source != a || !bf_object(self.kind(first.target)) {
        continue
      }
      let path = []
      let mut next = first.target
      let mut unique = true
      while bf_object(self.kind(next)) {
        if path.contains(next) {
          ambiguous = true
          break
        }
        path.push(next)
        let outgoing = self.edges.filter(fn(x) { x.source == next })
        if self.edges.filter(fn(x) { x.target == next }).length() != 1 ||
          outgoing.length() != 1 {
          unique = false
        }
        if outgoing.length() != 1 {
          if hand == next && outgoing.any(fn(x) { x.target == b }) {
            next = b
          } else {
            ambiguous = true
          }
          break
        }
        next = outgoing[0].target
      }
      if next == b && (hand == "" || path.contains(hand)) {
        paths.push(path)
        if !unique {
          ambiguous = true
        }
      }
    }
    let explicit = hand != "" && paths.length() == 1
    if hand != "" && !explicit {
      self.warn(
        edge.id,
        "invalid-view-metadata",
        "Reference a unique shared data path.",
      )
    }
    if ambiguous && paths.is_empty() {
      self.warn(
        edge.id,
        "ambiguous-handoff",
        "Check branches and cycles before hiding a sequence.",
      )
    }
    if paths.length() > 0 {
      let conditional = self.elements[edge.id]
        .children()
        .any(fn(c) { c.name_part == "conditionExpression" }) ||
        self.elements
        .get(a)
        .map(fn(e) { bf_attr(e, "default") == edge.id })
        .unwrap_or(false)
      if !conditional &&
        (
          explicit ||
          (
            hand == "" &&
            !ambiguous &&
            paths.length() == 1 &&
            self.links(a, false).length() == 1 &&
            self.links(b, true).length() == 1
          )
        ) {
        for id in paths[0] {
          edge.path.push(id)
        }
        edge.omitted = "handoff:" + paths[0][0]
        for out in self.edges {
          if out.source == a && out.target == paths[0][0] && edge.name != "" {
            out.inherited.push(edge.name)
          }
        }
      } else {
        self.warn(
          edge.id,
          "ambiguous-handoff",
          "Keep sequence flow. Check conditions and shared data objects.",
        )
      }
    }
  }
  for edge in self.edges {
    if bf_object(self.kind(edge.source)) &&
      bf_object(self.kind(edge.target)) &&
      !self.edges.any(fn(e) {
        e.path.contains(edge.source) && e.path.contains(edge.target)
      }) {
      self.warn(
        edge.id,
        "ambiguous-handoff",
        "Check the document chain and sequence conditions.",
      )
    }
  }
  for id in uncertain {
    self.blocked[id] = true
  }
}

///|
fn FlowInput::ordered(self : FlowInput) -> Array[String] {
  let result = []
  let seen : Map[String, Bool] = Map([])
  let work = self.order.filter(fn(id) {
    !bf_object(self.kind(id)) && self.kind(id) != "dataStoreReference"
  })
  let incoming : Map[String, Array[String]] = Map([])
  for id in work {
    incoming[id] = self.links(id, true)
  }
  while result.length() < work.length() {
    let mut ready = false
    let mut id = ""
    for candidate in work {
      if seen.contains(candidate) {
        continue
      }
      if id == "" {
        id = candidate
      }
      if incoming[candidate].all(fn(a) { seen.contains(a) }) {
        id = candidate
        ready = true
        break
      }
    }
    if !ready {
      self.blocked[id] = true
      self.warn(
        id, "ambiguous-collapse", "Cycle or missing predecessor. Keep this step visible.",
      )
    }
    result.push(id)
    seen[id] = true
  }
  result + self.order.filter(fn(id) { !seen.contains(id) })
}

///|
fn bf_enabled(opts : Json, key : String) -> Bool {
  match @schema.get(opts, key) {
    False => false
    _ => true
  }
}

///|
pub fn format_view(
  doc : Document,
  options~ : Json = Json::empty_object(),
) -> BusinessView {
  let f : FlowInput = {
    lanes: [],
    owners: {},
    elements: {},
    order: [],
    pools: {},
    edges: [],
    metadata: {},
    blocked: {},
    issues: [],
  }
  let root = @schema.string(@schema.get(options, "scope"))
  f.collect(doc.tree.root, "", "", "", root)
  if root != "" && f.kind(root) != "subProcess" {
    f.warn(root, "invalid-view-metadata", "Select a subProcess scope.")
  }
  if @schema.get(options, "directedAssociations") is True {
    for id, e in f.elements {
      if e.name_part != "association" ||
        bf_attr(e, "associationDirection") != "One" {
        continue
      }
      let source = bf_attr(e, "sourceRef")
      let target = bf_attr(e, "targetRef")
      if f.order.contains(source) &&
        f.order.contains(target) &&
        (
          bf_object(f.kind(source)) ||
          bf_object(f.kind(target)) ||
          f.kind(source) == "dataStoreReference" ||
          f.kind(target) == "dataStoreReference"
        ) {
        f.edges.push({
          id,
          kind: "association",
          name: bf_attr(e, "name"),
          source,
          target,
          omitted: "",
          points: [],
          path: [],
          inherited: [],
          origin: [],
          caption: "",
          anchor: [],
        })
      }
    }
  }
  f.project_io()
  if options is Object(o) {
    for
      key in [
        "collapseProcedures", "optimizeServicePlacement", "hidePlainMerges",
      ] {
      if o.get(key) is Some(value) {
        match value {
          True | False => ()
          _ =>
            f.warn("", "invalid-view-metadata", "Expected boolean for " + key)
        }
      }
    }
    if o.get("config") is Some(c) {
      f.config(c)
    }
    for
      k, v in {
        "profile": "business-flow",
        "direction": "vertical",
        "systemLane": "right",
      } {
      if o.contains(k) && @schema.string(@schema.get(options, k)) != v {
        f.warn("", "invalid-view-metadata", "Expected " + k + " = " + v)
      }
    }
  }
  if @schema.get(options, "hidePlainMerges") is True {
    f.hide_plain_merges(options)
  }
  f.prepare()
  let lanes : Array[ViewLane] = []
  let mut width = 0
  for l in f.lanes {
    if lanes.any(fn(a) { a.pool == l.pool }) {
      continue
    }
    for system in [false, true] {
      for a in f.lanes {
        if a.pool == l.pool && a.system == system {
          if system ||
            (lanes.length() > 0 && lanes[lanes.length() - 1].pool != a.pool) {
            width += 18
          }
          a.x = width
          lanes.push(a)
          width += 320
        }
      }
    }
  }
  let counts : Map[String, Int32] = {
    "human": 0,
    "automatic": 0,
    "paper": 0,
    "electronic": 0,
    "stores": 0,
  }
  let expanded : Array[String] = match @schema.get(options, "expanded") {
    Array(ids) => ids.map(fn(v) { @schema.string(v) })
    _ => []
  }
  let nodes : Array[ViewNode] = []
  let index : Map[String, ViewNode] = Map([])
  let seen_stores : Map[String, Bool] = Map([])
  for id in f.order {
    if f.kind(id) == "dataStoreReference" {
      seen_stores[bf_attr(f.elements[id], "dataStoreRef")] = true
    }
  }
  fn count_children(e : @tree.Element, automatic : Bool) -> Unit {
    for child in e.children() {
      if child.uri != @model.bpmn {
        continue
      }
      if bf_task(child.name_part) {
        let key = if automatic || child.name_part == "serviceTask" {
          "automatic"
        } else {
          "human"
        }
        counts[key] += 1
      } else if child.name_part == "dataStoreReference" {
        let key = bf_attr(child, "dataStoreRef")
        if key == "" || !seen_stores.contains(key) {
          counts["stores"] += 1
          seen_stores[key] = true
        }
      } else if bf_object(child.name_part) {
        let id = bf_attr(child, "id")
        let medium = f.field(id, "medium")
        let key = if medium == "" {
          f.field(bf_attr(child, "dataObjectRef"), "medium")
        } else {
          medium
        }
        if (key == "paper" || key == "electronic") &&
          !e
          .children()
          .any(fn(x) {
            x.name_part == "dataObjectReference" &&
            bf_attr(x, "dataObjectRef") == id
          }) {
          counts[key] += 1
        }
      } else if child.name_part == "subProcess" {
        count_children(child, automatic)
      }
    }
  }
  fn descend(e : @tree.Element, ids : Array[String]) -> Unit {
    for child in e.children() {
      if child.uri != @model.bpmn || child.name_part == "extensionElements" {
        continue
      }
      let id = bf_attr(child, "id")
      if id != "" {
        ids.push(id)
      }
      descend(child, ids)
    }
  }
  let mut row = 0
  for id in f.ordered() {
    let k = f.kind(id)
    let l = f.owners[id]
    let medium = f.field(id, "medium")
    let store = k == "dataStoreReference"
    let counter = if bf_task(k) {
      if k == "serviceTask" || lanes.any(fn(a) { a.id == l && a.system }) {
        "automatic"
      } else {
        "human"
      }
    } else if store {
      "stores"
    } else if bf_object(k) {
      medium
    } else {
      ""
    }
    if k == "subProcess" {
      count_children(f.elements[id], lanes.any(fn(a) { a.id == l && a.system }))
    }
    if counts.contains(counter) {
      counts[counter] += 1
    }
    let prev = f.links(id, true)
    if bf_enabled(options, "collapseProcedures") &&
      !f.blocked.contains(id) &&
      prev.length() == 1 &&
      !f.blocked.contains(prev[0]) &&
      index.get(prev[0]) is Some(parent) &&
      parent.lane == l &&
      parent.members.last() == Some(prev[0]) {
      if !expanded.contains(parent.id) {
        parent.members.push(id)
        index[id] = parent
        continue
      }
      expanded.push(id)
    }
    let data = store || bf_object(k)
    let descendants = []
    if k == "subProcess" {
      descend(f.elements[id], descendants)
    }
    let node : ViewNode = {
      icon: f.field(id, "icon"),
      descendants,
      id,
      kind: k,
      name: f.elements[id].get("name").unwrap_or(id),
      lane: l,
      column: l,
      members: [id],
      label: "",
      lines: [],
      height: 100,
      steps: if k == "subProcess" {
        f.elements[id]
        .children()
        .filter(fn(el) {
          el.uri == @model.bpmn &&
          (bf_task(el.name_part) || el.name_part == "subProcess")
        })
        .map(fn(el) { el.get("name").unwrap_or(bf_attr(el, "id")) })
      } else {
        []
      },
      medium,
      x: 0,
      y: if data {
        -1
      } else {
        80 + row * 146
      },
    }
    if !data {
      row += 1
    }
    nodes.push(node)
    index[id] = node
  }
  for n in nodes {
    if n.kind == "serviceTask" &&
      bf_enabled(options, "optimizeServicePlacement") {
      let next = f.links(n.id, false)
      let read = f.edges.any(fn(e) {
        e.target == n.id && f.kind(e.source) == "dataStoreReference"
      })
      let write = f.edges.any(fn(e) {
        e.source == n.id && f.kind(e.target) == "dataStoreReference"
      })
      if read && write {
        if f.edges
          .filter(fn(e) {
            (e.target == n.id && f.kind(e.source) == "dataStoreReference") ||
            (e.source == n.id && f.kind(e.target) == "dataStoreReference")
          })
          .length() >
          2 {
          f.warn(
            n.id,
            "ambiguous-service-placement",
            "Multiple stores. Check routing and ownership.",
          )
        }
        if next.length() == 1 &&
          (bf_task(f.kind(next[0])) || f.kind(next[0]) == "subProcess") &&
          index.get(next[0]) is Some(dst) &&
          lanes.any(fn(a) {
            a.id == dst.lane && !a.system && a.pool == f.pools[n.id]
          }) {
          n.column = dst.lane
        } else {
          f.warn(
            n.id,
            "ambiguous-service-placement",
            "Specify a single receiving task.",
          )
        }
      }
    }
    if n.y >= 0 {
      n.x = lanes.filter(fn(a) { a.id == n.column }).get(0).unwrap().x + 50
    }
  }
  for e in f.edges {
    guard e.path.length() > 1 &&
      index.get(e.source) is Some(src) &&
      index.get(e.target) is Some(dst) &&
      dst.y > src.y else {
      continue
    }
    for other in nodes {
      if other.y > src.y {
        other.y += 146 * e.path.length()
      }
    }
    for j, id in e.path {
      if index.get(id) is Some(obj) {
        obj.y = src.y + 146 * (j + 1)
        obj.column = src.column
        obj.x = src.x
      }
    }
  }
  for n in nodes {
    if n.y >= 0 {
      continue
    }
    let stores = n.kind == "dataStoreReference"
    let inputs = f.edges
      .filter(fn(e) { e.target == n.id && index.contains(e.source) })
      .map(fn(e) { index[e.source] })
    let outputs = f.edges
      .filter(fn(e) { e.source == n.id && index.contains(e.target) })
      .map(fn(e) { index[e.target] })
    let related = inputs + outputs
    if !stores &&
      inputs.length() == 1 &&
      outputs.length() == 1 &&
      f.edges.any(fn(e) { e.omitted == "handoff:" + n.id }) {
      let after = inputs[0].y
      if outputs[0].y > after {
        for other in nodes {
          if other.y > after {
            other.y += 146
          }
        }
        n.y = after + 146
        n.column = inputs[0].column
        n.x = inputs[0].x
        continue
      }
    }
    let mut preferred = related.get(0).map(fn(a) { a.y }).unwrap_or(80)
    if stores {
      if outputs.filter(fn(a) { a.kind == "serviceTask" }).get(0) is Some(s) {
        preferred = s.y - 146
      } else if inputs.filter(fn(a) { a.kind == "serviceTask" }).get(0)
        is Some(s) {
        preferred = s.y + 146
      }
    }
    if preferred < 80 {
      preferred = 80
    }
    let candidates = lanes.filter(fn(a) { a.pool == f.pools[n.id] })
    let systems = candidates.filter(fn(a) { a.system })
    let cols = if stores && systems.length() > 0 { systems } else { candidates }
    let fixed = []
    let incident = []
    for e in f.edges {
      guard e.omitted == "" &&
        index.get(e.source) is Some(a) &&
        index.get(e.target) is Some(b) else {
        continue
      }
      if a.id == b.id {
        continue
      }
      if a.y >= 0 && b.y >= 0 {
        fixed.push(bf_route(f, index, e, a, b))
      } else if (a.id == n.id && b.y >= 0) || (b.id == n.id && a.y >= 0) {
        incident.push(e)
      }
    }
    let mut best : (Int32, Int32, Int32)? = None
    let mut y = preferred
    while best is None {
      for col in cols {
        let x = col.x + 50
        if nodes.any(fn(a) { a.x == x && a.y == y }) {
          continue
        }
        let mut crossings = 0
        let mut bends = 0
        let mut distance = 0
        let candidate = { ..n, x, y, column: col.id, }
        for e in incident {
          let a = if e.source == n.id { candidate } else { index[e.source] }
          let b = if e.target == n.id { candidate } else { index[e.target] }
          let pts = bf_route(f, index, e, a, b)
          for route in fixed {
            crossings += bf_crossings(pts, route)
          }
          bends += pts.length() - 2
          for i in 1..<pts.length() {
            distance += (pts[i][0] - pts[i - 1][0]).abs() +
              (pts[i][1] - pts[i - 1][1]).abs()
          }
        }
        let better = match best {
          None => true
          Some((c, b, d)) =>
            crossings < c ||
            (crossings == c && (bends < b || (bends == b && distance < d)))
        }
        if better {
          best = Some((crossings, bends, distance))
          n.x = x
          n.y = y
          n.column = col.id
        }
      }
      y += 146
    }
  }
  // Participant message endpoints anchor at the participant header.
  for id, el in f.elements {
    if el.name_part == "participant" &&
      el.get("processRef") is Some(pool) &&
      lanes.filter(fn(a) { a.pool == pool }).get(0) is Some(l) {
      index[id] = {
        id,
        kind: "participant",
        name: bf_attr(el, "name"),
        lane: l.id,
        column: l.id,
        icon: "",
        descendants: [],
        members: [id],
        label: "",
        lines: [],
        height: 100,
        steps: [],
        medium: "",
        x: l.x + 50,
        y: -29,
      }
    }
  }
  let mut height = 200
  for n in nodes {
    if n.y + 160 > height {
      height = n.y + 160
    }
  }
  for e in f.edges {
    guard index.get(e.source) is Some(a) && index.get(e.target) is Some(b) else {
      e.omitted = "unresolved"
      f.warn(e.id, "ambiguous-handoff", "Review unresolved endpoints.")
      continue
    }
    if a.id == b.id && e.source != e.target {
      e.omitted = "collapsed"
    }
    if e.omitted != "" {
      continue
    }
    let direct = bf_route(f, index, e, a, b)
    for pt in bf_clear_route(direct, nodes, a, b) {
      e.points.push(pt)
    }
    let mut best = -1
    for i in 1..<e.points.length() {
      let u = e.points[i - 1]
      let v = e.points[i]
      let span = (u[0] - v[0]).abs()
      if span > best {
        best = span
        e.anchor.clear()
        e.anchor.push((u[0] + v[0]) / 2)
        e.anchor.push((u[1] + v[1]) / 2)
        e.anchor.push(span)
      }
    }
  }
  {
    lanes,
    nodes,
    edges: f.edges,
    counts,
    width,
    height: bf_text_layout(doc, nodes, f.edges, options, height),
    diagnostics: f.issues,
  }
}

///|
pub fn lint_view(
  doc : Document,
  options~ : Json = Json::empty_object(),
) -> Array[Diagnostic] {
  format_view(doc, options~).diagnostics
}

///|
/// Orthogonal ports are shared by candidate scoring and the final drawing.
fn bf_route(
  f : FlowInput,
  index : Map[String, ViewNode],
  e : ViewEdge,
  a : ViewNode,
  b : ViewNode,
) -> Array[Array[Int32]] {
  let data = e.kind.has_prefix("data")
  let ax = a.x + 110
  let bx = b.x + 110
  let ay = a.y + 50
  let by = b.y + 50
  let path = []
  if ay == by && ax != bx {
    let sign = if ax < bx { 1 } else { -1 }
    let shift = if f.edges.any(fn(other) {
        index.get(other.source).map(fn(t) { t.id == b.id }).unwrap_or(false) &&
        index.get(other.target).map(fn(t) { t.id == a.id }).unwrap_or(false)
      }) {
      sign * 18
    } else {
      0
    }
    path.push([ax + sign * 110, ay + shift])
    path.push([bx - sign * 110, by + shift])
  } else if by <= ay || (ax == bx && by - ay > 146) {
    let side = ax + 140
    path.push([ax + 110, ay])
    path.push([side, ay])
    path.push([side, by - 65])
    path.push([bx, by - 65])
    path.push([bx, by - 50])
  } else if data && b.kind == "dataStoreReference" && ax != bx {
    path.push([ax + (if ax < bx { 110 } else { -110 }), ay])
    path.push([bx, ay])
    path.push([bx, by - 50])
  } else {
    let endx = if data && a.kind == "dataStoreReference" && ax != bx {
      bx + 54
    } else {
      bx
    }
    path.push([ax, ay + 50])
    if ax != endx {
      let mid = ay + 68 + (if data { 10 } else { 0 })
      path.push([ax, mid])
      path.push([endx, mid])
    }
    path.push([endx, by - 50])
  }
  path
}

///|
/// Count proper intersections without penalizing a shared port.
fn bf_crossings(
  path : Array[Array[Int32]],
  other : Array[Array[Int32]],
) -> Int32 {
  let mut total = 0
  for i in 1..<path.length() {
    for j in 1..<other.length() {
      let a = path[i - 1]
      let b = path[i]
      let c = other[j - 1]
      let d = other[j]
      let (h, k, v, w) = if a[1] == b[1] { (a, b, c, d) } else { (c, d, a, b) }
      if h[1] == k[1] &&
        v[0] == w[0] &&
        h[0].min(k[0]) < v[0] &&
        v[0] < h[0].max(k[0]) &&
        v[1].min(w[1]) < h[1] &&
        h[1] < v[1].max(w[1]) {
        total += 1
      }
    }
  }
  total
}

///|
/// Project external IO only when the reference resolves to one visible endpoint.
fn FlowInput::project_io(self : FlowInput) -> Unit {
  fn visit(e : @tree.Element, owner : String, parent : String) -> Unit {
    if e.uri != @model.bpmn || e.name_part == "extensionElements" {
      return
    }
    let k = e.name_part
    let input = k == "dataInputAssociation"
    if input || k == "dataOutputAssociation" {
      for c in e.children() {
        if c.name_part != (if input { "sourceRef" } else { "targetRef" }) {
          continue
        }
        let ref = c.text().trim().to_owned()
        let visible = self.order.filter(fn(x) {
          x == ref ||
          (
            self.kind(ref) == "dataStoreReference" &&
            self.kind(x) == "dataStoreReference" &&
            bf_attr(self.elements[ref], "dataStoreRef") != "" &&
            bf_attr(self.elements[ref], "dataStoreRef") ==
            bf_attr(self.elements[x], "dataStoreRef")
          )
        })
        if visible.length() > 1 {
          self.warn(
            owner, "ambiguous-handoff", "Multiple visible references. Select one store.",
          )
        }
        if visible.length() != 1 {
          continue
        }
        let source = if input { visible[0] } else { owner }
        let target = if input { owner } else { visible[0] }
        let id = bf_attr(e, "id")
        let existing = self.edges.filter(fn(a) {
          a.source == source &&
          a.target == target &&
          a.kind == "association" &&
          a.origin.is_empty()
        })
        if existing.length() == 1 {
          existing[0].origin.push(parent)
          existing[0].origin.push(ref)
        } else {
          self.edges.push({
            id: if id == "" {
              "@io:" + self.edges.length().to_string()
            } else {
              id
            },
            kind: k,
            name: bf_attr(e, "name"),
            source,
            target,
            omitted: "",
            points: [],
            path: [],
            inherited: [],
            origin: [parent, ref],
            caption: "",
            anchor: [],
          })
        }
      }
    }
    for child in e.children() {
      visit(child, owner, bf_attr(e, "id"))
    }
  }
  for id in self.order {
    if self.kind(id) == "subProcess" {
      for c in self.elements[id].children() {
        if bf_task(c.name_part) || c.name_part == "subProcess" {
          visit(c, id, id)
        }
      }
    }
  }
}

///|
/// Use reserved inter-row and inter-column space when a normal route
/// would cross an unrelated node. Row expansion shifts these points too.
fn bf_clear_route(
  path : Array[Array[Int32]],
  nodes : Array[ViewNode],
  a : ViewNode,
  b : ViewNode,
) -> Array[Array[Int32]] {
  fn blocked(points : Array[Array[Int32]]) -> Bool {
    for node in nodes {
      if node.id == a.id || node.id == b.id {
        continue
      }
      for i in 1..<points.length() {
        let p = points[i - 1]
        let q = points[i]
        if p[0].min(q[0]) < node.x + 224 &&
          p[0].max(q[0]) > node.x - 4 &&
          p[1].min(q[1]) < node.y + 104 &&
          p[1].max(q[1]) > node.y - 4 {
          return true
        }
      }
    }
    false
  }
  if a.id == b.id || !blocked(path) {
    return path
  }
  let ax = a.x + 110
  let bx = b.x + 110
  let sign = if ax < bx { 1 } else { -1 }
  if a.y == b.y {
    let y = a.y + 122
    return [[ax, a.y + 100], [ax, y], [bx, y], [bx, b.y + 100]]
  }
  let exit = if a.y < b.y { a.y + 100 } else { a.y }
  let y = exit + (if a.y < b.y { 20 } else { -20 })
  let x = bx - sign * 140
  let side = [
    [ax, exit],
    [ax, y],
    [x, y],
    [x, b.y + 50],
    [bx - sign * 110, b.y + 50],
  ]
  if !blocked(side) {
    return side
  }
  path
}

///|
/// Contract plain exclusive joins only in the collected view graph.
/// Never rewrite the source document or its diagram interchange.
fn FlowInput::hide_plain_merges(self : FlowInput, options : Json) -> Unit {
  let placeholder = @schema.string(@schema.get(options, "mergePlaceholder"))
  let visible = []
  for id in self.order {
    let node = self.elements[id]
    let name = bf_attr(node, "name").trim().to_owned()
    if node.name_part != "exclusiveGateway" ||
      (name != "" && name != placeholder) ||
      node.get("default") is Some(_) ||
      !["", "Unspecified", "Converging"].contains(
        bf_attr(node, "gatewayDirection"),
      ) ||
      self.metadata.contains(id) {
      visible.push(id)
      continue
    }
    let incoming = self.edges.filter(e => e.target == id)
    let outgoing = self.edges.filter(e => e.source == id)
    guard incoming.length() >= 2 && outgoing.length() == 1 else {
      visible.push(id)
      continue
    }
    let exit = outgoing[0]
    if exit.kind != "sequenceFlow" ||
      exit.name.trim().length() > 0 ||
      exit.target == id ||
      !self.order.contains(exit.target) ||
      self.pools.get(exit.target) != self.pools.get(id) ||
      self.metadata.contains(exit.id) ||
      self.elements[exit.id]
      .children()
      .any(c => c.name_part == "conditionExpression") ||
      incoming.any(e => {
        e.kind != "sequenceFlow" ||
        e.source == exit.target ||
        e.source == id ||
        !self.order.contains(e.source) ||
        self.pools.get(e.source) != self.pools.get(id)
      }) {
      visible.push(id)
      continue
    }
    let edges = self.edges.filter(e => e.id != exit.id)
    self.edges.clear()
    for edge in edges {
      if edge.target == id {
        self.edges.push({ ..edge, target: exit.target, })
      } else {
        self.edges.push(edge)
      }
    }
  }
  self.order.clear()
  self.order.append(visible)
}
