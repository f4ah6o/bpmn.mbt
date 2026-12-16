///|
using @di {
  type Bounds,
  type Point,
  diagrams,
  label_bounds,
  number,
  read_bounds,
  waypoint,
}

///|
using @graph {event_defs, has_condition}

///|
using @layout {layout}

///|
using @model_ops {attr, fail, id, is_a, is_true, kind, node_ref, own_child}

///|
using @model {type Diagnostic, type Document, type Failure}

///|
fn boundary_interrupting(doc : Document, event : @model.Entry) -> Bool {
  if is_true(doc, event, "cancelActivity") {
    return true
  }
  // Keep existing boolean readings and extend only the padded true forms.
  guard event.node.attributes
    .iter()
    .find_first(attr => attr.qualified == "cancelActivity" && attr.uri == "")
    is Some(attribute) &&
    attribute.value != "true" &&
    attribute.value != "1" &&
    attribute.value.trim(chars=" \t\r\n") is ("true" | "1") else {
    return false
  }
  @model.has_standard_boundary_cancel_activity(doc, event)
}

///|
fn gateway_marker_standard_kind(
  doc : Document,
  entry : @model.Entry,
  uri : String,
  canonical_kind : String,
) -> Bool {
  guard entry.kind == canonical_kind else { return false }
  guard entry.node.get("type", uri="http://www.w3.org/2001/XMLSchema-instance")
    is Some(value) else {
    return true
  }
  // The index can fall back to the tag kind when an explicit type is unresolved.
  let value = value.trim(chars=" \t\r\n")
  let (prefix, local_name) = match value.split_once(":") {
    Some((prefix, local_name)) => {
      let prefix = prefix.to_owned()
      guard @model.valid_id(prefix) else { return false }
      (prefix, local_name.to_owned())
    }
    None => ("", value.to_owned())
  }
  @model.valid_id(local_name) &&
  entry.scope.get(prefix) == Some(uri) &&
  doc.registry.xsi_type(uri, local_name) == Some(canonical_kind)
}

///|
fn gateway_marker_visible(
  doc : Document,
  shape : @model.Entry,
  target : @model.Entry,
) -> Bool {
  let name = "isMarkerVisible"
  if is_true(doc, shape, name) {
    return true
  }
  guard gateway_marker_standard_kind(
      doc, target, @model.bpmn, "bpmn:ExclusiveGateway",
    ) &&
    gateway_marker_standard_kind(doc, shape, @model.bpmndi, "bpmndi:BPMNShape") else {
    return false
  }
  // Match Document::attribute's first property, including body properties.
  let selected = doc.registry
    .properties(shape.kind)
    .iter()
    .find_first(p => p.name == name && (p.attribute || p.body))
  guard selected is Some(property) &&
    property.uri == @model.bpmndi &&
    property.kind == "Boolean" &&
    property.attribute &&
    !property.body &&
    property.override_type == "" &&
    property.override_name == "" &&
    doc.attribute_uri(shape, property) == "" &&
    doc.registry.type_by_name(shape.kind) is Some(declaration) &&
    declaration.properties.any(own => physical_equal(own, property)) else {
    return false
  }
  guard shape.node.attributes
    .iter()
    .find_first(attr => attr.name_part == name && attr.uri == "")
    is Some(attribute) &&
    attribute.qualified == name &&
    attribute.value.trim(chars=" \t\r\n") is ("true" | "1") else {
    return false
  }
  // Descriptor entries can replace either built-in declaration by key.
  !doc.extensions.any(descriptor => {
    let prefix = @schema.string(@schema.get(descriptor, "prefix"))
    @schema.array(@schema.get(descriptor, "types")).any(entry => {
      let type_name = @schema.string(@schema.get(entry, "name"))
      type_name == shape.kind ||
      type_name == target.kind ||
      (prefix == "bpmndi" && type_name == "BPMNShape") ||
      (prefix == "bpmn" && type_name == "ExclusiveGateway")
    })
  })
}

///|
#derive(ToJson)
pub(all) struct Shape {
  id : String
  kind : String
  label : String
  bounds : Bounds
  label_bounds : Bounds?
  expanded : Bool
  horizontal : Bool
  marked : Bool
  pool_with_process : Bool
  di_id : String
  band_kind : String
  band_owner : String
  band_message : String
  throwing : Bool
  dashed : Bool
  markers : Array[String]
  label_style : LabelStyle
  symbol : String
  fill : String
  stroke : String
}

///|
#derive(ToJson)
pub(all) struct Edge {
  id : String
  source_id : String?
  target_id : String?
  kind : String
  label : String
  points : Array[Point]
  label_bounds : Bounds?
  stroke : String
  label_style : LabelStyle
  marker : String
}

///|
#derive(ToJson)
pub(all) struct Drawing {
  diagram_id : String?
  shapes : Array[Shape]
  edges : Array[Edge]
  viewport : Bounds
  diagnostics : Array[Diagnostic]
}

///|
fn safe_color(value : String) -> Bool {
  if value == "" || value.length() > 32 {
    return false
  }
  let uppercase = value.to_lower()
  if uppercase.has_prefix("#") {
    [4, 5, 7, 9].contains(value.length()) &&
    uppercase[1:]
    .to_owned()
    .to_array()
    .all(fn(c) { (c >= 'a' && c <= 'f') || (c >= '0' && c <= '9') })
  } else {
    uppercase.to_array().all(fn(c) { c >= 'a' && c <= 'z' }) &&
    uppercase != "none" &&
    uppercase != "transparent"
  }
}

///|
fn color(node : @tree.Element, names : Array[String]) -> String {
  let namespaces = [
    "http://bpmn.io/schema/bpmn/biocolor/1.0", "http://www.omg.org/spec/BPMN/non-normative/color/1.0",
  ]
  for a in node.attributes {
    if names.contains(a.name_part) &&
      namespaces.contains(a.uri) &&
      safe_color(a.value) {
      return a.value
    }
  }
  ""
}

///|
fn shape_fill(node : @tree.Element) -> String {
  let background = node.get(
    "background-color",
    uri="http://www.omg.org/spec/BPMN/non-normative/color/1.0",
  )
  let legacy = node.get("fill", uri="http://bpmn.io/schema/bpmn/biocolor/1.0")
  if background is Some(value) &&
    safe_color(value) &&
    legacy is Some(legacy_value) &&
    safe_color(legacy_value) {
    value
  } else {
    color(node, ["fill", "background-color"])
  }
}

///|
fn di_stroke(node : @tree.Element) -> String {
  let border = node.get(
    "border-color",
    uri="http://www.omg.org/spec/BPMN/non-normative/color/1.0",
  )
  let legacy = node.get("stroke", uri="http://bpmn.io/schema/bpmn/biocolor/1.0")
  if border is Some(value) &&
    safe_color(value) &&
    legacy is Some(legacy_value) &&
    safe_color(legacy_value) {
    value
  } else {
    color(node, ["stroke", "border-color"])
  }
}

///|
fn shape_kind(doc : Document, entry : @model.Entry) -> String {
  if is_a(doc, entry, "Event") {
    if kind(entry, "StartEvent") {
      "start"
    } else if kind(entry, "EndEvent") {
      "end"
    } else if kind(entry, "BoundaryEvent") {
      "boundary"
    } else {
      "intermediate"
    }
  } else if is_a(doc, entry, "Gateway") {
    "gateway"
  } else if is_a(doc, entry, "Activity") {
    if is_a(doc, entry, "SubProcess") {
      "subprocess"
    } else {
      "activity"
    }
  } else {
    if is_a(doc, entry, "ConversationNode") {
      return "conversation"
    }
    if is_a(doc, entry, "ChoreographyActivity") {
      return "choreography"
    }
    if !entry.kind.has_prefix("bpmn:") {
      return "unsupported"
    }
    match @schema.name_part(entry.kind) {
      "Participant" => "pool"
      "Lane" => "lane"
      "TextAnnotation" => "annotation"
      "Group" => "group"
      "DataObjectReference" | "DataObject" | "DataInput" | "DataOutput" =>
        "data"
      "Message" => "message-shape"
      "DataStoreReference" => "store"
      _ => "unsupported"
    }
  }
}

///|
fn edge_marker(
  doc : Document,
  entry : @model.Entry,
  source : @model.Entry?,
) -> String {
  if kind(entry, "SequenceFlow") {
    if source
      .map(fn(e) { node_ref(doc, e, "default") == id(entry) })
      .unwrap_or(false) {
      "default"
    } else if has_condition(entry) &&
      source.map(fn(e) { is_a(doc, e, "Activity") }).unwrap_or(false) {
      "conditional"
    } else {
      ""
    }
  } else if is_a(doc, entry, "DataAssociation") {
    "One"
  } else if kind(entry, "Association") {
    attr(entry, "associationDirection")
  } else {
    ""
  }
}

///|
fn drawing_viewport(
  shapes : Array[Shape],
  edges : Array[Edge],
  labels : LabelLayouts,
) -> Bounds {
  let mut left = 1.0e100
  let mut top = 1.0e100
  let mut right = -1.0e100
  let mut bottom = -1.0e100
  let include_bounds = fn(b : Bounds) {
    left = @cmp.minimum(left, b.x)
    top = @cmp.minimum(top, b.y)
    right = @cmp.maximum(right, b.x + b.width)
    bottom = @cmp.maximum(bottom, b.y + b.height)
  }
  for shape in shapes {
    include_bounds(shape.bounds)
    if shape.label_bounds is Some(bounds) {
      include_bounds(bounds)
    }
  }
  for edge in edges {
    for p in edge.points {
      include_bounds({ x: p.x, y: p.y, width: 0.0, height: 0.0, })
    }
    if edge.label_bounds is Some(bounds) {
      include_bounds(bounds)
    }
  }
  for label in labels.shapes {
    label_extent(label, include_bounds)
  }
  for label in labels.edges {
    label_extent(label, include_bounds)
  }
  if left > right {
    { x: 0.0, y: 0.0, width: 640.0, height: 360.0, }
  } else {
    {
      x: left - 48.0,
      y: top - 42.0,
      width: right - left + 96.0,
      height: bottom - top + 94.0,
    }
  }
}

///|
#derive(ToJson)
pub(all) struct LabelStyle {
  color : String
  family : String
  size : Double?
  bold : Bool
  italic : Bool
  underline : Bool
  strike : Bool
}

///|
fn label_style(doc : Document, element : @model.Entry) -> LabelStyle {
  let label = doc
    .children(element)
    .iter()
    .find_first(fn(e) { e.kind == "bpmndi:BPMNLabel" })
  let font = label
    .bind(fn(e) { doc.resolve(e, attr(e, "labelStyle")) })
    .bind(fn(style) {
      doc.children(style).iter().find_first(fn(e) { e.kind == "dc:Font" })
    })
  let flag = fn(key) {
    font.map(fn(f) { is_true(doc, f, key) }).unwrap_or(false)
  }
  {
    color: label.map(fn(e) { color(e.node, ["color"]) }).unwrap_or(""),
    family: font.map(fn(e) { attr(e, "name") }).unwrap_or(""),
    size: font.bind(fn(e) { number(e.node, "size") }),
    bold: flag("isBold"),
    italic: flag("isItalic"),
    underline: flag("isUnderline"),
    strike: flag("isStrikeThrough"),
  }
}

///|
fn group_caption_kind(doc : Document, entry : @model.Entry) -> String? {
  guard entry.node.get("type", uri="http://www.w3.org/2001/XMLSchema-instance")
    is Some(value) else {
    return Some(entry.kind)
  }
  // The index can fall back to the tag kind for an untrimmed explicit type.
  let value = value.trim(chars=" \t\r\n")
  let (prefix, local_name) = match value.split_once(":") {
    Some((prefix, local_name)) => {
      let prefix = prefix.to_owned()
      guard @model.valid_id(prefix) else { return None }
      (prefix, local_name.to_owned())
    }
    None => ("", value.to_owned())
  }
  guard @model.valid_id(local_name) && entry.scope.get(prefix) is Some(uri) else {
    return None
  }
  doc.registry.xsi_type(uri, local_name)
}

///|
fn group_caption(doc : Document, group : @model.Entry) -> String {
  let category = doc
    .references_from(group)
    .iter()
    .find_first(fn(reference) {
      reference.property == "categoryValueRef" &&
      reference.descriptor.uri == @model.bpmn &&
      reference.descriptor.kind == "bpmn:CategoryValue"
    })
    .bind(fn(reference) { reference.target })
  guard category is Some(value) &&
    group_caption_kind(doc, value) is Some(value_kind) &&
    doc.registry.is_a(value_kind, "bpmn:CategoryValue") else {
    return ""
  }

  guard doc.registry
    .properties(value_kind)
    .iter()
    .find_first(fn(property) {
      property.name == "value" &&
      property.uri == @model.bpmn &&
      property.attribute &&
      !property.body &&
      property.kind == "String"
    })
    is Some(property) else {
    return ""
  }
  if value.node.get(property.name, uri=doc.attribute_uri(value, property))
    is Some(caption) {
    return caption
  }
  match property.default_value {
    Some(String(caption)) => caption
    _ => ""
  }
}

///|
fn event_symbol(doc : Document, event : @model.Entry) -> String {
  let defs = event_defs(doc, event)
  if defs.length() > 1 {
    if is_true(doc, event, "parallelMultiple") {
      "ParallelMultiple"
    } else {
      "Multiple"
    }
  } else if defs.get(0) is Some(definition) {
    @schema.name_part(definition.kind)
  } else {
    @schema.name_part(event.kind)
  }
}

///|
fn global_task(doc : Document, e : @model.Entry) -> @model.Entry? {
  guard kind(e, "CallActivity") &&
    doc.resolve(e, attr(e, "calledElement")) is Some(called) &&
    is_a(doc, called, "GlobalTask") else {
    return None
  }
  Some(called)
}

///|
/// §9.3.1. An absent maximum is unbounded, even though the moddle
/// descriptor supplies 1 as a default. Read the explicit XML value.
fn multiple_participant(e : @model.Entry) -> Bool {
  guard kind(e, "Participant") &&
    own_child(e.node, @model.bpmn, "participantMultiplicity") is Some(count) else {
    return false
  }
  guard count.get("maximum") is Some(raw) else { return true }
  @model.typed_value("Integer", raw.trim().to_owned()) is Number(n, ..) &&
  n >= 2.0
}

///|
fn activity_markers(
  doc : Document,
  e : @model.Entry,
  expanded : Bool,
) -> Array[String] {
  let marks = []
  if is_true(doc, e, "isCollection") ||
    doc
    .resolve(e, attr(e, "dataObjectRef"))
    .map(fn(d) { is_true(doc, d, "isCollection") })
    .unwrap_or(false) ||
    multiple_participant(e) {
    marks.push("parallel")
  }
  if kind(e, "SubConversation") ||
    (
      kind(e, "CallConversation") &&
      doc.resolve(e, attr(e, "calledCollaborationRef")) is Some(called) &&
      kind(called, "Collaboration")
    ) {
    marks.push("collapsed")
  }
  if is_a(doc, e, "ChoreographyActivity") {
    match attr(e, "loopType") {
      "Standard" => marks.push("loop")
      "MultiInstanceSequential" => marks.push("sequential")
      "MultiInstanceParallel" => marks.push("parallel")
      _ => ()
    }
  }
  for child in doc.children(e) {
    if kind(child, "StandardLoopCharacteristics") {
      marks.push("loop")
    }
    if kind(child, "MultiInstanceLoopCharacteristics") {
      marks.push(
        if is_true(doc, child, "isSequential") {
          "sequential"
        } else {
          "parallel"
        },
      )
    }
  }
  if is_true(doc, e, "isForCompensation") {
    marks.push("compensation")
  }
  if kind(e, "AdHocSubProcess") {
    marks.push("adhoc")
  }
  if !expanded &&
    kind(e, "SubProcess") &&
    is_true(doc, e, "triggeredByEvent") &&
    @model_ops.children_of(doc, e, "StartEvent") is [start] {
    // A collapsed event subprocess carries a miniature of its own trigger.
    let prefix = if is_true(doc, start, "isInterrupting") {
      "start:"
    } else {
      "dashed-start:"
    }
    marks.push(prefix + event_symbol(doc, start))
  }
  if !expanded &&
    kind(e, "CallChoreography") &&
    doc.resolve(e, attr(e, "calledChoreographyRef")) is Some(called) &&
    kind(called, "Choreography") {
    marks.push("collapsed")
  }
  // Tables 12.18–20 distinguish an atomic call (including an unspecified
  // calledElement) from a collapsed process. Keep unresolved external
  // processes and typed extension calls recognizable without guessing a task.
  if kind(e, "CallActivity") {
    if !expanded &&
      attr(e, "calledElement").trim() != "" &&
      global_task(doc, e) is None {
      marks.push("collapsed")
    }
  } else if is_a(doc, e, "CallActivity") {
    marks.push("collapsed")
  }
  marks
}

///|
pub fn draw(doc : Document, diagram_id? : String) -> Drawing raise Failure {
  draw_detailed(doc, diagram_id?).drawing
}

///|
pub struct DetailedDrawing {
  drawing : Drawing
  diagram_key : String?
  diagram_keys : Array[String]
  shape_keys : Array[String]
  edge_keys : Array[String]
  priv labels : LabelLayouts
}

///|
pub fn draw_detailed(
  doc : Document,
  diagram_id? : String,
  diagram_key? : String,
) -> DetailedDrawing raise Failure {
  let (active, diagnostics) = if diagrams(doc).is_empty() {
    layout(doc)
  } else {
    (doc, [])
  }
  let available = @di.addressed_diagrams(active)
  let chosen = if diagram_key is Some(key) {
    Some(@di.resolve_diagram(active, key))
  } else {
    available
    .iter()
    .find_first(fn(e) { diagram_id is None || e.diagram.id() == diagram_id })
  }
  if diagram_id is Some(requested) && chosen is None {
    raise fail("unknown-diagram", "Unknown BPMN diagram", id=requested)
  }
  let shapes = []
  let edges = []
  let shape_keys = []
  let edge_keys = []
  if chosen is Some(diagram) {
    if diagram.plane is Some(plane) {
      for item in @di.addressed_entries(active, diagram) {
        let element = item.entry
        if element.parent != Some(plane.index) {
          continue
        }
        let target = active.resolve(element, attr(element, "bpmnElement"))
        guard target is Some(target) else {
          // A graphical data association docked to a sequence flow has
          // DI endpoints and no semantic connector (§12.2.3.5).
          if element.kind == "bpmndi:BPMNEdge" &&
            element.node.get("bpmnElement") is None &&
            @di.sequence_endpoint(active, plane, element) {
            let points = element.node.children().filter_map(waypoint)
            if points.length() < 2 {
              diagnostics.push(
                element.located(
                  "render-invalid-waypoints", "Edge requires at least two finite waypoints",
                ),
              )
              continue
            }
            fn depicted(key : String) -> String? {
              active
              .resolve_ref_attribute(element, key)
              .bind(e => active.resolve_ref_attribute(e, "bpmnElement"))
              .bind(e => e.id())
            }
            edge_keys.push(item.key)
            edges.push({
              id: id(element),
              source_id: depicted("sourceElement"),
              target_id: depicted("targetElement"),
              kind: "association",
              label: "",
              points,
              label_bounds: label_bounds(element.node),
              stroke: di_stroke(element.node),
              label_style: label_style(active, element),
              marker: "One",
            })
            continue
          }
          diagnostics.push(
            element.located(
              "render-unresolved-element", "DI does not reference a local BPMN element",
            ),
          )
          continue
        }
        let label = if kind(target, "TextAnnotation") {
          own_child(target.node, @model.bpmn, "text")
          .map(fn(n) { n.text() })
          .unwrap_or("")
        } else {
          attr(target, "name")
        }
        for label in active.children(element) {
          if label.kind == "bpmndi:BPMNLabel" &&
            attr(label, "labelStyle") != "" &&
            active.resolve(label, attr(label, "labelStyle")) is None {
            diagnostics.push(
              target.located(
                "render-unresolved-label-style", "Cannot resolve DI label style",
              ),
            )
          }
        }
        let label_bounds = label_bounds(element.node)
        if element.kind == "bpmndi:BPMNShape" {
          guard own_child(element.node, @model.dc, "Bounds").bind(read_bounds)
            is Some(bounds) else {
            diagnostics.push(
              target.located(
                "render-invalid-bounds", "Shape requires finite bounds and positive dimensions",
              ),
            )
            continue
          }
          let band = attr(element, "participantBandKind")
          let notation = if band != "" && kind(target, "Participant") {
            "participant-band"
          } else {
            shape_kind(active, target)
          }
          if notation == "unsupported" {
            diagnostics.push(
              target.located(
                "render-unsupported",
                "Unsupported BPMN shape " + target.kind,
              ),
            )
          }
          if is_a(active, target, "Event") &&
            active
            .references_from(target)
            .any(fn(r) {
              r.property == "eventDefinitionRef" && r.target is None
            }) {
            diagnostics.push(
              target.located(
                "render-unresolved-event", "Cannot resolve event definition",
              ),
            )
          }
          let symbol = if global_task(active, target) is Some(called) {
            @schema.name_part(called.kind)
          } else if kind(target, "EventBasedGateway") &&
            attr(target, "eventGatewayType") == "Parallel" {
            "ParallelEventGateway"
          } else if kind(target, "EventBasedGateway") &&
            is_true(active, target, "instantiate") {
            "InstantiatingEventGateway"
          } else if kind(target, "ReceiveTask") &&
            is_true(active, target, "instantiate") {
            "InstantiatingReceiveTask"
          } else {
            event_symbol(active, target)
          }
          shape_keys.push(item.key)
          shapes.push({
            id: id(target),
            kind: notation,
            label: if kind(target, "Group") &&
              group_caption_kind(active, target) == Some("bpmn:Group") {
              group_caption(active, target)
            } else {
              label
            },
            bounds,
            label_bounds,
            expanded: @di.shape_is_expanded(element),
            horizontal: element.node.get("isHorizontal") is None ||
            is_true(active, element, "isHorizontal"),
            marked: gateway_marker_visible(active, element, target),
            pool_with_process: kind(target, "Participant") &&
            node_ref(active, target, "processRef") != "",
            di_id: id(element),
            band_kind: band,
            band_owner: node_ref(active, element, "choreographyActivityShape"),
            band_message: if band != "" &&
              is_true(active, element, "isMessageVisible") {
              band
            } else {
              ""
            },
            throwing: is_a(active, target, "ThrowEvent") ||
            kind(target, "SendTask"),
            dashed: (
              kind(target, "BoundaryEvent") &&
              !boundary_interrupting(active, target)
            ) ||
            (
              kind(target, "StartEvent") &&
              !is_true(active, target, "isInterrupting")
            ) ||
            is_true(active, target, "triggeredByEvent"),
            markers: activity_markers(
              active,
              target,
              @di.shape_is_expanded(element),
            ),
            label_style: label_style(active, element),
            symbol,
            fill: {
              let paint = shape_fill(element.node)
              if paint == "" && band.has_suffix("non_initiating") {
                "#d0d0d0"
              } else {
                paint
              }
            },
            stroke: di_stroke(element.node),
          })
        } else if element.kind == "bpmndi:BPMNEdge" {
          let points = element.node.children().filter_map(waypoint)
          if points.length() < 2 {
            diagnostics.push(
              target.located(
                "render-invalid-waypoints", "Edge requires at least two finite waypoints",
              ),
            )
            continue
          }
          let notation = if kind(target, "MessageFlow") {
            "message"
          } else if kind(target, "SequenceFlow") {
            "sequence"
          } else if kind(target, "ConversationLink") {
            "conversation-link"
          } else if kind(target, "Association") ||
            is_a(active, target, "DataAssociation") {
            "association"
          } else {
            diagnostics.push(
              target.located(
                "render-unsupported",
                "Unsupported BPMN edge " + target.kind,
              ),
            )
            "unsupported"
          }
          let (source, endpoint) = @graph.visual_edge_endpoints(
            active, target, element,
          )
          edge_keys.push(item.key)
          edges.push({
            id: id(target),
            source_id: source.bind(fn(entry) { entry.id() }),
            target_id: endpoint.bind(fn(entry) { entry.id() }),
            kind: notation,
            label,
            points,
            label_bounds,
            stroke: di_stroke(element.node),
            label_style: label_style(active, element),
            marker: if kind(target, "MessageFlow") &&
              active.resolve(target, attr(target, "messageRef")) is Some(_) {
              element.node.get("messageVisibleKind").unwrap_or("initiating")
            } else {
              edge_marker(active, target, source)
            },
          })
        }
      }
    } else {
      diagnostics.push(
        diagram.diagram.located("render-missing-plane", "Diagram has no plane"),
      )
    }
  }
  let labels = { shapes: shape_labels(shapes), edges: edges.map(edge_label), }
  {
    drawing: {
      diagram_id: chosen.bind(fn(d) { d.diagram.id() }),
      viewport: drawing_viewport(shapes, edges, labels),
      shapes,
      edges,
      diagnostics,
    },
    diagram_key: chosen.bind(fn(d) {
      if d.key == "" {
        None
      } else {
        Some(d.key)
      }
    }),
    diagram_keys: available.filter_map(fn(d) {
      if d.key == "" {
        None
      } else {
        Some(d.key)
      }
    }),
    shape_keys,
    edge_keys,
    labels,
  }
}

///|
fn escape(value : String) -> String {
  @xml.escape(value)
}

///|
fn svg_position(p : Point) -> String {
  p.x.to_string() + "," + p.y.to_string()
}

///|
fn label_font_size(style : LabelStyle) -> Double {
  match style.size {
    Some(size) if size > 0.0 => size
    _ => 12.0
  }
}

///|
fn svg_text(out : StringBuilder, layout : LabelLayout) -> Unit {
  guard layout.lines.get(0) is Some(first) else { return }
  let style = layout.style
  let size = layout.size
  let x = layout.x
  let baseline = first.baseline
  let anchor = layout.anchor
  if layout.rotation is Some(p) {
    out.write_string(
      "<g transform=\"translate(" +
      p.x.to_string() +
      " " +
      p.y.to_string() +
      ") rotate(-90)\">",
    )
  }
  let paint = if style.color == "" { "#17283a" } else { style.color }
  let attrs = StringBuilder()
  if style.family != "" {
    attrs.write_string(" font-family=\"" + escape(style.family) + "\"")
  }
  if style.size is Some(authored) && authored > 0.0 {
    attrs.write_string(" font-size=\"" + size.to_string() + "\"")
  }
  if style.bold {
    attrs.write_string(" font-weight=\"bold\"")
  }
  if style.italic {
    attrs.write_string(" font-style=\"italic\"")
  }
  let decorations = []
  if style.underline {
    decorations.push("underline")
  }
  if style.strike {
    decorations.push("line-through")
  }
  if !decorations.is_empty() {
    attrs.write_string(" text-decoration=\"" + decorations.join(" ") + "\"")
  }
  out.write_string(
    "<text x=\"" +
    x.to_string() +
    "\" y=\"" +
    baseline.to_string() +
    "\" text-anchor=\"" +
    anchor +
    "\" fill=\"" +
    paint +
    "\"" +
    attrs.to_string() +
    " stroke=\"none\">",
  )
  for line in layout.lines {
    out.write_string(
      "<tspan x=\"" +
      x.to_string() +
      "\" y=\"" +
      line.baseline.to_string() +
      "\">" +
      escape(line.text) +
      "</tspan>",
    )
  }
  out.write_string("</text>")
  if layout.rotation is Some(_) {
    out.write_string("</g>")
  }
}

///|
let service_gear : String = "<path d=\"M-1.4-7H1.4L1.7-5 2.7-4.5 4.5-5.8 6-3.7 4.7-2.2 5.2-1.2 7-1V1L5.2 1.2 4.7 2.2 6 3.7 4.5 5.8 2.7 4.5 1.7 5 1.4 7H-1.4L-1.7 5-2.7 4.5-4.5 5.8-6 3.7-4.7 2.2-5.2 1.2-7 1V-1L-5.2-1.2-4.7-2.2-6-3.7-4.5-5.8-2.7-4.5-1.7-5Z\"/><circle r=\"2.5\"/>"

///|
fn svg_symbol(
  out : StringBuilder,
  shape : Shape,
  x : Double,
  y : Double,
) -> Unit {
  let symbol = match shape.symbol {
    "ParallelGateway" => "<path d=\"M-11 0H11M0-11V11\" stroke-width=\"4\"/>"
    "ExclusiveGateway" if shape.marked =>
      "<path d=\"M-7-7L7 7M7-7L-7 7\" stroke-width=\"3\"/>"
    "InclusiveGateway" => "<circle r=\"10\" stroke-width=\"3\"/>"
    "ComplexGateway" =>
      "<path d=\"M-11 0H11M0-11V11M-8-8L8 8M-8 8L8-8\" stroke-width=\"2.5\"/>"
    "EventBasedGateway" =>
      "<circle r=\"14\"/><circle r=\"11\"/><path d=\"M0-7L7-2 4 6H-4L-7-2Z\"/>"
    "ParallelEventGateway" =>
      "<circle r=\"14\"/><path d=\"M-3-8H3V-3H8V3H3V8H-3V3H-8V-3H-3Z\"/>"
    "InstantiatingEventGateway" =>
      "<circle r=\"14\"/><path d=\"M0-7L7-2 4 6H-4L-7-2Z\"/>"
    "InstantiatingReceiveTask" =>
      "<circle r=\"12\"/><path d=\"M-8-5H8V5H-8ZM-8-5L0 1 8-5\"/>"
    "Multiple" => "<path d=\"M0-9L9-3 5 8H-5L-9-3Z\"/>"
    "ParallelMultiple" => "<path d=\"M-3-9H3V-3H9V3H3V9H-3V3H-9V-3H-3Z\"/>"
    "MessageEventDefinition" | "SendTask" | "ReceiveTask" =>
      "<path d=\"M-9-5H9V6H-9Z\"/><path fill=\"none\" stroke=\"" +
      (if shape.throwing { "white" } else { "currentColor" }) +
      "\" d=\"M-9-5L0 1 9-5\"/>"
    "TimerEventDefinition" =>
      "<circle r=\"10\"/><path stroke-width=\"0.85\" d=\"M0-10V-8M5-8.66L4-6.93M8.66-5L6.93-4M10 0H8M8.66 5L6.93 4M5 8.66L4 6.93M0 10V8M-5 8.66L-4 6.93M-8.66 5L-6.93 4M-10 0H-8M-8.66-5L-6.93-4M-5-8.66L-4-6.93\"/><path stroke-width=\"1.4\" stroke-linecap=\"round\" d=\"M-3-4L0 0 5-4\"/>"
    "SignalEventDefinition" => "<path d=\"M0-8L8 7H-8Z\"/>"
    "ErrorEventDefinition" => "<path d=\"M-8 5L-1-7 1 3 8-5 2 8-1-2Z\"/>"
    "EscalationEventDefinition" => "<path d=\"M0-8L8 7 0 2-8 7Z\"/>"
    "CancelEventDefinition" =>
      "<path d=\"M-8-5L-5-8 0-3 5-8 8-5 3 0 8 5 5 8 0 3-5 8-8 5-3 0Z\"/>"
    "CompensateEventDefinition" => "<path d=\"M-8 0L0-6V6ZM0 0L8-6V6Z\"/>"
    "ConditionalEventDefinition" =>
      "<path d=\"M-5-8H5V8H-5ZM-3-4H3M-3 0H3M-3 4H3\"/>"
    "TerminateEventDefinition" => "<circle r=\"9\" fill=\"currentColor\"/>"
    "LinkEventDefinition" => "<path d=\"M-8-3H1V-7L8 0 1 7V3H-8Z\"/>"
    "UserTask" | "GlobalUserTask" =>
      "<path d=\"M-4-5A4 4 0 0 1 4-5Q2-7 0-6T-4-5Z\" fill=\"currentColor\"/><path stroke-linejoin=\"round\" d=\"M-4-5Q-4-1-2 0V1L-6 3Q-8 4-8 9H8Q8 4 6 3L2 1V0Q4-1 4-5M-5 5V9M5 5V9M-2 1L0 4 2 1\"/>"
    "ServiceTask" =>
      "<g transform=\"translate(-4 -4)\">" +
      service_gear +
      "</g><g transform=\"translate(5 5) rotate(22.5)\">" +
      service_gear +
      "</g>"
    "BusinessRuleTask" | "GlobalBusinessRuleTask" =>
      "<rect x=\"-9\" y=\"-7\" width=\"18\" height=\"14\"/><path d=\"M-9-7H9V-3H-9Z\" fill=\"currentColor\" fill-opacity=\".35\"/><path d=\"M-9 2H9M-3-3V7\"/>"
    "ScriptTask" | "GlobalScriptTask" =>
      "<path stroke-linejoin=\"round\" d=\"M-8 8C-2 6-10-8-4-8H8C2-6 10 8 4 8ZM8-8Q11-8 10-5H6M-8 8Q-10 8-10 5H2Q2 8 4 8M-3-4H4M-3-1H4M-2 2H4\"/>"
    "ManualTask" | "GlobalManualTask" =>
      "<path stroke-linejoin=\"round\" d=\"M-10-3H-7L-2-8Q0-10 1-8L-1-5H8Q11-5 10-2H2H8Q10 0 8 1H2H7Q9 3 7 4H2H5Q7 6 5 7H-2L-7 5H-10ZM-7-3V5\"/>"
    _ => ""
  }
  if symbol != "" {
    // Keep event gateway rings inside even a small DI diamond. A 48-unit
    // diamond gives the 14-unit outer ring a three-unit margin.
    let side = @cmp.minimum(shape.bounds.width, shape.bounds.height)
    let nominal = if shape.kind == "gateway" {
      match shape.symbol {
        "EventBasedGateway"
        | "ParallelEventGateway"
        | "InstantiatingEventGateway" => 48.0
        _ => 38.0
      }
    } else if ["start", "end", "intermediate", "boundary"].contains(shape.kind) {
      32.0
    } else {
      0.0
    }
    let icon = if side > 0.0 && side < nominal {
      "<g transform=\"scale(" +
      (side / nominal).to_string() +
      ")\">" +
      symbol +
      "</g>"
    } else {
      symbol
    }
    out.write_string(
      "<g transform=\"translate(" +
      x.to_string() +
      " " +
      y.to_string() +
      ")\" fill=\"" +
      (if shape.throwing { "currentColor" } else { "none" }) +
      "\">" +
      icon +
      "</g>",
    )
  }
}

///|
fn svg_rect(out : StringBuilder, b : Bounds, extra : String) -> Unit {
  out.write_string(
    "<rect x=\"" +
    b.x.to_string() +
    "\" y=\"" +
    b.y.to_string() +
    "\" width=\"" +
    b.width.to_string() +
    "\" height=\"" +
    b.height.to_string() +
    "\"" +
    extra +
    "/>",
  )
}

///|
fn svg_shape(
  out : StringBuilder,
  shape : Shape,
  label : LabelLayout,
  key : String?,
  shapes : Array[Shape],
) -> Unit {
  let b = shape.bounds
  let x = b.x.to_string()
  let y = b.y.to_string()
  let w = b.width.to_string()
  let h = b.height.to_string()
  let cx = b.x + b.width / 2.0
  let cy = b.y + b.height / 2.0
  let fill = if shape.fill != "" {
    shape.fill
  } else {
    match shape.kind {
      "pool" | "lane" => "#f4f7fa"
      "group" | "annotation" => "none"
      _ => "#ffffff"
    }
  }
  let stroke = if shape.stroke != "" { shape.stroke } else { "#344c63" }
  out.write_string(
    "<g data-element=\"" +
    escape(shape.id) +
    di_key_attribute(key) +
    "\" data-kind=\"" +
    shape.kind +
    "\" stroke=\"" +
    stroke +
    "\" fill=\"" +
    fill +
    "\" color=\"" +
    stroke +
    "\">",
  )
  match shape.kind {
    "start" | "end" | "boundary" | "intermediate" => {
      let outer = if shape.kind == "end" { "3.5" } else { "1.7" }
      let ellipse = fn(rx : Double, ry : Double, attrs : String) {
        out.write_string(
          "<ellipse cx=\"" +
          cx.to_string() +
          "\" cy=\"" +
          cy.to_string() +
          "\" rx=\"" +
          rx.to_string() +
          "\" ry=\"" +
          ry.to_string() +
          "\"" +
          attrs +
          "/>",
        )
      }
      let dash = if shape.dashed { " stroke-dasharray=\"5 3\"" } else { "" }
      ellipse(
        b.width / 2.0,
        b.height / 2.0,
        " stroke-width=\"" + outer + "\"" + dash,
      )
      if shape.kind == "intermediate" || shape.kind == "boundary" {
        ellipse(
          @cmp.maximum(1.0, b.width / 2.0 - 4.0),
          @cmp.maximum(1.0, b.height / 2.0 - 4.0),
          " fill=\"none\"" + dash,
        )
      }
      svg_symbol(out, shape, cx, cy)
    }
    "gateway" => {
      out.write_string(
        "<polygon points=\"" +
        svg_position({ x: cx, y: b.y, }) +
        " " +
        svg_position({ x: b.x + b.width, y: cy, }) +
        " " +
        svg_position({ x: cx, y: b.y + b.height, }) +
        " " +
        svg_position({ x: b.x, y: cy, }) +
        "\"/>",
      )
      svg_symbol(out, shape, cx, cy)
    }
    "conversation" => {
      let half = b.width / 2.0
      let quarter = half / 2.0
      let points : Array[Point] = [
        { x: b.x + quarter, y: b.y, },
        { x: b.x + 3.0 * quarter, y: b.y, },
        { x: b.x + b.width, y: cy, },
        { x: b.x + 3.0 * quarter, y: b.y + b.height, },
        { x: b.x + quarter, y: b.y + b.height, },
        { x: b.x, y: cy, },
      ]
      out.write_string(
        "<polygon points=\"" +
        points.map(svg_position).join(" ") +
        "\" stroke-width=\"" +
        (if shape.symbol == "CallConversation" { "3" } else { "1.5" }) +
        "\"/>",
      )
    }
    "participant-band" => svg_participant_band(out, shape)
    "activity" | "subprocess" | "choreography" => {
      svg_rect(
        out,
        b,
        " rx=\"8\"" +
        (if shape.dashed { " stroke-dasharray=\"5 3\"" } else { "" }) +
        (if [
            "CallActivity", "CallChoreography", "GlobalTask", "GlobalUserTask", "GlobalManualTask",
            "GlobalBusinessRuleTask", "GlobalScriptTask",
          ].contains(shape.symbol) {
          " stroke-width=\"3\""
        } else {
          ""
        }),
      )
      if shape.symbol == "Transaction" {
        svg_rect(
          out,
          {
            x: b.x + 3.0,
            y: b.y + 3.0,
            width: b.width - 6.0,
            height: b.height - 6.0,
          },
          " rx=\"6\" fill=\"none\"",
        )
      }
      svg_symbol(out, shape, b.x + 16.0, b.y + 16.0)
    }
    "pool" | "lane" => {
      svg_rect(out, b, "")
      let header = pool_header(shape)
      let points = if shape.horizontal {
        "M" + (b.x + header).to_string() + "," + y + "v" + h
      } else {
        "M" + x + "," + (b.y + header).to_string() + "h" + w
      }
      if shape.pool_with_process {
        out.write_string("<path d=\"" + points + "\" fill=\"none\"/>")
      }
    }
    "annotation" =>
      out.write_string(
        "<path transform=\"translate(" +
        x +
        " " +
        y +
        ")\" d=\"M14 0H0V" +
        h +
        "H14\" fill=\"none\"/>",
      )
    "group" => svg_rect(out, b, " rx=\"8\" stroke-dasharray=\"9 4 2 4\"")
    "message-shape" => {
      svg_rect(out, b, "")
      out.write_string(
        "<path d=\"M" +
        x +
        " " +
        y +
        "L" +
        cx.to_string() +
        " " +
        cy.to_string() +
        "L" +
        (b.x + b.width).to_string() +
        " " +
        y +
        "\" fill=\"none\"/>",
      )
    }
    "data" => {
      let fold = (b.width - 12.0).to_string()
      out.write_string(
        "<path transform=\"translate(" +
        x +
        " " +
        y +
        ")\" d=\"M0 0H" +
        fold +
        "L" +
        w +
        " 12V" +
        h +
        "H0ZM" +
        fold +
        " 0V12H" +
        w +
        "\"/>",
      )
      if shape.symbol == "DataInput" || shape.symbol == "DataOutput" {
        out.write_string(
          "<path transform=\"translate(" +
          (b.x + 4.0).to_string() +
          " " +
          (b.y + 8.0).to_string() +
          ")\" fill=\"" +
          (if shape.symbol == "DataOutput" { "currentColor" } else { "none" }) +
          "\" d=\"M0-2H5V-4L10 0 5 4V2H0Z\"/>",
        )
      }
    }
    "store" => {
      let base = (b.height - 9.0).to_string()
      out.write_string(
        "<path transform=\"translate(" +
        x +
        " " +
        y +
        ")\" d=\"M0 9V" +
        base +
        "A" +
        (b.width / 2.0).to_string() +
        " 9 0 0 0 " +
        w +
        " " +
        base +
        "V9Z\"/><ellipse cx=\"" +
        cx.to_string() +
        "\" cy=\"" +
        (b.y + 9.0).to_string() +
        "\" rx=\"" +
        (b.width / 2.0).to_string() +
        "\" ry=\"9\"/>",
      )
      for offset in [13.0, 17.0] {
        if offset < b.height - 9.0 {
          out.write_string(
            "<path fill=\"none\" d=\"M" +
            x +
            " " +
            (b.y + offset).to_string() +
            "a" +
            (b.width / 2.0).to_string() +
            " 9 0 0 0 " +
            w +
            " 0\"/>",
          )
        }
      }
    }
    _ => svg_rect(out, b, " stroke-dasharray=\"4 4\"")
  }
  let marks = []
  for marker in shape.markers {
    if marker.has_prefix("start:") || marker.has_prefix("dashed-start:") {
      let dashed = marker.has_prefix("dashed-start:")
      let symbol = marker.split(":").to_array()[1].to_owned()
      out.write_string(
        "<g data-marker=\"event-start\" transform=\"translate(" +
        (b.x + 15.0).to_string() +
        " " +
        (b.y + 15.0).to_string() +
        ") scale(0.65)\"><circle r=\"15\" fill=\"none\"" +
        (if dashed { " stroke-dasharray=\"5 3\"" } else { "" }) +
        "/>",
      )
      svg_symbol(out, { ..shape, symbol, throwing: false, }, 0.0, 0.0)
      out.write_string("</g>")
    } else {
      marks.push(marker)
    }
  }
  if (shape.kind == "subprocess" || shape.symbol == "SubChoreography") &&
    !shape.expanded &&
    !marks.contains("collapsed") {
    marks.push("collapsed")
  }
  let mut marker_bottom = b.y + b.height
  // Reserve the bottom participant bands. They are painted after the body.
  if shape.kind == "choreography" && !marks.is_empty() {
    for band in shapes {
      // The DI association wins over geometry, even for repeated views of
      // one semantic interaction. Unlinked bands retain the geometry fallback.
      let belongs = if band.band_owner != "" {
        band.band_owner == shape.di_id
      } else {
        band.bounds.x == b.x && band.bounds.width == b.width
      }
      if band.kind == "participant-band" &&
        belongs &&
        (
          band.band_kind.has_prefix("bottom_") ||
          (band.band_kind.has_prefix("middle_") && band.bounds.y > cy)
        ) &&
        band.bounds.y > b.y &&
        band.bounds.y < b.y + b.height {
        marker_bottom = @cmp.minimum(marker_bottom, band.bounds.y)
      }
    }
  }
  for i, mark in marks {
    let path = match mark {
      "loop" => "M4 3A5 5 0 1 0-4 3L-6 0M-4 3L-1 1"
      "parallel" => "M-4-5V5M0-5V5M4-5V5"
      "sequential" => "M-5-4H5M-5 0H5M-5 4H5"
      "compensation" => "M-7 0L0-5V5ZM0 0L7-5V5Z"
      "adhoc" => "M-7 2Q-4-5 0 0T7-2"
      _ => "M-6-6H6V6H-6ZM-4 0H4M0-4V4"
    }
    let x = cx + (i.to_double() - (marks.length() - 1).to_double() / 2.0) * 16.0
    out.write_string(
      "<path data-marker=\"" +
      mark +
      "\" transform=\"translate(" +
      x.to_string() +
      " " +
      (marker_bottom - 10.0).to_string() +
      ")\" fill=\"none\" d=\"" +
      path +
      "\"/>",
    )
  }
  svg_text(out, label)
  out.write_string("</g>")
}

///|
fn polyline_midpoint(points : Array[Point]) -> (Point, Bool)? {
  guard points.get(0) is Some(first) else { return None }
  let lengths = []
  let mut total = 0.0
  for i in 1..<points.length() {
    let start = points[i - 1]
    let end = points[i]
    let length = @math.hypot(end.x - start.x, end.y - start.y)
    lengths.push(length)
    total += length
  }
  let mut remaining = total / 2.0
  for i, length in lengths {
    if length > 0.0 && remaining <= length {
      let start = points[i]
      let end = points[i + 1]
      let fraction = remaining / length
      return Some(
        (
          {
            x: start.x + (end.x - start.x) * fraction,
            y: start.y + (end.y - start.y) * fraction,
          },
          (end.y - start.y).abs() > (end.x - start.x).abs(),
        ),
      )
    }
    remaining -= length
  }
  Some((first, false))
}

///|
fn svg_edge(
  out : StringBuilder,
  edge : Edge,
  label : LabelLayout,
  key : String?,
) -> Unit {
  let points = edge.points.map(svg_position).join(" ")
  let stroke = if edge.stroke == "" { "#344c63" } else { edge.stroke }
  let attrs = match edge.kind {
    "conversation-link" => ""
    "unsupported" => " stroke-dasharray=\"4 4\""
    "message" =>
      " stroke-dasharray=\"8 5\" marker-start=\"url(#source-circle)\" marker-end=\"url(#open-arrow)\""
    "association" =>
      " stroke-dasharray=\"2 5\"" +
      (if ["One", "Both"].contains(edge.marker) {
        " marker-end=\"url(#association-arrow)\""
      } else {
        ""
      }) +
      (if edge.marker == "Both" {
        " marker-start=\"url(#association-arrow)\""
      } else {
        ""
      })
    _ =>
      " marker-end=\"url(#sequence-arrow)\"" +
      (if edge.marker == "default" {
        " marker-start=\"url(#default-flow)\""
      } else if edge.marker == "conditional" {
        " marker-start=\"url(#conditional-flow)\""
      } else {
        ""
      })
  }
  out.write_string(
    "<g data-element=\"" +
    escape(edge.id) +
    di_key_attribute(key) +
    "\" data-kind=\"edge\" color=\"" +
    stroke +
    "\">",
  )
  out.write_string(
    "<polyline points=\"" +
    points +
    "\" fill=\"none\" stroke=\"" +
    stroke +
    "\" stroke-width=\"1.6\"" +
    attrs +
    "/>",
  )
  if edge.kind == "conversation-link" {
    out.write_string(
      "<polyline points=\"" +
      points +
      "\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"4\"/><polyline points=\"" +
      points +
      "\" fill=\"none\" stroke=\"white\" stroke-width=\"2\"/>",
    )
  }
  if edge.kind == "message" &&
    edge.marker != "" &&
    polyline_midpoint(edge.points) is Some((center, _)) {
    let filled = edge.marker == "non_initiating"
    out.write_string(
      "<g transform=\"translate(" +
      svg_position(center) +
      ")\"><path d=\"M-9-6H9V6H-9Z\" stroke=\"currentColor\" fill=\"" +
      (if filled { "currentColor" } else { "white" }) +
      "\"/><path d=\"M-9-6L0 1 9-6\" fill=\"none\" stroke=\"" +
      (if filled { "white" } else { "currentColor" }) +
      "\"/></g>",
    )
  }
  svg_text(out, label)
  out.write_string("</g>")
}

///|
fn di_key_attribute(key : String?) -> String {
  key.map(k => "\" data-di-key=\"" + escape(k)).unwrap_or("")
}

///|
priv struct LabelLayouts {
  shapes : Array[LabelLayout]
  edges : Array[LabelLayout]
}

///|
pub fn drawing_svg(
  drawing : Drawing,
  shape_keys? : Array[String],
  edge_keys? : Array[String],
) -> String {
  emit_drawing(
    drawing,
    {
      shapes: shape_labels(drawing.shapes),
      edges: drawing.edges.map(edge_label),
    },
    shape_keys?,
    edge_keys?,
  )
}

///|
fn emit_drawing(
  drawing : Drawing,
  labels : LabelLayouts,
  shape_keys? : Array[String],
  edge_keys? : Array[String],
) -> String {
  let out = StringBuilder()
  let b = drawing.viewport
  out.write_string(
    "<svg xmlns=\"http://www.w3.org/2000/svg\" role=\"img\" aria-label=\"BPMN diagram\" viewBox=\"" +
    [b.x, b.y, b.width, b.height].map(fn(x) { x.to_string() }).join(" ") +
    "\" font-family=\"system-ui, sans-serif\" font-size=\"12\" stroke-linejoin=\"round\">",
  )
  out.write_string(
    (
      #|<defs>
      #|<marker id="sequence-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L10 5 0 10Z" fill="context-stroke"/></marker>
      #|<marker id="open-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse"><path d="M0 0L10 5 0 10Z" fill="white" stroke="context-stroke"/></marker>
      #|<marker id="association-arrow" viewBox="0 0 20 20" refX="11" refY="10" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M1 5L11 10L1 15" fill="none" stroke="context-stroke" stroke-width="1.5"/></marker>
      #|<marker id="source-circle" viewBox="0 0 10 10" refX="4" refY="5" markerWidth="7" markerHeight="7"><circle cx="5" cy="5" r="4" fill="white" stroke="context-stroke"/></marker>
      #|<marker id="default-flow" viewBox="0 0 10 10" refX="0" refY="5" markerWidth="10" markerHeight="10" orient="auto"><path d="M3 9L8 1" stroke="context-stroke"/></marker>
      #|<marker id="conditional-flow" viewBox="0 0 10 10" refX="0" refY="5" markerWidth="10" markerHeight="10" orient="auto"><path d="M0 5L5 1 10 5 5 9Z" fill="white" stroke="context-stroke"/></marker>
      #|</defs>
    ),
  )
  let backdrop = fn(s : Shape) {
    ["pool", "lane", "group", "choreography"].contains(s.kind) || s.expanded
  }
  for i, shape in drawing.shapes {
    if backdrop(shape) {
      svg_shape(
        out,
        shape,
        labels.shapes[i],
        shape_keys.bind(keys => keys.get(i)),
        drawing.shapes,
      )
    }
  }
  for i, edge in drawing.edges {
    svg_edge(out, edge, labels.edges[i], edge_keys.bind(keys => keys.get(i)))
  }
  for i, shape in drawing.shapes {
    if !backdrop(shape) {
      svg_shape(
        out,
        shape,
        labels.shapes[i],
        shape_keys.bind(keys => keys.get(i)),
        drawing.shapes,
      )
    }
  }
  out.write_string("</svg>")
  out.to_string()
}

///|
pub fn render_svg(doc : Document, diagram_id? : String) -> String raise Failure {
  let prepared = draw_detailed(doc, diagram_id?)
  emit_drawing(prepared.drawing, prepared.labels)
}

///|
pub fn render_svg_detailed(
  doc : Document,
  diagram_key? : String,
) -> String raise Failure {
  let prepared = draw_detailed(doc, diagram_key?)
  emit_drawing(
    prepared.drawing,
    prepared.labels,
    shape_keys=prepared.shape_keys,
    edge_keys=prepared.edge_keys,
  )
}
