///|
fn pc_badge_style(kind : String) -> (String, String, String, String) {
  match kind {
    "removed" => ("#b42318", "#fef3f2", "6 4", "Removed")
    "added" => ("#067647", "#ecfdf3", "none", "Added")
    "automated" => ("#155eef", "#eff4ff", "none", "Automated")
    "digitized" => ("#0e7490", "#ecfeff", "none", "Digitized")
    "consolidated" => ("#6938ef", "#f4f3ff", "none", "Consolidated")
    "split" => ("#6938ef", "#f4f3ff", "none", "Split")
    "replaced" => ("#6938ef", "#f4f3ff", "none", "Replaced")
    "transferred" => ("#b54708", "#fffaeb", "none", "Transferred")
    "manualized" => ("#b54708", "#fffaeb", "none", "Manualized")
    "modified" => ("#b54708", "#fffaeb", "none", "Modified")
    _ => ("", "", "none", "")
  }
}

///|
fn pc_compare_node_shape(n : ViewNode, kind : String) -> String {
  let (stroke, fill, dash, _) = pc_badge_style(kind)
  if stroke == "" {
    return bf_shape(n)
  }
  if n.kind == "dataStoreReference" {
    return "<path fill='\{fill}' stroke='\{stroke}' stroke-width='2.4' stroke-dasharray='\{dash}' d='M1 10C1 -3 219 -3 219 10V90C219 103 1 103 1 90ZM1 10C1 23 219 23 219 10'/>"
  }
  if bf_object(n.kind) {
    if n.medium == "paper" {
      return "<path fill='\{fill}' stroke='\{stroke}' stroke-width='2.4' stroke-dasharray='\{dash}' d='M0 0H212V92C150 70 60 114 0 92Z'/>"
    }
    return "<path fill='\{fill}' stroke='\{stroke}' stroke-width='2.4' stroke-dasharray='\{dash}' d='M0 0H200L220 20V100H0ZM200 0V20H220'/>"
  }
  if n.kind.has_suffix("Gateway") {
    return "<path fill='\{fill}' stroke='\{stroke}' stroke-width='2.4' stroke-dasharray='\{dash}' d='M0 50L110 0L220 50L110 100Z'/>"
  }
  let r = if n.kind.has_suffix("Event") { 50 } else { 10 }
  "<rect width='220' height='100' rx='\{r}' stroke='\{stroke}' stroke-width='2.4' stroke-dasharray='\{dash}' fill='\{fill}'/>"
}

///|
fn pc_render_panel(
  s : StringBuilder,
  side : String,
  title : String,
  offset_x : Int32,
  offset_y : Int32,
  panel_w : Int32,
  panel_h : Int32,
  v : BusinessView,
  statuses : Map[String, (String, String)],
) -> Unit {
  let header_bg = if side == "as-is" { "#344054" } else { "#155eef" }
  s.write_string(
    "<g data-compare-panel='\{side}' transform='translate(\{offset_x} \{offset_y})'>",
  )
  s.write_string(
    "<rect width='\{panel_w}' height='36' rx='6' fill='\{header_bg}'/><text x='14' y='23' fill='white' font-size='15' font-weight='bold'>\{@xml.escape(title)}</text>",
  )
  s.write_string("<g transform='translate(0 44)'>")
  for l in v.lanes {
    let bg = if l.system { "#eaf7f5" } else { "white" }
    let head = if l.system { "#14695f" } else { "#daeaf5" }
    let fg = if l.system { "white" } else { "#172e48" }
    let x = l.x
    let label = @xml.escape(l.name)
    s.write_string(
      "<g data-lane='\{@xml.escape(l.id)}' transform='translate(\{x} 0)'><rect width='320' height='\{panel_h}' stroke='#c8dae6' fill='\{bg}'/><rect width='320' height='42' fill='\{head}'/><text x='160' y='26' text-anchor='middle' fill='\{fg}' font-weight='bold'>\{label}</text></g>",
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
    if e.omitted != "" || e.points.length() < 2 {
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
      "<g data-edge='\{@xml.escape(e.id)}'><polyline points='\{pts}' fill='none' stroke='\{stroke}' stroke-width='1.8' stroke-dasharray='\{dash}' marker-end='url(#bf-arrow)'/></g>",
    )
  }
  for n in v.nodes {
    let (corr_id, status_kind) = statuses.get(n.id).unwrap_or(("", ""))
    let (badge_stroke, _, _, badge_label) = pc_badge_style(status_kind)
    let type_label = if n.kind == "subProcess" {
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
    let chars = n.name.to_array()
    let short = if chars.length() > 24 {
      String::from_array(chars[:21]) + "…"
    } else {
      n.name
    }
    let corr_attr = if corr_id != "" {
      " data-correspondence='\{@xml.escape(corr_id)}'"
    } else {
      ""
    }
    let kind_attr = if status_kind != "" {
      " data-compare-kind='\{@xml.escape(status_kind)}'"
    } else {
      ""
    }
    s.write_string(
      "<g data-node='\{@xml.escape(n.id)}' data-compare-side='\{side}'\{kind_attr}\{corr_attr} transform='translate(\{n.x} \{n.y})'><title>\{@xml.escape(n.name)}</title>\{pc_compare_node_shape(n, status_kind)}<text x='110' y='38' text-anchor='middle' font-size='12'>\{@xml.escape(type_label)}</text><text x='110' y='62' text-anchor='middle' font-weight='bold'>\{@xml.escape(short)}</text>",
    )
    if badge_label != "" {
      let pill = if corr_id != "" && status_kind != "removed" && status_kind != "added" {
        corr_id + " " + badge_label
      } else {
        badge_label
      }
      let pill_w = (pill.to_array().length() * 7 + 16).max(62)
      let pill_x = 220 - pill_w - 6
      s.write_string(
        "<rect x='\{pill_x}' y='-11' width='\{pill_w}' height='20' rx='10' fill='\{badge_stroke}'/><text x='\{pill_x + pill_w / 2}' y='3' text-anchor='middle' fill='white' font-size='10' font-weight='bold'>\{@xml.escape(pill)}</text>",
      )
    }
    s.write_string("</g>")
  }
  s.write_string("</g></g>")
}

///|
fn pc_view_options(config : Json) -> Json {
  let opts : Map[String, Json] = { "collapseProcedures": Json::boolean(false), }
  match config {
    Null => ()
    value => opts["config"] = value
  }
  Json::object(opts)
}

///|
pub fn render_comparison_svg(
  as_is : Document,
  to_be : Document,
  options~ : Json = Json::empty_object(),
) -> String {
  let report = compare_processes(as_is, to_be, options~)
  let left_view = format_view(
    as_is,
    options=pc_view_options(@schema.get(options, "asIsConfig")),
  )
  let right_view = format_view(
    to_be,
    options=pc_view_options(@schema.get(options, "toBeConfig")),
  )

  let as_is_status : Map[String, (String, String)] = {}
  let to_be_status : Map[String, (String, String)] = {}
  let mut idx : Int32 = 1
  for c in report.correspondences {
    let cid = "#" + idx.to_string()
    idx += 1
    for id in c.as_is {
      as_is_status[id] = (cid, c.kind)
    }
    for id in c.to_be {
      to_be_status[id] = (cid, c.kind)
    }
  }

  let left_w = left_view.width.max(320)
  let right_w = right_view.width.max(320)
  let panel_h = left_view.height.max(right_view.height).max(200)
  let gap : Int32 = 40
  let pad : Int32 = 16
  let top : Int32 = 60
  let total_w = pad + left_w + gap + right_w + pad
  let total_h = top + 44 + panel_h + pad

  let s = StringBuilder()
  s.write_string(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 \{total_w} \{total_h}' font-family='sans-serif' font-size='14' fill='#172e48'><defs><marker id='bf-arrow' markerWidth='7' markerHeight='7' refX='7' refY='3.5' orient='auto'><path fill='context-stroke' d='M0 0L7 3.5L0 7Z'/></marker></defs><rect width='\{total_w}' height='\{total_h}' fill='#f8fafc'/>",
  )

  // Legend bar
  let legend : Array[(String, String)] = [
    ("#b42318", "Removed"),
    ("#067647", "Added"),
    ("#155eef", "Automated"),
    ("#0e7490", "Digitized"),
    ("#6938ef", "Consolidated / Split"),
    ("#b54708", "Modified / Transferred"),
  ]
  let mut lx : Int32 = pad
  for item in legend {
    let (color, label) = item
    let w = (label.to_array().length() * 7 + 22).max(74)
    s.write_string(
      "<rect x='\{lx}' y='16' width='\{w}' height='24' rx='12' fill='\{color}'/><text x='\{lx + w / 2}' y='32' text-anchor='middle' fill='white' font-size='11' font-weight='bold'>\{@xml.escape(label)}</text>",
    )
    lx += w + 8
  }

  let a = report.metrics.as_is
  let b = report.metrics.to_be
  let left_title = "As-Is · Human \{a.human_tasks} · Auto \{a.automatic_tasks} · Handoffs \{a.lane_handoffs}"
  let right_title = "To-Be · Human \{b.human_tasks} · Auto \{b.automatic_tasks} · Handoffs \{b.lane_handoffs}"

  pc_render_panel(
    s,
    "as-is",
    left_title,
    pad,
    top,
    left_w,
    panel_h,
    left_view,
    as_is_status,
  )
  pc_render_panel(
    s,
    "to-be",
    right_title,
    pad + left_w + gap,
    top,
    right_w,
    panel_h,
    right_view,
    to_be_status,
  )
  s.write_string("</svg>")
  s.to_string()
}
