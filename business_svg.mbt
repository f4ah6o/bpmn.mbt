///|
fn bf_shape(n : ViewNode) -> String {
  if n.kind == "dataStoreReference" {
    return "<path fill='#d8f5ef' stroke='#008577' d='M1 10C1 -3 219 -3 219 10V90C219 103 1 103 1 90ZM1 10C1 23 219 23 219 10'/>"
  }
  if bf_object(n.kind) {
    if n.medium == "paper" {
      let mut paper = ""
      for i in [8, 4, 0] {
        paper += "<path transform='translate(\{i} -\{i})' fill='#fff3de' stroke='#ad5210' d='M0 0H212V92C150 70 60 114 0 92Z'/>"
      }
      return paper
    }
    let fill = if n.medium == "electronic" { "#dfedff" } else { "#eee" }
    return "<path fill='\{fill}' stroke='#4977ac' d='M0 0H200L220 20V100H0ZM200 0V20H220'/>"
  }
  if n.kind.has_suffix("Gateway") {
    return "<path fill='#fff' stroke='#576b84' d='M0 50L110 0L220 50L110 100Z'/>"
  }
  let event = n.kind.has_suffix("Event")
  let r = if event { 50 } else { 10 }
  let color = if event || n.kind == "serviceTask" {
    "#007568"
  } else {
    "#628bb2"
  }
  let fill = if event { "#eefaf7" } else { "white" }
  "<rect width='220' height='100' rx='\{r}' stroke='\{color}' fill='\{fill}'/>"
}

///|
pub fn render_view(
  doc : Document,
  options~ : Json = Json::empty_object(),
) -> String {
  let v = format_view(doc, options~)
  let height = v.height
  let width = v.width + 1
  let s = StringBuilder()
  s.write_string(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='-1 -1 \{width} \{height}' font-family='sans-serif' font-size='14' fill='#172e48'><defs><marker id='bf-arrow' markerWidth='7' markerHeight='7' refX='7' refY='3.5' orient='auto'><path fill='context-stroke' d='M0 0L7 3.5L0 7Z'/></marker></defs>",
  )
  for l in v.lanes {
    let bg = if l.system { "#eaf7f5" } else { "white" }
    let head = if l.system { "#14695f" } else { "#daeaf5" }
    let fg = if l.system { "white" } else { "#172e48" }
    let x = l.x
    let label = @xml.escape(l.name)
    s.write_string(
      "<g data-lane='\{@xml.escape(l.id)}' transform='translate(\{x} 0)'><rect width='320' height='\{height}' stroke='#c8dae6' fill='\{bg}'/><rect width='320' height='42' fill='\{head}'/><text x='160' y='26' text-anchor='middle' fill='\{fg}' font-weight='bold'>\{label}</text></g>",
    )
  }
  let colors : Map[String, String] = Map([])
  for n in v.nodes {
    if bf_object(n.kind) {
      colors[n.id] = if n.medium == "paper" {
        "#ad5210"
      } else if n.medium == "electronic" {
        "#285ab0"
      } else {
        "#637285"
      }
    }
  }
  for e in v.edges {
    if e.omitted != "" {
      continue
    }
    let pts = e.points.map(fn(p) { "\{p[0]},\{p[1]}" }).join(" ")
    let dash = match e.kind {
      "sequenceFlow" => "none"
      "messageFlow" => "10 5"
      _ => "4 4"
    }
    let stroke = colors
      .get(e.source)
      .unwrap_or(colors.get(e.target).unwrap_or("#55728d"))
    s.write_string(
      "<g data-edge='\{@xml.escape(e.id)}'><polyline points='\{pts}' fill='none' stroke='\{stroke}' stroke-width='1.8' stroke-dasharray='\{dash}' marker-end='url(#bf-arrow)'/>",
    )
    let caption = if !e.inherited.is_empty() {
      (e.inherited + (if e.name == "" { [] } else { [e.name] })).join(" · ")
    } else if e.name != "" {
      e.name
    } else if e.caption != "" {
      e.caption
    } else if e.kind == "dataInputAssociation" {
      "Read"
    } else if e.kind == "dataOutputAssociation" {
      "Write"
    } else {
      ""
    }
    if caption != "" {
      // Prefer the long horizontal run over a short vertical port stub.
      let x = e.anchor[0]
      let y = e.anchor[1]
      let span = e.anchor[2]
      let offset = if span == 0 { 8 } else { 0 }
      let anchor = if span == 0 { "start" } else { "middle" }
      s.write_string(
        "<text x='\{x+offset}' y='\{y-5}' text-anchor='\{anchor}' font-size='11'>\{@xml.escape(caption)}</text>",
      )
    }
    s.write_string("</g>")
  }
  for n in v.nodes {
    let group = n.members.length() > 1
    let label = if n.label != "" {
      n.label
    } else if group {
      "Subprocess · \{n.members.length()} steps"
    } else if n.kind == "subProcess" {
      "Subprocess · \{n.steps.length()} steps"
    } else if n.kind == "dataStoreReference" {
      "Data Store"
    } else if n.kind == "serviceTask" {
      "⚙ Service Task"
    } else if n.medium != "" {
      n.medium
    } else {
      match n.kind {
        "task" => "Task"
        "manualTask" => "Manual Task"
        "userTask" => "User Task"
        "sendTask" => "Send Task"
        "receiveTask" => "Receive Task"
        "startEvent" => "Start Event"
        "endEvent" => "End Event"
        "dataObject" | "dataObjectReference" => "Data Object"
        _ => n.kind
      }
    }
    let title = if group {
      n.members
      .map(fn(id) {
        doc
        .lookup(id)
        .map(fn(e) { e.node.get("name").unwrap_or(id) })
        .unwrap_or(id)
      })
      .join(" – ")
    } else {
      n.name
    }
    let chars = title.to_array()
    let short = if chars.length() > 24 {
      String::from_array(chars[:21]) + "…"
    } else {
      title
    }
    if n.lines.is_empty() {
      s.write_string(
        "<g data-node='\{@xml.escape(n.id)}' transform='translate(\{n.x} \{n.y})'><title>\{@xml.escape(title)}</title>\{bf_shape(n)}<text x='110' y='36' text-anchor='middle' font-size='12'>\{@xml.escape(label)}</text><text x='110' y='59' text-anchor='middle' font-weight='bold'>\{@xml.escape(short)}</text>",
      )
    } else {
      let size = bf_size(options)
      let scale = n.height.to_double() / 100.0
      s.write_string(
        "<g data-node='\{@xml.escape(n.id)}' transform='translate(\{n.x} \{n.y})'><title>\{@xml.escape(title)}</title><g transform='scale(1 \{scale})'>\{bf_shape(n)}</g><text x='110' y='21' text-anchor='middle' font-size='12'>\{@xml.escape(label)}</text>",
      )
      for i, line in n.lines {
        let y = 30 + size + i * (size + 5)
        s.write_string(
          "<text x='110' y='\{y}' text-anchor='middle' font-size='\{size}' font-weight='bold'>\{@xml.escape(line)}</text>",
        )
      }
    }
    if !group && n.icon != "" {
      let custom = @schema.get(@schema.get(options, "icons"), n.icon)
      let path = @schema.string(@schema.get(custom, "path"))
      let color = @schema.string(@schema.get(custom, "color"))
      let ink = if color.to_array().length() == 7 &&
        color.has_prefix("#") &&
        color.to_array()[1:]
        .iter()
        .all(fn(c) {
          ('0' <= c && c <= '9') ||
          ('A' <= c && c <= 'F') ||
          ('a' <= c && c <= 'f')
        }) {
        color
      } else {
        "#315779"
      }
      let d = if path != "" { path } else { bf_icon(n.icon) }
      if d != "" {
        s.write_string(
          "<path data-icon='\{@xml.escape(n.icon)}' transform='translate(27 23) scale(.75)' d='\{@xml.escape(d)}' fill='none' stroke='\{ink}' stroke-width='2' stroke-linejoin='round'/>",
        )
      }
    }
    if group || n.kind == "subProcess" {
      if !n.lines.is_empty() {
        s.write_string("<g data-procedure='true' cursor='pointer'>")
      }
      s.write_string(
        "<rect x='99' y='\{n.height - 26}' width='22' height='22' rx='4' fill='white' stroke='#628bb2'/><text x='110' y='\{n.height - 10}' text-anchor='middle'>+</text>",
      )
      if !n.lines.is_empty() {
        s.write_string("</g>")
      }
    }
    s.write_string("</g>")
  }
  s.write_string("</svg>")
  s.to_string()
}

///|
fn bf_icon(key : String) -> String {
  match key {
    "application" | "browser" => "M2 3H22V21H2ZM2 8H22M5 5H7"
    "database" =>
      "M3 5C3 1 21 1 21 5V19C21 23 3 23 3 19ZM3 5C3 10 21 10 21 5M3 12C3 17 21 17 21 12"
    "mail" => "M2 4H22V20H2ZM2 5L12 13L22 5"
    "share" =>
      "M6 11L17 5M6 13L17 19M2 10H6V14H2ZM17 3H21V7H17ZM17 17H21V21H17Z"
    "printer" => "M6 8V2H18V8M6 17H2V8H22V17H18M6 13H18V22H6Z"
    "scanner" => "M2 14H22V21H2ZM2 10L20 3M6 17H11"
    "keyboard" => "M1 5H23V19H1ZM4 9H6M8 9H10M12 9H14M16 9H19M6 15H18"
    "handover" => "M2 8H21L16 3M22 16H3L8 21"
    "archive" => "M2 3H22V8H2ZM4 8V21H20V8M9 12H15"
    "document" => "M4 2H15L20 7V22H4ZM15 2V8H20M7 12H17M7 16H15"
    "spreadsheet" => "M3 3H21V21H3ZM3 9H21M3 15H21M10 3V21"
    "approval" => "M3 12L10 19L21 5"
    "signature" => "M3 17L16 4L20 8L7 21H3ZM11 21H22"
    "automation" => "M14 2L4 14H11L10 22L20 10H13Z"
    _ => ""
  }
}
