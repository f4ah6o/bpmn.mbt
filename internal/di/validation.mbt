///|
/// Resolve QNames against the scope of each DI element. A model reference
/// points at a semantic object, but sourceElement and targetElement are DI.
fn resolve_visual(
  doc : Document,
  entry : @model.Entry,
  attr : String,
) -> @model.Entry? {
  doc.resolve_ref_attribute(entry, attr)
}

///|
fn visual_connector(doc : Document, e : @model.Entry) -> Bool {
  [
    "bpmn:SequenceFlow", "bpmn:MessageFlow", "bpmn:Association", "bpmn:ConversationLink",
  ].contains(e.kind) ||
  @model_ops.is_a(doc, e, "DataAssociation")
}

///|
// Walk containment plus links that introduce content in another root.
// Use entry indices so QName aliases, repeated views and call cycles do
// not introduce accidental membership or an unbounded traversal.
fn plane_scope(doc : Document, root : @model.Entry) -> Map[Int32, Bool] {
  let seen = Map([])
  let queue = [root]
  while queue.pop() is Some(current) {
    if seen.contains(current.index) {
      continue
    }
    seen[current.index] = true
    for child in doc.children(current) {
      if child.node.uri == @model.bpmn &&
        child.node.name_part != "extensionElements" {
        queue.push(child)
      }
    }
    let property = match current.kind {
      "bpmn:Participant" => "processRef"
      "bpmn:CallActivity" => "calledElement"
      "bpmn:CallChoreography" => "calledChoreographyRef"
      "bpmn:CallConversation" => "calledCollaborationRef"
      _ => ""
    }
    if property != "" &&
      doc.resolve_ref_attribute(current, property) is Some(link) {
      queue.push(link)
    }
    // A collaboration can show a process without its pool. A message
    // flow then identifies the process by way of its interaction node.
    if current.kind == "bpmn:MessageFlow" {
      for key in ["sourceRef", "targetRef"] {
        let mut endpoint = doc.resolve_ref_attribute(current, key)
        while endpoint is Some(e) {
          if e.kind == "bpmn:Process" {
            queue.push(e)
            break
          }
          endpoint = doc.parent(e)
        }
      }
    }
    // Participant bands in a SubChoreography refer to participants
    // declared on the outer choreography. Messages are also global.
    if @model_ops.is_a(doc, current, "ChoreographyActivity") ||
      current.node.get("messageRef") is Some(_) {
      for link_ref in doc.references_from(current) {
        if (
            link_ref.property == "participantRef" ||
            link_ref.property == "messageRef" ||
            link_ref.property == "messageFlowRef"
          ) &&
          link_ref.target is Some(link) {
          queue.push(link)
        }
      }
    }
  }
  seen
}

///|
fn represents_endpoint(
  doc : Document,
  actual : @model.Entry,
  expected : @model.Entry,
  connector : @model.Entry,
) -> Bool {
  if expected.index == actual.index {
    return true
  }
  if connector.kind == "bpmn:SequenceFlow" {
    return false
  }
  // Data associations may use a reference symbol for an object or store.
  let property = match actual.kind {
    "bpmn:DataObjectReference" => "dataObjectRef"
    "bpmn:DataStoreReference" => "dataStoreRef"
    _ => ""
  }
  if property != "" &&
    doc.resolve_ref_attribute(actual, property).map(e => e.index) ==
    Some(expected.index) {
    return true
  }
  // Item-aware inputs/outputs, event data and properties often have no
  // DI of their own. A connector can dock on the enclosing activity or
  // event. A collapsed pool or subprocess also hides internal endpoints.
  let pool = if actual.kind == "bpmn:Participant" {
    doc.resolve_ref_attribute(actual, "processRef").map(e => e.index)
  } else {
    None
  }
  let mut owner = doc.parent(expected)
  while owner is Some(ancestor) {
    if pool == Some(ancestor.index) {
      return true
    }
    if ancestor.index == actual.index &&
      (
        @model_ops.is_a(doc, actual, "SubProcess") ||
        @model_ops.is_a(doc, actual, "SubChoreography") ||
        @model_ops.is_a(doc, actual, "SubConversation") ||
        @model_ops.is_a(doc, expected, "ItemAwareElement")
      ) {
      return true
    }
    owner = doc.parent(ancestor)
  }
  false
}

///|
// An implicit endpoint is inferred on this plane, never from a shape
// on another diagram. Associations can point to nonvisual metadata,
// so only require a carrier for ordinary visible connector ends.
fn implicit_endpoint_missing(
  doc : Document,
  connector : @model.Entry,
  name : String,
  represented : Map[Int32, Bool],
) -> Bool {
  let key = if name == "sourceElement" { "sourceRef" } else { "targetRef" }
  guard doc.resolve_ref_attribute(connector, key) is Some(expected) &&
    !represented.contains(expected.index) else {
    return false
  }
  if connector.kind == "bpmn:SequenceFlow" {
    return true
  }
  if connector.kind != "bpmn:MessageFlow" &&
    connector.kind != "bpmn:ConversationLink" {
    return false
  }
  let mut owner = doc.parent(expected)
  while owner is Some(e) {
    if represented.contains(e.index) {
      return false
    }
    owner = doc.parent(e)
  }
  true
}

///|
fn endpoint_consistent(
  doc : Document,
  connector : @model.Entry,
  endpoint : @model.Entry,
  name : String,
) -> Bool {
  guard resolve_visual(doc, endpoint, "bpmnElement") is Some(actual) else {
    // A graphical data association may have no semantic element.
    return endpoint.kind == "bpmndi:BPMNEdge" &&
      connector.kind == "bpmn:Association"
  }
  let key = if name == "sourceElement" { "sourceRef" } else { "targetRef" }
  let refs = doc
    .references_from(connector)
    .filter(link_ref => link_ref.property == key)
  // Multiple DataInputAssociation sources are alternatives for a single
  // visual endpoint. Missing semantic references are checked separately.
  if refs.is_empty() {
    if connector.kind == "bpmn:DataOutputAssociation" && key == "sourceRef" {
      return doc.parent(connector).map(e => e.index) == Some(actual.index)
    }
    return true
  }
  refs.any(link_ref => {
    link_ref.target
    .map(e => represents_endpoint(doc, actual, e, connector))
    .unwrap_or(true)
  })
}

///|
// §12.2.3.5 permits an edge without bpmnElement for a graphical data
// association joining a sequence flow to a data symbol.
pub fn sequence_endpoint(
  doc : Document,
  plane : @model.Entry,
  edge : @model.Entry,
) -> Bool {
  guard resolve_visual(doc, edge, "sourceElement") is Some(source) &&
    resolve_visual(doc, edge, "targetElement") is Some(target) &&
    source.parent == Some(plane.index) &&
    target.parent == Some(plane.index) else {
    return false
  }
  let (flow, symbol) = if source.kind == "bpmndi:BPMNEdge" {
    (source, target)
  } else {
    (target, source)
  }
  flow.kind == "bpmndi:BPMNEdge" &&
  symbol.kind == "bpmndi:BPMNShape" &&
  resolve_visual(doc, flow, "bpmnElement")
  .map(e => e.kind == "bpmn:SequenceFlow")
  .unwrap_or(false) &&
  resolve_visual(doc, symbol, "bpmnElement")
  .map(e => @model_ops.is_a(doc, e, "ItemAwareElement"))
  .unwrap_or(false)
}

///|
/// BPMN 2.0.2 §12.2.3. Validate authored diagram information without
/// auto-layout. A semantic document can legitimately omit DI altogether.
pub fn validate_diagram(doc : Document) -> Array[@model.Diagnostic] {
  let result = []
  fn error(e : @model.Entry, code : String, message : String) -> Unit {
    result.push(e.located(code, message, severity="error"))
  }
  for diagram in diagrams(doc) {
    guard doc.parent(diagram) is Some(root) && root.kind == "bpmn:Definitions" else {
      continue
    }
    guard diagram.kind == "bpmndi:BPMNDiagram" else { continue }
    let planes = doc.children(diagram).filter(e => e.kind == "bpmndi:BPMNPlane")
    guard planes is [plane] else {
      error(diagram, "di-plane", "A diagram needs exactly one BPMNPlane")
      continue
    }
    let root = resolve_visual(doc, plane, "bpmnElement")
    let mut scope = None
    if plane.node.get("bpmnElement") is Some(_) &&
      !root
      .map(e => {
        [
          "bpmn:Process", "bpmn:SubProcess", "bpmn:AdHocSubProcess", "bpmn:Transaction",
          "bpmn:Collaboration", "bpmn:Choreography", "bpmn:SubChoreography",
        ].contains(e.kind)
      })
      .unwrap_or(false) {
      error(
        plane, "di-plane-root", "Expected a process, collaboration, choreography or embedded diagram root",
      )
    } else if root is Some(e) {
      scope = Some(plane_scope(doc, e))
    }
    let represented = Map([])
    for item in doc.children(plane) {
      if item.kind == "bpmndi:BPMNShape" &&
        resolve_visual(doc, item, "bpmnElement") is Some(model) {
        represented[model.index] = true
        if model.kind == "bpmn:Participant" &&
          doc.resolve_ref_attribute(model, "processRef") is Some(process) {
          represented[process.index] = true
        }
      }
    }
    for visual in doc.children(plane) {
      let target = resolve_visual(doc, visual, "bpmnElement")
      if scope is Some(allowed) &&
        target is Some(t) &&
        (visual.kind == "bpmndi:BPMNShape" || visual.kind == "bpmndi:BPMNEdge") &&
        !allowed.contains(t.index) {
        error(
          visual, "di-plane-scope", "The referenced model element is outside this plane’s scope",
        )
      }
      let parts = doc.children(visual)
      if visual.kind == "bpmndi:BPMNShape" {
        if !target
          .map(t => {
            t.node.uri == @model.bpmn &&
            !visual_connector(doc, t) &&
            (
              @model_ops.is_a(doc, t, "FlowNode") ||
              @model_ops.is_a(doc, t, "ConversationNode") ||
              [
                "bpmn:Lane", "bpmn:Participant", "bpmn:Message", "bpmn:TextAnnotation",
                "bpmn:Group", "bpmn:DataInput", "bpmn:DataOutput", "bpmn:DataStoreReference",
                "bpmn:DataObject", "bpmn:DataObjectReference",
              ].contains(t.kind)
            )
          })
          .unwrap_or(false) {
          error(
            visual, "di-shape-target", "A shape must reference a drawable BPMN node",
          )
        }
        let bounds = parts.filter(p => p.kind == "dc:Bounds")
        guard bounds is [box] && read_bounds(box.node) is Some(b) else {
          error(
            visual, "di-bounds", "Expected one finite rectangle with positive width and height",
          )
          continue
        }
        if b.x < 0 || b.y < 0 {
          error(
            visual, "di-position", "Shape bounds extend outside the plane origin",
          )
        }
        let band = visual.node.get("participantBandKind") is Some(_)
        let activity = resolve_visual(doc, visual, "choreographyActivityShape")
        if band || visual.node.get("choreographyActivityShape") is Some(_) {
          if !band ||
            !target.map(t => t.kind == "bpmn:Participant").unwrap_or(false) ||
            !activity
            .map(a => {
              a.kind == "bpmndi:BPMNShape" &&
              a.parent == Some(plane.index) &&
              resolve_visual(doc, a, "bpmnElement")
              .map(t => {
                @model_ops.is_a(doc, t, "ChoreographyActivity") &&
                target is Some(participant) &&
                doc
                .references_from(t)
                .any(r => {
                  r.property == "participantRef" &&
                  r.target.map(e => e.index) == Some(participant.index)
                })
              })
              .unwrap_or(false)
            })
            .unwrap_or(false) {
            error(
              visual, "di-band", "Participant bands must identify a choreography activity shape on this plane",
            )
          }
        }
      } else if visual.kind == "bpmndi:BPMNEdge" {
        if !target.map(t => visual_connector(doc, t)).unwrap_or(false) &&
          !(visual.node.get("bpmnElement") is None &&
          sequence_endpoint(doc, plane, visual)) {
          error(
            visual, "di-edge-target", "Expected a connector or a data association attached to a sequence flow",
          )
        }
        if visual.node.get("messageVisibleKind") is Some(_) &&
          !target.map(t => t.kind == "bpmn:MessageFlow").unwrap_or(false) {
          error(
            visual, "di-message-visibility", "Only message flows can show a message envelope",
          )
        }
        for name in ["sourceElement", "targetElement"] {
          if visual.node.get(name) is None &&
            target is Some(connector) &&
            implicit_endpoint_missing(doc, connector, name, represented) {
            error(
              visual,
              "di-endpoint-missing",
              name + " has no representation on this plane",
            )
          } else if visual.node.get(name) is Some(_) &&
            !resolve_visual(doc, visual, name)
            .map(e => {
              e.index != visual.index &&
              e.parent == Some(plane.index) &&
              (e.kind == "bpmndi:BPMNShape" || e.kind == "bpmndi:BPMNEdge")
            })
            .unwrap_or(false) {
            error(
              visual, "di-endpoint", "Explicit edge endpoints must belong to the same plane",
            )
          } else if target is Some(connector) &&
            visual_connector(doc, connector) &&
            resolve_visual(doc, visual, name) is Some(endpoint) &&
            !endpoint_consistent(doc, connector, endpoint, name) {
            error(
              visual,
              "di-endpoint-reference",
              name + " does not depict the connector endpoint",
            )
          }
        }
        let points = parts.filter(p => {
          p.node.uri == @model.di && p.node.name_part == "waypoint"
        })
        if points.length() < 2 ||
          points.any(p => {
            !["x", "y"].all(name => {
              number(p.node, name).map(v => v >= 0).unwrap_or(false)
            })
          }) {
          error(
            visual, "di-waypoints", "An edge needs two or more finite waypoints within the plane",
          )
        }
      }
      for label in parts {
        if label.kind == "bpmndi:BPMNLabel" {
          for box in doc.children(label) {
            if box.kind == "dc:Bounds" &&
              !["x", "y", "width", "height"].all(name => {
                number(box.node, name).map(v => v >= 0).unwrap_or(false)
              }) {
              error(
                label, "di-label-bounds", "Label coordinates and dimensions must be finite and nonnegative",
              )
            }
          }
          if label.node.get("labelStyle") is Some(_) &&
            !resolve_visual(doc, label, "labelStyle")
            .map(style => {
              style.kind == "bpmndi:BPMNLabelStyle" &&
              style.parent == Some(diagram.index)
            })
            .unwrap_or(false) {
            error(
              label, "di-label-style", "Label style must belong to the diagram",
            )
          }
        }
      }
    }
  }
  result
}
