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
    let caption = if e.name != "" {
      e.name
    } else if e.kind == "dataInputAssociation" {
      "Read"
    } else if e.kind == "dataOutputAssociation" {
      "Write"
    } else {
      ""
    }
    if caption != "" {
      // Prefer the long horizontal run over a short vertical port stub.
      let mut segment = 1
      let mut span = 0
      for i in 1..<e.points.length() {
        let dx = (e.points[i][0] - e.points[i - 1][0]).abs()
        if dx > span {
          span = dx
          segment = i
        }
      }
      let a = e.points[segment - 1]
      let b = e.points[segment]
      let x = (a[0] + b[0]) / 2
      let y = (a[1] + b[1]) / 2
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
    let label = if group {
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
    s.write_string(
      "<g data-node='\{@xml.escape(n.id)}' transform='translate(\{n.x} \{n.y})'><title>\{@xml.escape(title)}</title>\{bf_shape(n)}<text x='110' y='36' text-anchor='middle' font-size='12'>\{@xml.escape(label)}</text><text x='110' y='59' text-anchor='middle' font-weight='bold'>\{@xml.escape(short)}</text>",
    )
    if group || n.kind == "subProcess" {
      s.write_string(
        "<rect x='99' y='74' width='22' height='22' rx='4' fill='white' stroke='#628bb2'/><text x='110' y='90' text-anchor='middle'>+</text>",
      )
    }
    s.write_string("</g>")
  }
  s.write_string("</svg>")
  s.to_string()
}
