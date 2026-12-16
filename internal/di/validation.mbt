///|
/// Resolve QNames against the scope of each DI element. A model reference
/// points at a semantic object, but sourceElement and targetElement are DI.
fn resolve_visual(
  doc : Document,
  entry : @model.Entry,
  attr : String,
) -> @model.Entry? {
  entry.node.get(attr).bind(key => doc.resolve(entry, key))
}

///|
fn visual_connector(doc : Document, e : @model.Entry) -> Bool {
  [
    "bpmn:SequenceFlow", "bpmn:MessageFlow", "bpmn:Association", "bpmn:ConversationLink",
  ].contains(e.kind) ||
  @model_ops.is_a(doc, e, "DataAssociation")
}

///|
fn sequence_endpoint(
  doc : Document,
  plane : @model.Entry,
  edge : @model.Entry,
) -> Bool {
  ["sourceElement", "targetElement"].any(name => {
    resolve_visual(doc, edge, name)
    .map(endpoint => {
      endpoint.parent == Some(plane.index) &&
      endpoint.kind == "bpmndi:BPMNEdge" &&
      resolve_visual(doc, endpoint, "bpmnElement")
      .map(t => t.kind == "bpmn:SequenceFlow")
      .unwrap_or(false)
    })
    .unwrap_or(false)
  })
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
    if plane.node.get("bpmnElement") is Some(_) &&
      !resolve_visual(doc, plane, "bpmnElement")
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
    }
    for visual in doc.children(plane) {
      let target = resolve_visual(doc, visual, "bpmnElement")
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
              .map(t => @model_ops.is_a(doc, t, "ChoreographyActivity"))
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
          if visual.node.get(name) is Some(_) &&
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
