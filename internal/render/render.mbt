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
  } else if is_a(doc, entry, "DataAssociation") {
    "One"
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
fn activity_markers(doc : Document, e : @model.Entry) -> Array[String] {
  let marks = []
  if is_true(doc, e, "isCollection") ||
    doc
    .resolve(e, attr(e, "dataObjectRef"))
    .map(fn(d) { is_true(doc, d, "isCollection") })
    .unwrap_or(false) ||
    own_child(e.node, @model.bpmn, "participantMultiplicity") is Some(_) {
    marks.push("parallel")
  }
  if kind(e, "SubConversation") {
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
          let defs = event_defs(active, target)
          let symbol = if defs.length() > 1 {
            if is_true(active, target, "parallelMultiple") {
              "ParallelMultiple"
            } else {
              "Multiple"
            }
          } else if kind(target, "EventBasedGateway") &&
            attr(target, "eventGatewayType") == "Parallel" {
            "ParallelEventGateway"
          } else if kind(target, "EventBasedGateway") &&
            is_true(active, target, "instantiate") {
            "InstantiatingEventGateway"
          } else if kind(target, "ReceiveTask") &&
            is_true(active, target, "instantiate") {
            "InstantiatingReceiveTask"
          } else if defs.get(0) is Some(definition) {
            @schema.name_part(definition.kind)
          } else {
            @schema.name_part(target.kind)
          }
          shape_keys.push(item.key)
          shapes.push({
            id: id(target),
            kind: notation,
            label,
            bounds,
            label_bounds,
            expanded: is_true(active, element, "isExpanded"),
            horizontal: element.node.get("isHorizontal") is None ||
            is_true(active, element, "isHorizontal"),
            marked: is_true(active, element, "isMarkerVisible"),
            pool_with_process: kind(target, "Participant") &&
            node_ref(active, target, "processRef") != "",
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
              !is_true(active, target, "cancelActivity")
            ) ||
            (
              kind(target, "StartEvent") &&
              !is_true(active, target, "isInterrupting")
            ) ||
            is_true(active, target, "triggeredByEvent"),
            markers: activity_markers(active, target),
            label_style: label_style(active, element),
            symbol,
            fill: {
              let paint = color(element.node, ["fill", "background-color"])
              if paint == "" && band.has_suffix("non_initiating") {
                "#d0d0d0"
              } else {
                paint
              }
            },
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
            stroke: color(element.node, ["stroke", "border-color"]),
            label_style: label_style(active, element),
            marker: if kind(target, "MessageFlow") &&
              active.resolve(target, attr(target, "messageRef")) is Some(_) {
              element.node.get("messageVisibleKind").unwrap_or("initiating")
            } else {
              edge_marker(active, target)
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
  {
    drawing: {
      diagram_id: chosen.bind(fn(d) { d.diagram.id() }),
      viewport: drawing_viewport(shapes, edges),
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
fn japanese_label_char(ch : Char) -> Bool {
  let code = ch.to_int()
  (0x2e80 <= code && code <= 0x9fff) ||
  (0xf900 <= code && code <= 0xfaff) ||
  (0xff01 <= code && code <= 0xffef) ||
  (0x20000 <= code && code <= 0x323af)
}

///|
fn label_combining_mark(ch : Char) -> Bool {
  let code = ch.to_int()
  (0x0300 <= code && code <= 0x036f) ||
  (0x1ab0 <= code && code <= 0x1aff) ||
  (0x1dc0 <= code && code <= 0x1dff) ||
  (0x20d0 <= code && code <= 0x20ff) ||
  (0xfe20 <= code && code <= 0xfe2f) ||
  (0xfe00 <= code && code <= 0xfe0f) ||
  (0xe0100 <= code && code <= 0xe01ef) ||
  ch == '゙' ||
  ch == '゚' ||
  ch == 'ﾞ' ||
  ch == 'ﾟ'
}

///|
fn label_char_width(ch : Char) -> Double {
  // Estimate advances in em without depending on a browser or installed fonts.
  if label_combining_mark(ch) {
    0.0
  } else if ch.is_whitespace() && ch != '　' {
    0.33
  } else if japanese_label_char(ch) || ch.to_int() >= 0x1f000 {
    1.0
  } else if "ilI.,:;!|'".contains(ch.to_string()) {
    0.3
  } else if "MW@%".contains(ch.to_string()) {
    0.9
  } else {
    0.6
  }
}

///|
fn can_break_label(left : Char, right : Char) -> Bool {
  !right.is_whitespace() &&
  !label_combining_mark(right) &&
  !"([{（［｛「『【〈《〔〖〘〚“‘".contains(left.to_string()) &&
  !")]}）］｝」』】〉》〕〗〙〛”’、。，．！？：；・…‥ー〜～々ゝゞヽヾぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ,.!?:;".contains(
    right.to_string(),
  ) &&
  (
    left.is_whitespace() ||
    japanese_label_char(left) ||
    japanese_label_char(right)
  )
}

///|
fn label_lines(text : String, width_em : Double) -> Array[String] {
  let lines = []
  for
    paragraph in text
    .replace_all(old="\r\n", new="\n")
    .replace_all(old="\r", new="\n")
    .split("\n") {
    let chars = paragraph.to_owned().to_array()
    let mut line_start = 0
    let mut run_start = 0
    let mut line_width = 0.0
    let mut run_width = 0.0
    let mut trailing_space = 0.0
    let mut previous = ' '
    for i = 0; i <= chars.length(); i = i + 1 {
      if i == chars.length() || (i > 0 && can_break_label(previous, chars[i])) {
        if line_start < run_start &&
          line_width + run_width - trailing_space > width_em {
          lines.push(
            String::from_array(chars[line_start:run_start]).trim().to_owned(),
          )
          line_start = run_start
          line_width = 0.0
        }
        line_width += run_width
        run_start = i
        run_width = 0.0
        trailing_space = 0.0
      }
      if i < chars.length() {
        let ch = chars[i]
        let advance = label_char_width(ch)
        run_width += advance
        trailing_space = if ch.is_whitespace() {
          trailing_space + advance
        } else {
          0.0
        }
        if !label_combining_mark(ch) {
          previous = ch
        }
      }
    }
    lines.push(String::from_array(chars[line_start:]).trim().to_owned())
  }
  lines
}

///|
fn svg_text(
  out : StringBuilder,
  text : String,
  x : Double,
  y : Double,
  width : Double,
  style : LabelStyle,
  anchor~ : String = "middle",
  center_lines~ : Bool = false,
) -> Unit {
  if text == "" {
    return
  }
  let paint = if style.color == "" { "#17283a" } else { style.color }
  let attrs = StringBuilder()
  if style.family != "" {
    attrs.write_string(" font-family=\"" + escape(style.family) + "\"")
  }
  let size = label_font_size(style)
  let lines = label_lines(text, width / size)
  let line_height = size * 1.25
  let baseline = if center_lines {
    y - (lines.length() - 1).to_double() * line_height / 2.0
  } else {
    y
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
  for i, line in lines {
    out.write_string(
      "<tspan x=\"" +
      x.to_string() +
      "\" y=\"" +
      (baseline + i.to_double() * line_height).to_string() +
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
    "BusinessRuleTask" => "<path d=\"M-8-6H8V7H-8ZM-8-2H8M-3-2V7\"/>"
    "ScriptTask" => "<path d=\"M-6-7H6V7H-6ZM-3-3H3M-3 0H3M-3 3H3\"/>"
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
      ")\" fill=\"" +
      (if shape.throwing { "currentColor" } else { "none" }) +
      "\">" +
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
fn svg_shape(out : StringBuilder, shape : Shape, key : String?) -> Unit {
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
    "participant-band" => {
      svg_rect(out, b, "")
      if shape.band_message != "" {
        let top = shape.band_message.has_prefix("top")
        let edge_y = if top { b.y } else { b.y + b.height }
        let offset = if top { -20.0 } else { 20.0 }
        let filled = shape.band_message.has_suffix("non_initiating")
        out.write_string(
          "<g transform=\"translate(" +
          cx.to_string() +
          " " +
          edge_y.to_string() +
          ")\"><path d=\"M0 0V" +
          offset.to_string() +
          "\" stroke-dasharray=\"3 3\"/><g transform=\"translate(0 " +
          offset.to_string() +
          ")\"><path d=\"M-9-6H9V6H-9Z\" fill=\"" +
          (if filled { "currentColor" } else { "white" }) +
          "\"/><path d=\"M-9-6L0 1 9-6\" fill=\"none\" stroke=\"" +
          (if filled { "white" } else { "currentColor" }) +
          "\"/></g></g>",
        )
      }
    }
    "activity" | "subprocess" | "choreography" => {
      svg_rect(
        out,
        b,
        " rx=\"8\"" +
        (if shape.dashed { " stroke-dasharray=\"5 3\"" } else { "" }) +
        (if ["CallActivity", "CallChoreography"].contains(shape.symbol) {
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
      let points = if shape.horizontal {
        "M" + (b.x + 28.0).to_string() + "," + y + "v" + h
      } else {
        "M" + x + "," + (b.y + 28.0).to_string() + "h" + w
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
    }
    _ => svg_rect(out, b, " stroke-dasharray=\"4 4\"")
  }
  let marks = shape.markers.copy()
  if (shape.kind == "subprocess" || shape.symbol == "SubChoreography") &&
    !shape.expanded {
    marks.push("collapsed")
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
      (b.y + b.height - 10.0).to_string() +
      ")\" fill=\"none\" d=\"" +
      path +
      "\"/>",
    )
  }
  match shape.label_bounds {
    Some(label) =>
      svg_text(
        out,
        shape.label,
        label.x + label.width / 2.0,
        label.y + label_font_size(shape.label_style) + 1.0,
        label.width,
        shape.label_style,
      )
    None =>
      if [
          "start", "end", "intermediate", "gateway", "boundary", "data", "store",
        ].contains(shape.kind) {
        svg_text(
          out,
          shape.label,
          cx,
          b.y + b.height + 17.0,
          @cmp.maximum(b.width, 120.0),
          shape.label_style,
        )
      } else if (
          (shape.pool_with_process || shape.kind == "lane") && shape.horizontal
        ) ||
        (shape.kind == "pool" && !shape.pool_with_process && !shape.horizontal) {
        out.write_string(
          "<g transform=\"translate(" +
          (if shape.kind == "pool" && !shape.pool_with_process {
            cx
          } else {
            b.x + 17.0
          }).to_string() +
          " " +
          cy.to_string() +
          ") rotate(-90)\">",
        )
        svg_text(out, shape.label, 0.0, 0.0, b.height - 16.0, shape.label_style)
        out.write_string("</g>")
      } else if shape.kind == "annotation" {
        svg_text(
          out,
          shape.label,
          b.x + 8.0,
          b.y + label_font_size(shape.label_style) + 3.0,
          b.width - 16.0,
          shape.label_style,
          anchor="start",
        )
      } else {
        let center_lines = !(shape.expanded ||
          shape.pool_with_process ||
          shape.kind == "lane")
        let baseline = if center_lines {
          cy + label_font_size(shape.label_style) / 3.0
        } else {
          b.y + 21.0
        }
        svg_text(
          out,
          shape.label,
          cx,
          baseline,
          b.width - 16.0,
          shape.label_style,
          center_lines~,
        )
      }
  }
  out.write_string("</g>")
}

///|
fn svg_edge(out : StringBuilder, edge : Edge, key : String?) -> Unit {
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
  if edge.kind == "message" && edge.marker != "" {
    let i = edge.points.length() / 2
    let center : Point = {
      x: (edge.points[i].x + edge.points[i - 1].x) / 2.0,
      y: (edge.points[i].y + edge.points[i - 1].y) / 2.0,
    }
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
  if edge.label_bounds is Some(label) {
    svg_text(
      out,
      edge.label,
      label.x + label.width / 2.0,
      label.y + label_font_size(edge.label_style) + 1.0,
      label.width,
      edge.label_style,
    )
  } else {
    let midpoint = edge.points[edge.points.length() / 2]
    svg_text(
      out,
      edge.label,
      midpoint.x,
      midpoint.y - 8.0,
      144.0,
      edge.label_style,
    )
  }
  out.write_string("</g>")
}

///|
fn di_key_attribute(key : String?) -> String {
  key.map(k => "\" data-di-key=\"" + escape(k)).unwrap_or("")
}

///|
pub fn drawing_svg(
  drawing : Drawing,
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
      svg_shape(out, shape, shape_keys.bind(keys => keys.get(i)))
    }
  }
  for i, edge in drawing.edges {
    svg_edge(out, edge, edge_keys.bind(keys => keys.get(i)))
  }
  for i, shape in drawing.shapes {
    if !backdrop(shape) {
      svg_shape(out, shape, shape_keys.bind(keys => keys.get(i)))
    }
  }
  out.write_string("</svg>")
  out.to_string()
}

///|
pub fn render_svg(doc : Document, diagram_id? : String) -> String raise Failure {
  drawing_svg(draw(doc, diagram_id?))
}
