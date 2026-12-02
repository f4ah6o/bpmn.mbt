///|
#derive(ToJson)
pub struct Shape {
  id : String
  kind : String
  label : String
  bounds : Bounds
  label_bounds : Bounds?
  expanded : Bool
  horizontal : Bool
  marked : Bool
  symbol : String
  fill : String
  stroke : String
}

///|
#derive(ToJson)
pub struct Edge {
  id : String
  kind : String
  label : String
  points : Array[Point]
  label_bounds : Bounds?
  marker : String
}

///|
#derive(ToJson)
pub struct Drawing {
  diagram_id : String?
  shapes : Array[Shape]
  edges : Array[Edge]
  viewport : Bounds
  diagnostics : Array[Diagnostic]
}

///|
fn label_bounds(di_entry : @tree.Element) -> Bounds? {
  own_child(di_entry, @model.bpmndi, "BPMNLabel").bind(fn(label) {
    own_child(label, @model.dc, "Bounds").bind(read_bounds)
  })
}

///|
fn waypoint(node : @tree.Element) -> Point? {
  if node.uri == @model.di &&
    node.name_part == "waypoint" &&
    number(node, "x") is Some(x) &&
    number(node, "y") is Some(y) {
    Some({ x, y, })
  } else {
    None
  }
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
    match @schema.name_part(entry.kind) {
      "Participant" => "pool"
      "Lane" => "lane"
      "TextAnnotation" => "annotation"
      "Group" => "group"
      "DataObjectReference" | "DataObject" | "DataInput" | "DataOutput" =>
        "data"
      "DataStoreReference" => "store"
      _ => "unsupported"
    }
  }
}

///|
fn edge_marker(doc : Document, entry : @model.Entry) -> String {
  if kind(entry, "SequenceFlow") {
    let source = doc.lookup(node_ref(doc, entry, "sourceRef"))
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
  } else if kind(entry, "Association") {
    attr(entry, "associationDirection")
  } else {
    ""
  }
}

///|
fn drawing_viewport(shapes : Array[Shape], edges : Array[Edge]) -> Bounds {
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
pub fn draw(doc : Document, diagram_id? : String) -> Drawing raise Failure {
  let (active, diagnostics) = if diagrams(doc).is_empty() {
    layout(doc)
  } else {
    (doc, [])
  }
  let chosen = diagrams(active)
    .iter()
    .find_first(fn(e) { diagram_id is None || e.id() == diagram_id })
  if diagram_id is Some(requested) && chosen is None {
    raise fail("unknown-diagram", "Unknown BPMN diagram", id=requested)
  }
  let shapes = []
  let edges = []
  if chosen is Some(diagram) {
    let plane = active
      .children(diagram)
      .iter()
      .find_first(fn(e) { e.kind == "bpmndi:BPMNPlane" })
    if plane is Some(plane) {
      for element in active.children(plane) {
        let target = active.resolve(element, attr(element, "bpmnElement"))
        guard target is Some(target) else {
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
          let notation = shape_kind(active, target)
          if notation == "unsupported" {
            diagnostics.push(
              target.located(
                "render-unsupported",
                "Unsupported BPMN shape " + target.kind,
              ),
            )
          }
          let event = event_defs(active, target)
            .get(0)
            .map(fn(e) { @schema.name_part(e.kind) })
            .unwrap_or("")
          let symbol = if event == "" {
            @schema.name_part(target.kind)
          } else {
            event
          }
          shapes.push({
            id: id(target),
            kind: notation,
            label,
            bounds,
            label_bounds,
            expanded: is_true(active, element, "isExpanded"),
            horizontal: is_true(active, element, "isHorizontal"),
            marked: is_true(active, element, "isMarkerVisible"),
            symbol,
            fill: color(element.node, ["fill", "background-color"]),
            stroke: color(element.node, ["stroke", "border-color"]),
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
          } else {
            "association"
          }
          edges.push({
            id: id(target),
            kind: notation,
            label,
            points,
            label_bounds,
            marker: edge_marker(active, target),
          })
        }
      }
    } else {
      diagnostics.push(
        diagram.located("render-missing-plane", "Diagram has no plane"),
      )
    }
  }
  {
    diagram_id: chosen.bind(fn(d) { d.id() }),
    viewport: drawing_viewport(shapes, edges),
    shapes,
    edges,
    diagnostics,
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
fn svg_text(
  out : StringBuilder,
  text : String,
  x : Double,
  y : Double,
  limit : Int32,
  anchor~ : String = "middle",
) -> Unit {
  if text == "" {
    return
  }
  let lines = []
  for paragraph in text.split("\n") {
    let mut line = ""
    for word in paragraph.split(" ") {
      let word = word.to_owned()
      if !line.is_empty() && line.length() + word.length() > limit {
        lines.push(line)
        line = word
      } else {
        line = if line.is_empty() { word } else { line + " " + word }
      }
    }
    lines.push(line)
  }
  out.write_string(
    "<text x=\"" +
    x.to_string() +
    "\" y=\"" +
    y.to_string() +
    "\" text-anchor=\"" +
    anchor +
    "\" fill=\"#17283a\" stroke=\"none\">",
  )
  for i, line in lines {
    out.write_string(
      "<tspan x=\"" +
      x.to_string() +
      "\" dy=\"" +
      (if i == 0 { "0" } else { "15" }) +
      "\">" +
      escape(line) +
      "</tspan>",
    )
  }
  out.write_string("</text>")
}

///|
fn svg_symbol(
  out : StringBuilder,
  shape : Shape,
  x : Double,
  y : Double,
) -> Unit {
  let symbol = match shape.symbol {
    "ParallelGateway" => "<path d=\"M-10 0H10M0-10V10\" stroke-width=\"3\"/>"
    "ExclusiveGateway" if shape.marked =>
      "<path d=\"M-7-7L7 7M7-7L-7 7\" stroke-width=\"3\"/>"
    "InclusiveGateway" => "<circle r=\"9\" stroke-width=\"2\"/>"
    "ComplexGateway" =>
      "<path d=\"M-9 0H9M0-9V9M-6-6L6 6M6-6L-6 6\" stroke-width=\"2\"/>"
    "EventBasedGateway" =>
      "<circle r=\"14\"/><circle r=\"11\"/><path d=\"M0-7L7-2 4 6H-4L-7-2Z\"/>"
    "MessageEventDefinition" | "SendTask" | "ReceiveTask" =>
      "<path d=\"M-9-5H9V6H-9ZM-9-5L0 1 9-5\"/>"
    "TimerEventDefinition" => "<circle r=\"8\"/><path d=\"M0-6V0L4 3\"/>"
    "SignalEventDefinition" => "<path d=\"M0-8L8 7H-8Z\"/>"
    "ErrorEventDefinition" => "<path d=\"M-8 5L-1-7 1 3 8-5 2 8-1-2Z\"/>"
    "EscalationEventDefinition" => "<path d=\"M0-8L8 7 0 2-8 7Z\"/>"
    "CancelEventDefinition" =>
      "<path d=\"M-6-6L6 6M6-6L-6 6\" stroke-width=\"3\"/>"
    "CompensateEventDefinition" => "<path d=\"M-8 0L0-6V6ZM0 0L8-6V6Z\"/>"
    "ConditionalEventDefinition" =>
      "<path d=\"M-5-8H5V8H-5ZM-3-4H3M-3 0H3M-3 4H3\"/>"
    "TerminateEventDefinition" => "<circle r=\"9\" fill=\"currentColor\"/>"
    "LinkEventDefinition" => "<path d=\"M-8-3H1V-7L8 0 1 7V3H-8Z\"/>"
    "UserTask" =>
      "<circle cy=\"-5\" r=\"3\"/><path d=\"M-6 7V4a6 6 0 0 1 12 0v3ZM-3 4v3m6-3v3\"/>"
    "ServiceTask" =>
      "<path d=\"M-2-8H2L3-5 6-6 8-2 6 0 8 2 6 6 3 5 2 8H-2L-3 5-6 6-8 2-6 0-8-2-6-6-3-5Z\"/><circle r=\"2.5\"/>"
    "ScriptTask" | "BusinessRuleTask" =>
      "<path d=\"M-6-7H6V7H-6ZM-3-3H3M-3 0H3M-3 3H3\"/>"
    "ManualTask" =>
      "<path d=\"M-7 1L-4 3V-5Q-1-9 0-4V-1L2-4 4-2 6-2 7 1 4 7H-3Z\"/>"
    _ => ""
  }
  if symbol != "" {
    out.write_string(
      "<g transform=\"translate(" +
      x.to_string() +
      " " +
      y.to_string() +
      ")\" fill=\"none\">" +
      symbol +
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
fn svg_shape(out : StringBuilder, shape : Shape) -> Unit {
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
      ellipse(b.width / 2.0, b.height / 2.0, " stroke-width=\"" + outer + "\"")
      if shape.kind == "intermediate" || shape.kind == "boundary" {
        ellipse(
          @cmp.maximum(1.0, b.width / 2.0 - 4.0),
          @cmp.maximum(1.0, b.height / 2.0 - 4.0),
          " fill=\"none\"",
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
    "activity" | "subprocess" => {
      svg_rect(
        out,
        b,
        " rx=\"8\"" +
        (if shape.symbol == "CallActivity" {
          " stroke-width=\"3\""
        } else {
          ""
        }),
      )
      svg_symbol(out, shape, b.x + 16.0, b.y + 16.0)
      if shape.kind == "subprocess" && !shape.expanded {
        out.write_string(
          "<g transform=\"translate(" +
          cx.to_string() +
          " " +
          (b.y + b.height - 12.0).to_string() +
          ")\" fill=\"none\"><rect x=\"-6\" y=\"-6\" width=\"12\" height=\"12\"/><path d=\"M-4 0H4M0-4V4\"/></g>",
        )
      }
    }
    "pool" | "lane" => {
      svg_rect(out, b, "")
      let points = if shape.horizontal {
        "M" + (b.x + 28.0).to_string() + "," + y + "v" + h
      } else {
        "M" + x + "," + (b.y + 28.0).to_string() + "h" + w
      }
      out.write_string("<path d=\"" + points + "\" fill=\"none\"/>")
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
    }
    _ => svg_rect(out, b, " stroke-dasharray=\"4 4\"")
  }
  match shape.label_bounds {
    Some(label) =>
      svg_text(
        out,
        shape.label,
        label.x + label.width / 2.0,
        label.y + 13.0,
        @cmp.maximum(8, (label.width / 7.0).to_int()),
      )
    None =>
      if [
          "start", "end", "intermediate", "gateway", "boundary", "data", "store",
        ].contains(shape.kind) {
        svg_text(out, shape.label, cx, b.y + b.height + 17.0, 21)
      } else if (shape.kind == "pool" || shape.kind == "lane") &&
        shape.horizontal {
        out.write_string(
          "<g transform=\"translate(" +
          (b.x + 17.0).to_string() +
          " " +
          cy.to_string() +
          ") rotate(-90)\">",
        )
        svg_text(
          out,
          shape.label,
          0.0,
          0.0,
          @cmp.maximum(10, (b.height / 8.0).to_int()),
        )
        out.write_string("</g>")
      } else if shape.kind == "annotation" {
        svg_text(out, shape.label, b.x + 8.0, b.y + 15.0, 25, anchor="start")
      } else {
        let baseline = if shape.expanded ||
          shape.kind == "pool" ||
          shape.kind == "lane" {
          b.y + 21.0
        } else {
          cy + 4.0
        }
        svg_text(
          out,
          shape.label,
          cx,
          baseline,
          @cmp.maximum(8, (b.width / 8.0).to_int()),
        )
      }
  }
  out.write_string("</g>")
}

///|
fn svg_edge(out : StringBuilder, edge : Edge) -> Unit {
  let points = edge.points.map(svg_position).join(" ")
  let attrs = match edge.kind {
    "message" =>
      " stroke-dasharray=\"8 5\" marker-start=\"url(#source-circle)\" marker-end=\"url(#open-arrow)\""
    "association" =>
      " stroke-dasharray=\"2 5\"" +
      (if ["One", "Both"].contains(edge.marker) {
        " marker-end=\"url(#open-arrow)\""
      } else {
        ""
      }) +
      (if edge.marker == "Both" {
        " marker-start=\"url(#open-arrow)\""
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
    "<g data-element=\"" + escape(edge.id) + "\" data-kind=\"edge\">",
  )
  out.write_string(
    "<polyline points=\"" +
    points +
    "\" fill=\"none\" stroke=\"#344c63\" stroke-width=\"1.6\"" +
    attrs +
    "/>",
  )
  if edge.label_bounds is Some(label) {
    svg_text(out, edge.label, label.x + label.width / 2.0, label.y + 13.0, 26)
  } else {
    let midpoint = edge.points[edge.points.length() / 2]
    svg_text(out, edge.label, midpoint.x, midpoint.y - 8.0, 24)
  }
  out.write_string("</g>")
}

///|
pub fn drawing_svg(drawing : Drawing) -> String {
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
      #|<marker id="sequence-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0L10 5 0 10Z" fill="#344c63"/></marker>
      #|<marker id="open-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto-start-reverse"><path d="M0 0L10 5 0 10Z" fill="white" stroke="#344c63"/></marker>
      #|<marker id="source-circle" viewBox="0 0 10 10" refX="4" refY="5" markerWidth="7" markerHeight="7"><circle cx="5" cy="5" r="4" fill="white" stroke="#344c63"/></marker>
      #|<marker id="default-flow" viewBox="0 0 10 10" refX="0" refY="5" markerWidth="10" markerHeight="10" orient="auto"><path d="M3 9L8 1" stroke="#344c63"/></marker>
      #|<marker id="conditional-flow" viewBox="0 0 10 10" refX="0" refY="5" markerWidth="10" markerHeight="10" orient="auto"><path d="M0 5L5 1 10 5 5 9Z" fill="white" stroke="#344c63"/></marker>
      #|</defs>
    ),
  )
  let backdrop = fn(s : Shape) {
    s.kind == "pool" || s.kind == "lane" || s.kind == "group" || s.expanded
  }
  for shape in drawing.shapes {
    if backdrop(shape) {
      svg_shape(out, shape)
    }
  }
  for edge in drawing.edges {
    svg_edge(out, edge)
  }
  for shape in drawing.shapes {
    if !backdrop(shape) {
      svg_shape(out, shape)
    }
  }
  out.write_string("</svg>")
  out.to_string()
}

///|
pub fn render_svg(doc : Document, diagram_id? : String) -> String raise Failure {
  drawing_svg(draw(doc, diagram_id?))
}
