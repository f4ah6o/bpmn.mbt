///|
fn xml_escape(s : String) -> String {
  let out = StringBuilder()
  for c in s {
    match c {
      '&' => out.write_string("&amp;")
      '<' => out.write_string("&lt;")
      '>' => out.write_string("&gt;")
      '"' => out.write_string("&quot;")
      '\'' => out.write_string("&#39;")
      _ => out.write_char(c)
    }
  }
  out.to_string()
}

///|
fn fmt_num(v : Double) -> String {
  let rounded = (v * 10.0).round() / 10.0
  rounded.to_string()
}

///|
fn points_attr(pts : Array[Point]) -> String {
  pts.map(fn(p) { fmt_num(p.x) + "," + fmt_num(p.y) }).join(" ")
}

///|
fn path_d_from_points(pts : Array[Point]) -> String {
  if pts.length() == 0 {
    return ""
  }
  let out = StringBuilder()
  out.write_string("M" + fmt_num(pts[0].x) + " " + fmt_num(pts[0].y))
  for i in 1..<pts.length() {
    out.write_string(" L" + fmt_num(pts[i].x) + " " + fmt_num(pts[i].y))
  }
  out.to_string()
}

///|
fn wrap_svg_label(label : String, max_width_px : Double) -> Array[String] {
  let trimmed = label.trim(chars=" \t\r\n").to_owned()
  if trimmed == "" {
    return []
  }
  let max_units = @cmp.maximum(8, (max_width_px / 7.0).to_int())
  let lines : Array[String] = []
  for para in trimmed.split("\n") {
    let p = para.to_owned()
    let mut cur = StringBuilder()
    let mut cur_w = 0
    for ch in p {
      let cw = if ch.to_int() > 255 { 2 } else { 1 }
      if cur_w + cw > max_units && cur_w > 0 {
        lines.push(cur.to_string())
        cur = StringBuilder()
        cur_w = 0
      }
      cur.write_char(ch)
      cur_w += cw
    }
    let s = cur.to_string()
    if s != "" {
      lines.push(s)
    }
  }
  lines
}

///|
fn emit_scoped_defs(out : StringBuilder, pfx : String) -> Unit {
  out.write_string("<defs>")
  out.write_string(
    "<marker id=\"" +
    pfx +
    "-sequence-arrow\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"8\" markerHeight=\"8\" orient=\"auto\"><path d=\"M0 0L10 5 0 10Z\" fill=\"context-stroke\"/></marker>",
  )
  out.write_string(
    "<marker id=\"" +
    pfx +
    "-open-arrow\" viewBox=\"0 0 10 10\" refX=\"9\" refY=\"5\" markerWidth=\"9\" markerHeight=\"9\" orient=\"auto-start-reverse\"><path d=\"M0 0L10 5 0 10Z\" fill=\"white\" stroke=\"context-stroke\"/></marker>",
  )
  out.write_string(
    "<marker id=\"" +
    pfx +
    "-association-arrow\" viewBox=\"0 0 20 20\" refX=\"11\" refY=\"10\" markerWidth=\"10\" markerHeight=\"10\" orient=\"auto-start-reverse\"><path d=\"M1 5L11 10L1 15\" fill=\"none\" stroke=\"context-stroke\" stroke-width=\"1.5\"/></marker>",
  )
  out.write_string(
    "<marker id=\"" +
    pfx +
    "-source-circle\" viewBox=\"0 0 10 10\" refX=\"4\" refY=\"5\" markerWidth=\"7\" markerHeight=\"7\"><circle cx=\"5\" cy=\"5\" r=\"4\" fill=\"white\" stroke=\"context-stroke\"/></marker>",
  )
  out.write_string(
    "<marker id=\"" +
    pfx +
    "-default-flow\" viewBox=\"0 0 10 10\" refX=\"0\" refY=\"5\" markerWidth=\"10\" markerHeight=\"10\" orient=\"auto\"><path d=\"M3 9L8 1\" stroke=\"context-stroke\"/></marker>",
  )
  out.write_string(
    "<marker id=\"" +
    pfx +
    "-conditional-flow\" viewBox=\"0 0 10 10\" refX=\"0\" refY=\"5\" markerWidth=\"10\" markerHeight=\"10\" orient=\"auto\"><path d=\"M0 5L5 1 10 5 5 9Z\" fill=\"white\" stroke=\"context-stroke\"/></marker>",
  )
  out.write_string("</defs>")
}

///|
fn emit_scoped_styles(
  out : StringBuilder,
  pfx : String,
  mode : SvgMode,
  options : SvgOptions,
) -> Unit {
  let sel = "svg[data-bpmn-instance=\"" + pfx + "\"]"
  out.write_string("<style>")
  out.write_string(
    sel +
    "{background:#ffffff;color:#0f172a;font-family:system-ui,-apple-system,'Noto Sans JP',sans-serif;}" +
    sel +
    " .bpmn-node{transition:opacity 180ms ease,transform 260ms ease;}" +
    sel +
    " .bpmn-edge{transition:opacity 180ms ease;}" +
    sel +
    " .bpmn-node:focus-visible{outline:2px solid #2563eb;outline-offset:2px;}" +
    sel +
    " .bpmn-toggle:hover rect{fill:#dbeafe;stroke:#2563eb;}" +
    sel +
    " [data-play-state=\"active\"] .bpmn-frame{stroke:#2563eb!important;stroke-width:3!important;fill:#eff6ff!important;}" +
    sel +
    " [data-play-state=\"completed\"] .bpmn-frame{stroke:#16a34a!important;stroke-width:2.2!important;fill:#f0fdf4!important;}" +
    sel +
    " [data-play-state=\"waiting\"] .bpmn-frame{stroke:#d97706!important;stroke-width:2.5!important;stroke-dasharray:6 3!important;fill:#fffbeb!important;}" +
    sel +
    " [data-play-state=\"error\"] .bpmn-frame{stroke:#dc2626!important;stroke-width:2.5!important;fill:#fef2f2!important;}" +
    sel +
    " .bpmn-flow-dash{stroke-dasharray:8 4;animation:" +
    pfx +
    "-dash 1.2s linear infinite;}" +
    "@keyframes " +
    pfx +
    "-dash{from{stroke-dashoffset:24;}to{stroke-dashoffset:0;}}" +
    "@keyframes " +
    pfx +
    "-pulse{0%,100%{stroke-width:2;opacity:1;}50%{stroke-width:3.5;opacity:0.85;}}" +
    "@keyframes " +
    pfx +
    "-fadein{0%,15%{opacity:0.08;}45%,85%{opacity:1;}100%{opacity:0.08;}}" +
    "@keyframes " +
    pfx +
    "-fadeout{0%,15%{opacity:1;}45%,85%{opacity:0.1;}100%{opacity:1;}}" +
    "@media (prefers-color-scheme:dark){" +
    sel +
    "{background:#0f172a;color:#f1f5f9;}" +
    sel +
    " .bpmn-bg-card{fill:#1e293b;stroke:#334155;}" +
    sel +
    " .bpmn-label{fill:#f1f5f9;}" +
    sel +
    " .bpmn-pool-bg{fill:#1e293b;stroke:#64748b;}" +
    sel +
    " .bpmn-task-bg{fill:#1e293b;stroke:#94a3b8;}" +
    "}" +
    "@media (prefers-reduced-motion:reduce){" +
    sel +
    " *{animation:none!important;transition:none!important;}" +
    "}" +
    "@media print{" +
    sel +
    " .bpmn-hud-layer," +
    sel +
    " .bpmn-overlay-layer{display:none!important;}" +
    "}",
  )
  if mode == Autoplay && options.animation.reduced_motion {
    out.write_string(sel + " *{animation:none!important;transition:none!important;}")
  }
  out.write_string("</style>")
}

///|
fn emit_scene_node(
  out : StringBuilder,
  node : SceneNode,
  mode : SvgMode,
  options : SvgOptions,
  pfx : String,
  diff_kind : String?,
  autoplay_anim : String,
) -> Unit {
  let b = node.bounds
  let cx = b.x + b.width / 2.0
  let cy = b.y + b.height / 2.0
  let fill = if node.fill != "" {
    node.fill
  } else {
    match node.kind {
      "pool" => "#f8fafc"
      "lane" => "#ffffff"
      "subprocess" => "#f8fafc"
      "start" => "#ecfdf5"
      "end" => "#fef2f2"
      "gateway" => "#fffbeb"
      "data" | "store" => "#f1f5f9"
      _ => "#ffffff"
    }
  }
  let stroke = if node.stroke != "" {
    node.stroke
  } else {
    match diff_kind {
      Some("added") => "#16a34a"
      Some("removed") => "#dc2626"
      Some("moved") | Some("resized") | Some("renamed") | Some("changed_type") | Some("changed_lane") =>
        "#d97706"
      _ =>
        if node.focused {
          "#2563eb"
        } else {
          match node.kind {
            "start" => "#15803d"
            "end" => "#b91c1c"
            "gateway" => "#b45309"
            _ => "#1e293b"
          }
        }
    }
  }
  let sw = if node.focused || diff_kind == Some("added") || diff_kind == Some("removed") {
    "2.4"
  } else if node.kind == "end" {
    "3"
  } else {
    "1.6"
  }
  let cls_extra = match node.kind {
    "pool" | "lane" => " bpmn-pool-bg"
    _ => " bpmn-task-bg"
  }
  let style_vis = if !node.visible {
    "display:none;opacity:0"
  } else if node.opacity < 0.99 {
    "opacity:" + fmt_num(node.opacity)
  } else {
    ""
  }
  let diff_attr = match diff_kind {
    Some(dk) => " data-diff-kind=\"" + xml_escape(dk) + "\""
    None => ""
  }
  let scope_attr = match node.parent_scope {
    Some(s) => " data-scope-id=\"" + xml_escape(s) + "\""
    None => ""
  }
  let lane_attr = match node.lane_id {
    Some(l) => " data-lane-id=\"" + xml_escape(l) + "\""
    None => ""
  }
  let tab_attr = if mode == Interactive && node.kind != "pool" {
    " tabindex=\"0\" role=\"button\" aria-label=\"" +
    xml_escape(if node.label != "" { node.label } else { node.id }) +
    "\""
  } else {
    ""
  }
  let anim_style = if autoplay_anim != "" {
    if style_vis != "" { style_vis + ";" + autoplay_anim } else { autoplay_anim }
  } else {
    style_vis
  }
  out.write_string(
    "<g id=\"" +
    xml_escape(pfx + "-node-" + sanitize_svg_id(node.id)) +
    "\" class=\"bpmn-node\" data-bpmn-id=\"" +
    xml_escape(node.id) +
    "\" data-element=\"" +
    xml_escape(node.id) +
    "\" data-di-key=\"" +
    xml_escape(node.di_key) +
    "\" data-bpmn-type=\"" +
    xml_escape(node.bpmn_type) +
    "\" data-kind=\"" +
    xml_escape(node.kind) +
    "\" data-detail-level=\"" +
    node.detail_level.to_string() +
    "\"" +
    scope_attr +
    lane_attr +
    diff_attr +
    tab_attr +
    (if anim_style != "" { " style=\"" + anim_style + "\"" } else { "" }) +
    ">",
  )
  // Accessibility <title> and <desc>
  let title_text = if node.label != "" { node.label } else { node.id }
  out.write_string("<title>" + xml_escape(title_text) + "</title>")
  if node.meta.documentation != "" {
    out.write_string("<desc>" + xml_escape(node.meta.documentation) + "</desc>")
  }

  // Geometry by kind
  match node.kind {
    "start" | "end" | "event" | "boundary" => {
      let r = @cmp.minimum(b.width, b.height) / 2.0
      out.write_string(
        "<circle class=\"bpmn-frame\" cx=\"" +
        fmt_num(cx) +
        "\" cy=\"" +
        fmt_num(cy) +
        "\" r=\"" +
        fmt_num(r) +
        "\" fill=\"" +
        xml_escape(fill) +
        "\" stroke=\"" +
        xml_escape(stroke) +
        "\" stroke-width=\"" +
        sw +
        "\"" +
        (if node.dashed { " stroke-dasharray=\"5 3\"" } else { "" }) +
        "/>",
      )
      if node.kind == "event" || node.kind == "boundary" {
        out.write_string(
          "<circle cx=\"" +
          fmt_num(cx) +
          "\" cy=\"" +
          fmt_num(cy) +
          "\" r=\"" +
          fmt_num(@cmp.maximum(2.0, r - 3.5)) +
          "\" fill=\"none\" stroke=\"" +
          xml_escape(stroke) +
          "\" stroke-width=\"1.2\"" +
          (if node.dashed { " stroke-dasharray=\"5 3\"" } else { "" }) +
          "/>",
        )
      }
    }
    "gateway" => {
      let pts = [
        { x: cx, y: b.y },
        { x: b.x + b.width, y: cy },
        { x: cx, y: b.y + b.height },
        { x: b.x, y: cy },
      ]
      out.write_string(
        "<polygon class=\"bpmn-frame\" points=\"" +
        points_attr(pts) +
        "\" fill=\"" +
        xml_escape(fill) +
        "\" stroke=\"" +
        xml_escape(stroke) +
        "\" stroke-width=\"" +
        sw +
        "\"/>",
      )
      let sym = match node.symbol {
        "ParallelGateway" => "M-8 0H8M0-8V8"
        "InclusiveGateway" => "M0-8A8 8 0 1 0 0 8A8 8 0 1 0 0-8Z"
        _ => "M-6-6L6 6M6-6L-6 6"
      }
      out.write_string(
        "<path transform=\"translate(" +
        fmt_num(cx) +
        " " +
        fmt_num(cy) +
        ")\" d=\"" +
        sym +
        "\" fill=\"none\" stroke=\"" +
        xml_escape(stroke) +
        "\" stroke-width=\"2\"/>",
      )
    }
    "pool" | "lane" => {
      out.write_string(
        "<rect class=\"bpmn-frame" +
        cls_extra +
        "\" x=\"" +
        fmt_num(b.x) +
        "\" y=\"" +
        fmt_num(b.y) +
        "\" width=\"" +
        fmt_num(b.width) +
        "\" height=\"" +
        fmt_num(b.height) +
        "\" fill=\"" +
        xml_escape(fill) +
        "\" stroke=\"" +
        xml_escape(stroke) +
        "\" stroke-width=\"" +
        sw +
        "\"/>",
      )
      if node.horizontal && (node.kind == "lane" || node.pool_with_process) {
        out.write_string(
          "<line x1=\"" +
          fmt_num(b.x + 30.0) +
          "\" y1=\"" +
          fmt_num(b.y) +
          "\" x2=\"" +
          fmt_num(b.x + 30.0) +
          "\" y2=\"" +
          fmt_num(b.y + b.height) +
          "\" stroke=\"" +
          xml_escape(stroke) +
          "\" stroke-width=\"1.2\"/>",
        )
      }
    }
    "data" => {
      let fold = @cmp.maximum(4.0, b.width - 10.0)
      out.write_string(
        "<path class=\"bpmn-frame\" transform=\"translate(" +
        fmt_num(b.x) +
        " " +
        fmt_num(b.y) +
        ")\" d=\"M0 0H" +
        fmt_num(fold) +
        "L" +
        fmt_num(b.width) +
        " 10V" +
        fmt_num(b.height) +
        "H0ZM" +
        fmt_num(fold) +
        " 0V10H" +
        fmt_num(b.width) +
        "\" fill=\"" +
        xml_escape(fill) +
        "\" stroke=\"" +
        xml_escape(stroke) +
        "\" stroke-width=\"1.5\"/>",
      )
    }
    "store" => {
      out.write_string(
        "<rect class=\"bpmn-frame\" x=\"" +
        fmt_num(b.x) +
        "\" y=\"" +
        fmt_num(b.y + 6.0) +
        "\" width=\"" +
        fmt_num(b.width) +
        "\" height=\"" +
        fmt_num(@cmp.maximum(12.0, b.height - 6.0)) +
        "\" rx=\"4\" fill=\"" +
        xml_escape(fill) +
        "\" stroke=\"" +
        xml_escape(stroke) +
        "\" stroke-width=\"1.5\"/>" +
        "<ellipse cx=\"" +
        fmt_num(cx) +
        "\" cy=\"" +
        fmt_num(b.y + 8.0) +
        "\" rx=\"" +
        fmt_num(b.width / 2.0) +
        "\" ry=\"6\" fill=\"" +
        xml_escape(fill) +
        "\" stroke=\"" +
        xml_escape(stroke) +
        "\" stroke-width=\"1.5\"/>",
      )
    }
    "annotation" => {
      out.write_string(
        "<path class=\"bpmn-frame\" transform=\"translate(" +
        fmt_num(b.x) +
        " " +
        fmt_num(b.y) +
        ")\" d=\"M12 0H0V" +
        fmt_num(b.height) +
        "H12\" fill=\"none\" stroke=\"" +
        xml_escape(stroke) +
        "\" stroke-width=\"1.4\"/>",
      )
    }
    _ => {
      // Task, SubProcess, CallActivity, Transaction
      let dash = if node.dashed || node.bpmn_type == "bpmn:EventSubProcess" {
        " stroke-dasharray=\"5 3\""
      } else {
        ""
      }
      let extra_sw = if node.symbol == "CallActivity" { "2.8" } else { sw }
      out.write_string(
        "<rect class=\"bpmn-frame" +
        cls_extra +
        "\" x=\"" +
        fmt_num(b.x) +
        "\" y=\"" +
        fmt_num(b.y) +
        "\" width=\"" +
        fmt_num(b.width) +
        "\" height=\"" +
        fmt_num(b.height) +
        "\" rx=\"8\" fill=\"" +
        xml_escape(fill) +
        "\" stroke=\"" +
        xml_escape(stroke) +
        "\" stroke-width=\"" +
        extra_sw +
        "\"" +
        dash +
        "/>",
      )
      if node.symbol == "Transaction" {
        out.write_string(
          "<rect x=\"" +
          fmt_num(b.x + 3.0) +
          "\" y=\"" +
          fmt_num(b.y + 3.0) +
          "\" width=\"" +
          fmt_num(@cmp.maximum(4.0, b.width - 6.0)) +
          "\" height=\"" +
          fmt_num(@cmp.maximum(4.0, b.height - 6.0)) +
          "\" rx=\"6\" fill=\"none\" stroke=\"" +
          xml_escape(stroke) +
          "\" stroke-width=\"1.2\"/>",
        )
      }
    }
  }

  // Labels (non-stretched, crisp multiline text)
  if node.label != "" {
    if (node.kind == "pool" || node.kind == "lane") && node.horizontal {
      if node.expanded || b.height > 44.0 {
        out.write_string(
          "<text class=\"bpmn-label\" x=\"" +
          fmt_num(b.x + 15.0) +
          "\" y=\"" +
          fmt_num(cy) +
          "\" text-anchor=\"middle\" dominant-baseline=\"central\" font-size=\"12\" font-weight=\"600\" fill=\"#0f172a\" transform=\"rotate(-90 " +
          fmt_num(b.x + 15.0) +
          " " +
          fmt_num(cy) +
          ")\">" +
          xml_escape(node.label) +
          "</text>",
        )
      } else {
        // Collapsed lane / pool horizontal header
        let count_str = if node.collapsed_count > 0 {
          " (" + node.collapsed_count.to_string() + ")"
        } else {
          ""
        }
        out.write_string(
          "<text class=\"bpmn-label\" x=\"" +
          fmt_num(b.x + 42.0) +
          "\" y=\"" +
          fmt_num(b.y + 22.0) +
          "\" font-size=\"12\" font-weight=\"600\" fill=\"#0f172a\">" +
          xml_escape(node.label + count_str) +
          "</text>",
        )
      }
    } else if node.kind == "subprocess" && node.expanded {
      out.write_string(
        "<text class=\"bpmn-label\" x=\"" +
        fmt_num(b.x + 12.0) +
        "\" y=\"" +
        fmt_num(b.y + 20.0) +
        "\" font-size=\"12\" font-weight=\"600\" fill=\"#0f172a\">" +
        xml_escape(node.label) +
        "</text>",
      )
    } else if node.kind == "start" ||
      node.kind == "end" ||
      node.kind == "event" ||
      node.kind == "boundary" ||
      node.kind == "gateway" ||
      node.kind == "data" ||
      node.kind == "store" {
      let lx = match node.label_bounds {
        Some(lb) => lb.x + lb.width / 2.0
        None => cx
      }
      let ly = match node.label_bounds {
        Some(lb) => lb.y + 12.0
        None => b.y + b.height + 14.0
      }
      out.write_string(
        "<text class=\"bpmn-label\" x=\"" +
        fmt_num(lx) +
        "\" y=\"" +
        fmt_num(ly) +
        "\" text-anchor=\"middle\" font-size=\"11\" fill=\"#1e293b\">" +
        xml_escape(node.label) +
        "</text>",
      )
    } else {
      let lines = wrap_svg_label(node.label, @cmp.maximum(60.0, b.width - 14.0))
      let start_y = cy - (lines.length() - 1).to_double() * 7.5
      out.write_string(
        "<text class=\"bpmn-label\" x=\"" +
        fmt_num(cx) +
        "\" y=\"" +
        fmt_num(start_y) +
        "\" text-anchor=\"middle\" dominant-baseline=\"central\" font-size=\"11.5\" fill=\"#0f172a\">",
      )
      for li, line in lines {
        if li == 0 {
          out.write_string("<tspan x=\"" + fmt_num(cx) + "\">" + xml_escape(line) + "</tspan>")
        } else {
          out.write_string(
            "<tspan x=\"" + fmt_num(cx) + "\" dy=\"15\">" + xml_escape(line) + "</tspan>",
          )
        }
      }
      out.write_string("</text>")
    }
  }

  // M03 / M04: Expand / Collapse toggle control (+ / -)
  if node.collapsible {
    let tx = if node.kind == "lane" || node.kind == "pool" {
      b.x + 8.0
    } else {
      cx - 8.0
    }
    let ty = if node.kind == "lane" || node.kind == "pool" {
      b.y + 8.0
    } else {
      b.y + b.height - 19.0
    }
    let is_exp = node.expanded
    out.write_string(
      "<g class=\"bpmn-toggle\" data-toggle-id=\"" +
      xml_escape(node.id) +
      "\" tabindex=\"0\" role=\"button\" aria-expanded=\"" +
      (if is_exp { "true" } else { "false" }) +
      "\" aria-label=\"Toggle " +
      xml_escape(title_text) +
      "\" style=\"cursor:pointer\">" +
      "<rect x=\"" +
      fmt_num(tx) +
      "\" y=\"" +
      fmt_num(ty) +
      "\" width=\"16\" height=\"16\" rx=\"3\" fill=\"#f8fafc\" stroke=\"#475569\" stroke-width=\"1.2\"/>" +
      "<text x=\"" +
      fmt_num(tx + 8.0) +
      "\" y=\"" +
      fmt_num(ty + 12.0) +
      "\" text-anchor=\"middle\" font-size=\"12\" font-weight=\"700\" fill=\"#0f172a\">" +
      (if is_exp { "−" } else { "+" }) +
      "</text></g>",
    )
    if node.children.length() > 0 {
      let badge_style = if is_exp { "display:none" } else { "" }
      out.write_string(
        "<g class=\"bpmn-count-badge\"" +
        (if badge_style != "" { " style=\"" + badge_style + "\"" } else { "" }) +
        "><rect x=\"" +
        fmt_num(b.x + b.width - 28.0) +
        "\" y=\"" +
        fmt_num(b.y + 4.0) +
        "\" width=\"24\" height=\"16\" rx=\"8\" fill=\"#e2e8f0\"/>" +
        "<text x=\"" +
        fmt_num(b.x + b.width - 16.0) +
        "\" y=\"" +
        fmt_num(b.y + 15.0) +
        "\" text-anchor=\"middle\" font-size=\"10\" font-weight=\"600\" fill=\"#334155\">" +
        node.children.length().to_string() +
        "</text></g>",
      )
    }
  }

  // M10: Native SVG <a> external link indicator badge (works even without JS!)
  if options.include_links &&
    options.enable_external_links &&
    node.meta.links.length() > 0 &&
    node.kind != "pool" &&
    node.kind != "lane" {
    let first_link = node.meta.links[0]
    if is_safe_url(first_link.href) {
      out.write_string(
        "<a href=\"" +
        xml_escape(first_link.href) +
        "\" target=\"_blank\" rel=\"noopener noreferrer\" aria-label=\"" +
        xml_escape(first_link.label) +
        "\"><rect x=\"" +
        fmt_num(b.x + b.width - 18.0) +
        "\" y=\"" +
        fmt_num(b.y + 4.0) +
        "\" width=\"14\" height=\"14\" rx=\"3\" fill=\"#eff6ff\" stroke=\"#2563eb\" stroke-width=\"1\"/>" +
        "<text x=\"" +
        fmt_num(b.x + b.width - 11.0) +
        "\" y=\"" +
        fmt_num(b.y + 14.0) +
        "\" text-anchor=\"middle\" font-size=\"9\" fill=\"#2563eb\">↗</text></a>",
      )
    }
  }

  out.write_string("</g>")
}

///|
fn emit_scene_edge(
  out : StringBuilder,
  edge : SceneEdge,
  pfx : String,
  diff_kind : String?,
  is_autoplay_highlight : Bool,
) -> Unit {
  let stroke = match diff_kind {
    Some("added") => "#16a34a"
    Some("removed") => "#dc2626"
    Some("reconnected") => "#d97706"
    _ =>
      if edge.highlighted {
        "#2563eb"
      } else if edge.stroke != "" {
        edge.stroke
      } else {
        "#334155"
      }
  }
  let sw = if edge.highlighted || diff_kind == Some("added") { "2.4" } else { "1.6" }
  let markers = match edge.kind {
    "message" =>
      " stroke-dasharray=\"8 5\" marker-start=\"url(#" +
      pfx +
      "-source-circle)\" marker-end=\"url(#" +
      pfx +
      "-open-arrow)\""
    "association" =>
      " stroke-dasharray=\"2 5\" marker-end=\"url(#" + pfx + "-association-arrow)\""
    _ =>
      " marker-end=\"url(#" +
      pfx +
      "-sequence-arrow)\"" +
      (if edge.is_default {
        " marker-start=\"url(#" + pfx + "-default-flow)\""
      } else if edge.condition_expr != "" || edge.marker == "conditional" {
        " marker-start=\"url(#" + pfx + "-conditional-flow)\""
      } else {
        ""
      })
  }
  let style_vis = if !edge.visible {
    "display:none;opacity:0"
  } else if edge.opacity < 0.99 {
    "opacity:" + fmt_num(edge.opacity)
  } else {
    ""
  }
  let diff_attr = match diff_kind {
    Some(dk) => " data-diff-kind=\"" + xml_escape(dk) + "\""
    None => ""
  }
  out.write_string(
    "<g class=\"bpmn-edge\" data-bpmn-edge=\"" +
    xml_escape(edge.id) +
    "\" data-element=\"" +
    xml_escape(edge.id) +
    "\" data-di-key=\"" +
    xml_escape(edge.di_key) +
    "\"" +
    diff_attr +
    (if style_vis != "" { " style=\"" + style_vis + "\"" } else { "" }) +
    ">",
  )
  // Hidden <path> with deterministic ID for <mpath> token motion (M05)
  let path_id = pfx + "-flow-" + sanitize_svg_id(edge.id)
  let d = path_d_from_points(edge.points)
  if d != "" {
    out.write_string(
      "<path id=\"" +
      xml_escape(path_id) +
      "\" class=\"bpmn-edge-path" +
      (if is_autoplay_highlight { " bpmn-flow-dash" } else { "" }) +
      "\" d=\"" +
      d +
      "\" fill=\"none\" stroke=\"" +
      xml_escape(stroke) +
      "\" stroke-width=\"" +
      sw +
      "\"" +
      markers +
      "/>",
    )
  }
  if edge.label != "" && edge.points.length() >= 2 {
    let mid_idx = edge.points.length() / 2
    let p0 = edge.points[mid_idx - 1]
    let p1 = edge.points[mid_idx]
    let lx = match edge.label_bounds {
      Some(lb) => lb.x + lb.width / 2.0
      None => (p0.x + p1.x) / 2.0
    }
    let ly = match edge.label_bounds {
      Some(lb) => lb.y + 11.0
      None => (p0.y + p1.y) / 2.0 - 6.0
    }
    out.write_string(
      "<text class=\"bpmn-label\" x=\"" +
      fmt_num(lx) +
      "\" y=\"" +
      fmt_num(ly) +
      "\" text-anchor=\"middle\" font-size=\"10.5\" fill=\"#334155\">" +
      xml_escape(edge.label) +
      "</text>",
    )
  }
  out.write_string("</g>")
}

///|
fn emit_autoplay_tokens(
  out : StringBuilder,
  trace : PlaybackTrace,
  pfx : String,
  options : SvgOptions,
) -> Unit {
  if trace.steps.length() == 0 || options.animation.reduced_motion {
    return
  }
  let repeat_attr = if options.animation.repeat {
    " repeatCount=\"indefinite\""
  } else {
    " fill=\"freeze\""
  }
  let speed = if options.animation.speed > 0.0 {
    options.animation.speed
  } else {
    1.0
  }
  out.write_string("<g class=\"bpmn-autoplay-tokens\" aria-label=\"Token playback\">")
  for st in trace.steps {
    if st.via_flow is Some(fid) {
      let dur_s = @cmp.maximum(
        0.2,
        st.duration_ms.to_double() / 1000.0 / speed,
      )
      let begin_s = st.start_ms.to_double() / 1000.0 / speed
      let path_id = pfx + "-flow-" + sanitize_svg_id(fid)
      out.write_string(
        "<circle r=\"6\" fill=\"#2563eb\" stroke=\"#ffffff\" stroke-width=\"1.8\" opacity=\"0\">" +
        "<set attributeName=\"opacity\" to=\"1\" begin=\"" +
        fmt_num(begin_s) +
        "s\" dur=\"" +
        fmt_num(dur_s) +
        "s\"/>" +
        "<animateMotion dur=\"" +
        fmt_num(dur_s) +
        "s\" begin=\"" +
        fmt_num(begin_s) +
        "s\"" +
        repeat_attr +
        "><mpath href=\"#" +
        xml_escape(path_id) +
        "\"/></animateMotion></circle>",
      )
    }
  }
  out.write_string("</g>")
}

///|
fn build_embedded_metadata_json(
  scene : SceneGraph,
  options : SvgOptions,
  trace : PlaybackTrace?,
  branches : Array[GatewayBranch],
) -> Json {
  let node_items : Array[Json] = []
  for n in scene.nodes {
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(n.id)
    m["diKey"] = Json::string(n.di_key)
    m["bpmnType"] = Json::string(n.bpmn_type)
    m["kind"] = Json::string(n.kind)
    m["label"] = Json::string(n.label)
    m["parentScope"] = match n.parent_scope {
      Some(s) => Json::string(s)
      None => Json::null()
    }
    m["laneId"] = match n.lane_id {
      Some(s) => Json::string(s)
      None => Json::null()
    }
    m["poolId"] = match n.pool_id {
      Some(s) => Json::string(s)
      None => Json::null()
    }
    m["attachedTo"] = match n.attached_to {
      Some(s) => Json::string(s)
      None => Json::null()
    }
    m["children"] = Json::array(n.children.map(Json::string))
    m["expandedBounds"] = @json.ToJson::to_json(n.expanded_bounds)
    m["collapsedBounds"] = @json.ToJson::to_json(n.collapsed_bounds)
    m["poolWithProcess"] = Json::boolean(n.pool_with_process)
    m["detailLevel"] = Json::number(n.detail_level.to_double())
    m["meta"] = @json.ToJson::to_json(n.meta)
    node_items.push(Json::object(m))
  }
  let edge_items : Array[Json] = []
  for e in scene.edges {
    let m : Map[String, Json] = Map([])
    m["id"] = Json::string(e.id)
    m["sourceId"] = match e.source_id {
      Some(s) => Json::string(s)
      None => Json::null()
    }
    m["targetId"] = match e.target_id {
      Some(s) => Json::string(s)
      None => Json::null()
    }
    m["points"] = @json.ToJson::to_json(e.points)
    edge_items.push(Json::object(m))
  }
  let expanded_ids : Array[Json] = []
  for n in scene.nodes {
    if is_subprocess_kind(n.bpmn_type, n.kind) && n.expanded {
      expanded_ids.push(Json::string(n.id))
    }
  }
  let branch_items : Array[Json] = []
  for br in branches {
    let m : Map[String, Json] = Map([])
    m["gatewayId"] = Json::string(br.gateway_id)
    m["flowId"] = Json::string(br.flow_id)
    m["targetId"] = Json::string(br.target_id)
    m["label"] = Json::string(br.label)
    m["conditionExpr"] = Json::string(br.condition_expr)
    m["isDefault"] = Json::boolean(br.is_default)
    branch_items.push(Json::object(m))
  }
  let playback_json : Json = match trace {
    Some(tr) => {
      let step_items : Array[Json] = []
      for s in tr.steps {
        let sm : Map[String, Json] = Map([])
        sm["stepIndex"] = Json::number(s.step_index.to_double())
        sm["action"] = Json::string(s.action)
        sm["activeNodes"] = Json::array(s.active_nodes.map(Json::string))
        sm["completedNodes"] = Json::array(s.completed_nodes.map(Json::string))
        sm["waitingNodes"] = Json::array(s.waiting_nodes.map(Json::string))
        step_items.push(Json::object(sm))
      }
      Json::object(
        Map([
          ("processId", Json::string(tr.process_id)),
          ("steps", Json::array(step_items)),
          ("truncated", Json::boolean(tr.truncated)),
        ]),
      )
    }
    None => Json::null()
  }
  let tour_items : Array[Json] = []
  for ts in options.tour_steps {
    let tm : Map[String, Json] = Map([])
    tm["action"] = Json::string(ts.action)
    tm["target"] = match ts.target {
      Some(t) => Json::string(t)
      None => Json::null()
    }
    tm["durationMs"] = Json::number(ts.duration_ms.to_double())
    tour_items.push(Json::object(tm))
  }
  let root : Map[String, Json] = Map([])
  root["instanceId"] = Json::string(scene.instance_id)
  root["viewport"] = @json.ToJson::to_json(scene.viewport)
  root["durationMs"] = Json::number(options.animation.duration_ms.to_double())
  root["speed"] = Json::number(options.animation.speed)
  root["repeat"] = Json::boolean(options.animation.repeat)
  root["reducedMotion"] = Json::boolean(options.animation.reduced_motion)
  root["semanticZoom"] = Json::boolean(options.semantic_zoom)
  root["zoomThresholds"] = Json::array(
    options.zoom_thresholds.map(fn(v) { Json::number(v) }),
  )
  root["includeDocumentation"] = Json::boolean(options.include_documentation)
  root["expanded"] = Json::array(expanded_ids)
  root["collapsedLanes"] = Json::array(
    options.view_state.collapsed_lanes.map(Json::string),
  )
  root["collapsedPools"] = Json::array(
    options.view_state.collapsed_pools.map(Json::string),
  )
  root["focusedLanes"] = Json::array(
    options.view_state.focused_lanes.map(Json::string),
  )
  root["nodes"] = Json::array(node_items)
  root["edges"] = Json::array(edge_items)
  root["branches"] = Json::array(branch_items)
  root["playback"] = playback_json
  root["tourSteps"] = Json::array(tour_items)
  Json::object(root)
}

///|
fn has_view_overrides(options : SvgOptions) -> Bool {
  options.collapse_all ||
  options.expand_depth is Some(_) ||
  options.dim_others ||
  options.collapse_others ||
  options.semantic_zoom ||
  options.view_state.expanded_subprocesses.length() > 0 ||
  options.view_state.collapsed_pools.length() > 0 ||
  options.view_state.collapsed_lanes.length() > 0 ||
  options.view_state.focused_lanes.length() > 0 ||
  options.view_state.focused_elements.length() > 0 ||
  options.view_state.highlighted_paths.length() > 0 ||
  options.metadata.length() > 0
}

///|
/// Render BPMN Document as Static, Autoplay, or Interactive SVG (M01–M13).
/// Preserves 100% backward compatibility with existing static `render_svg` when no overrides are given.
pub fn render_svg_with_options(
  doc : Document,
  options~ : SvgOptions = SvgOptions::default(),
) -> String raise Failure {
  if options.mode == Static && !has_view_overrides(options) {
    return @render.render_svg(doc, diagram_id?=options.diagram_id)
  }
  let scene = build_scene(doc, options~)
  let pfx = scene.instance_id
  let b = scene.viewport
  let pad_top = if options.mode == Interactive { 38.0 } else { 8.0 }
  let vb_x = b.x - 8.0
  let vb_y = b.y - pad_top
  let vb_w = b.width + 16.0
  let vb_h = b.height + pad_top + 12.0

  let trace : PlaybackTrace? = if options.include_playback &&
    (
      options.mode == Interactive ||
      (
        options.mode == Autoplay &&
        (
          options.animation.kind == ProcessPlayback ||
          options.animation.kind == GuidedTour
        )
      )
    ) {
    Some(
      build_playback_trace(
        doc,
        scenario=options.scenario,
        max_steps=options.max_playback_steps,
        step_duration_ms=@cmp.maximum(400, options.animation.duration_ms * 2),
      ),
    )
  } else {
    None
  }
  let branches = extract_gateway_branches(scene)

  let out = StringBuilder()
  let mode_name = match options.mode {
    Static => "static"
    Autoplay => "autoplay"
    Interactive => "interactive"
  }
  out.write_string(
    "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" role=\"img\" aria-label=\"BPMN diagram\" data-bpmn-instance=\"" +
    xml_escape(pfx) +
    "\" data-bpmn-mode=\"" +
    mode_name +
    "\" data-detail-level=\"" +
    scene.view_state.detail_level.to_string() +
    "\" viewBox=\"" +
    [vb_x, vb_y, vb_w, vb_h].map(fmt_num).join(" ") +
    "\" font-family=\"system-ui, -apple-system, 'Noto Sans JP', sans-serif\" font-size=\"12\" stroke-linejoin=\"round\">",
  )
  out.write_string(
    "<title>BPMN 2.0 Diagram (" + xml_escape(mode_name) + ")</title>",
  )
  emit_scoped_defs(out, pfx)
  emit_scoped_styles(out, pfx, options.mode, options)

  // Clean background canvas for light/dark theme legibility
  out.write_string(
    "<rect class=\"bpmn-bg-card\" x=\"" +
    fmt_num(vb_x) +
    "\" y=\"" +
    fmt_num(vb_y) +
    "\" width=\"" +
    fmt_num(vb_w) +
    "\" height=\"" +
    fmt_num(vb_h) +
    "\" rx=\"8\" fill=\"#ffffff\" stroke=\"#e2e8f0\" stroke-width=\"1\"/>",
  )

  // Autoplay GuidedTour / SemanticZoom viewBox animation (zero JS!)
  if options.mode == Autoplay &&
    !options.animation.reduced_motion &&
    (
      options.animation.kind == SemanticZoom ||
      options.animation.kind == GuidedTour
    ) {
    let mid_w = vb_w * 0.65
    let mid_h = vb_h * 0.65
    let mid_x = vb_x + (vb_w - mid_w) * 0.35
    let mid_y = vb_y + (vb_h - mid_h) * 0.35
    let v_full = [vb_x, vb_y, vb_w, vb_h].map(fmt_num).join(" ")
    let v_zoom = [mid_x, mid_y, mid_w, mid_h].map(fmt_num).join(" ")
    let total_s = @cmp.maximum(6.0, 12.0 / options.animation.speed)
    let rep = if options.animation.repeat {
      " repeatCount=\"indefinite\""
    } else {
      " fill=\"freeze\""
    }
    out.write_string(
      "<animate attributeName=\"viewBox\" values=\"" +
      v_full +
      ";" +
      v_zoom +
      ";" +
      v_zoom +
      ";" +
      v_full +
      "\" keyTimes=\"0;0.35;0.7;1\" dur=\"" +
      fmt_num(total_s) +
      "s\"" +
      rep +
      "/>",
    )
  }

  // Layer 1: Backdrop containers (pools, lanes, expanded subprocesses)
  out.write_string("<g class=\"bpmn-layer-backdrop\">")
  for node in scene.nodes {
    if ["pool", "lane", "group"].contains(node.kind) ||
      (node.kind == "subprocess" && node.expanded) {
      let anim_css = if options.mode == Autoplay &&
        !options.animation.reduced_motion &&
        options.animation.kind == ExpandCollapse &&
        node.kind == "subprocess" {
        "animation:" + pfx + "-pulse 4s ease-in-out infinite"
      } else {
        ""
      }
      emit_scene_node(out, node, options.mode, options, pfx, None, anim_css)
    }
  }
  out.write_string("</g>")

  // Layer 2: Edges
  out.write_string("<g class=\"bpmn-layer-edges\">")
  for edge in scene.edges {
    let highlight_dash = options.mode == Autoplay &&
      !options.animation.reduced_motion &&
      (
        edge.highlighted ||
        options.animation.kind == PathHighlight ||
        options.animation.kind == GuidedTour
      )
    emit_scene_edge(out, edge, pfx, None, highlight_dash)
  }
  out.write_string("</g>")

  // Layer 3: Foreground elements (tasks, events, gateways, collapsed subprocesses, boundary events)
  out.write_string("<g class=\"bpmn-layer-elements\">")
  for node in scene.nodes {
    if !["pool", "lane", "group"].contains(node.kind) &&
      !(node.kind == "subprocess" && node.expanded) {
      let anim_css = if options.mode == Autoplay &&
        !options.animation.reduced_motion &&
        options.animation.kind == ExpandCollapse &&
        node.depth > 0 {
        "animation:" + pfx + "-fadein 6s ease-in-out infinite"
      } else {
        ""
      }
      emit_scene_node(out, node, options.mode, options, pfx, None, anim_css)
    }
  }
  out.write_string("</g>")

  // Autoplay token layer (zero JS!)
  if options.mode == Autoplay && trace is Some(tr) {
    emit_autoplay_tokens(out, tr, pfx, options)
  }

  // Interactive runtime layers, metadata, and embedded script
  if options.mode == Interactive {
    out.write_string("<g class=\"bpmn-token-layer\"></g>")
    out.write_string("<g class=\"bpmn-overlay-layer\"></g>")
    out.write_string("<g class=\"bpmn-hud-layer\"></g>")
    let meta_json = build_embedded_metadata_json(
      scene, options, trace, branches,
    )
    out.write_string(
      "<metadata class=\"bpmn-mbt-data\">" +
      xml_escape(meta_json.stringify()) +
      "</metadata>",
    )
    out.write_string(
      "<script type=\"application/ecmascript\"><![CDATA[\n" +
      embedded_interactive_runtime_js(pfx) +
      "\n]]></script>",
    )
  }

  out.write_string("</svg>")
  out.to_string()
}

///|
/// Convenience API: render Autoplay animated SVG (no JavaScript)
pub fn render_animated_svg(
  doc : Document,
  options~ : SvgOptions = SvgOptions::default(),
) -> String raise Failure {
  render_svg_with_options(doc, options={ ..options, mode: Autoplay })
}

///|
/// Convenience API: render self-contained Interactive SVG
pub fn render_interactive_svg(
  doc : Document,
  options~ : SvgOptions = SvgOptions::default(),
) -> String raise Failure {
  render_svg_with_options(doc, options={ ..options, mode: Interactive })
}

///|
/// Convenience API: render Process Playback / Token Simulation SVG (M05)
pub fn render_simulation_svg(
  doc : Document,
  options~ : SvgOptions = SvgOptions::default(),
) -> String raise Failure {
  let mode = if options.mode == Static { Autoplay } else { options.mode }
  render_svg_with_options(doc, options={
    ..options,
    mode,
    include_playback: true,
    animation: { ..options.animation, kind: ProcessPlayback },
  })
}

///|
/// Render Animated BPMN Diff SVG between before and after Documents (M07)
pub fn render_diff_svg(
  before : Document,
  after : Document,
  options~ : SvgOptions = SvgOptions::default(),
) -> String raise Failure {
  let mode = if options.mode == Static { Autoplay } else { options.mode }
  let plan = build_diff_animation(before, after, options~)
  let scene_a = plan.scene_before
  let scene_b = plan.scene_after
  let pfx = scene_b.instance_id + "-diff"

  let kind_by_id : Map[String, String] = Map([])
  for entry in plan.entries {
    kind_by_id[entry.id] = entry.change_kind
  }

  let min_x = @cmp.minimum(scene_a.viewport.x, scene_b.viewport.x) - 12.0
  let min_y = @cmp.minimum(scene_a.viewport.y, scene_b.viewport.y) - 42.0
  let max_r = @cmp.maximum(
      scene_a.viewport.x + scene_a.viewport.width,
      scene_b.viewport.x + scene_b.viewport.width,
    ) +
    12.0
  let max_b = @cmp.maximum(
      scene_a.viewport.y + scene_a.viewport.height,
      scene_b.viewport.y + scene_b.viewport.height,
    ) +
    16.0
  let vb_w = @cmp.maximum(320.0, max_r - min_x)
  let vb_h = @cmp.maximum(160.0, max_b - min_y)

  let out = StringBuilder()
  let mode_name = if mode == Interactive { "interactive" } else { "autoplay" }
  out.write_string(
    "<svg xmlns=\"http://www.w3.org/2000/svg\" xmlns:xlink=\"http://www.w3.org/1999/xlink\" role=\"img\" aria-label=\"BPMN Animated Diff\" data-bpmn-instance=\"" +
    xml_escape(pfx) +
    "\" data-bpmn-mode=\"" +
    mode_name +
    "\" viewBox=\"" +
    [min_x, min_y, vb_w, vb_h].map(fmt_num).join(" ") +
    "\" font-family=\"system-ui, -apple-system, 'Noto Sans JP', sans-serif\" font-size=\"12\" stroke-linejoin=\"round\">",
  )
  out.write_string("<title>BPMN Diff Animation (Before → After)</title>")
  emit_scoped_defs(out, pfx)
  emit_scoped_styles(out, pfx, mode, options)

  out.write_string(
    "<rect class=\"bpmn-bg-card\" x=\"" +
    fmt_num(min_x) +
    "\" y=\"" +
    fmt_num(min_y) +
    "\" width=\"" +
    fmt_num(vb_w) +
    "\" height=\"" +
    fmt_num(vb_h) +
    "\" rx=\"8\" fill=\"#ffffff\" stroke=\"#e2e8f0\" stroke-width=\"1\"/>",
  )

  // Legend header
  out.write_string(
    "<g class=\"bpmn-diff-legend\">" +
    "<text x=\"" +
    fmt_num(min_x + 14.0) +
    "\" y=\"" +
    fmt_num(min_y + 24.0) +
    "\" font-size=\"12\" font-weight=\"700\" fill=\"#0f172a\">BPMN Diff</text>" +
    "<rect x=\"" +
    fmt_num(min_x + 95.0) +
    "\" y=\"" +
    fmt_num(min_y + 13.0) +
    "\" width=\"12\" height=\"12\" rx=\"3\" fill=\"#dcfce7\" stroke=\"#16a34a\" stroke-width=\"1.5\"/>" +
    "<text x=\"" +
    fmt_num(min_x + 112.0) +
    "\" y=\"" +
    fmt_num(min_y + 23.0) +
    "\" font-size=\"11\" fill=\"#166534\">Added (" +
    plan.added_count.to_string() +
    ")</text>" +
    "<rect x=\"" +
    fmt_num(min_x + 195.0) +
    "\" y=\"" +
    fmt_num(min_y + 13.0) +
    "\" width=\"12\" height=\"12\" rx=\"3\" fill=\"#fee2e2\" stroke=\"#dc2626\" stroke-width=\"1.5\"/>" +
    "<text x=\"" +
    fmt_num(min_x + 212.0) +
    "\" y=\"" +
    fmt_num(min_y + 23.0) +
    "\" font-size=\"11\" fill=\"#991b1b\">Removed (" +
    plan.removed_count.to_string() +
    ")</text>" +
    "<rect x=\"" +
    fmt_num(min_x + 305.0) +
    "\" y=\"" +
    fmt_num(min_y + 13.0) +
    "\" width=\"12\" height=\"12\" rx=\"3\" fill=\"#fef3c7\" stroke=\"#d97706\" stroke-width=\"1.5\"/>" +
    "<text x=\"" +
    fmt_num(min_x + 322.0) +
    "\" y=\"" +
    fmt_num(min_y + 23.0) +
    "\" font-size=\"11\" fill=\"#92400e\">Modified (" +
    plan.modified_count.to_string() +
    ")</text></g>",
  )

  let anim_dur = @cmp.maximum(2.0, 5.0 / options.animation.speed)
  let anim_iter = if options.animation.repeat { "infinite" } else { "1 forwards" }

  // Emit After nodes (with Added fade-in / Modified highlight)
  for node in scene_b.nodes {
    let dk = kind_by_id.get(node.id).unwrap_or("unchanged")
    let css = if mode == Autoplay && !options.animation.reduced_motion {
      if dk == "added" {
        "animation:" + pfx + "-fadein " + fmt_num(anim_dur) + "s ease-in-out " + anim_iter
      } else {
        ""
      }
    } else {
      ""
    }
    emit_scene_node(out, node, mode, options, pfx, Some(dk), css)
  }

  // Emit Removed nodes from Before (red fade-out)
  for node in scene_a.nodes {
    if kind_by_id.get(node.id) == Some("removed") {
      let css = if mode == Autoplay && !options.animation.reduced_motion {
        "animation:" + pfx + "-fadeout " + fmt_num(anim_dur) + "s ease-in-out " + anim_iter
      } else {
        "opacity:0.45"
      }
      emit_scene_node(out, node, mode, options, pfx, Some("removed"), css)
    }
  }

  // Emit After edges + Removed edges
  for edge in scene_b.edges {
    let dk = kind_by_id.get(edge.id).unwrap_or("unchanged")
    emit_scene_edge(
      out,
      edge,
      pfx,
      Some(dk),
      mode == Autoplay && !options.animation.reduced_motion && dk == "added",
    )
  }
  for edge in scene_a.edges {
    if kind_by_id.get(edge.id) == Some("removed") {
      emit_scene_edge(out, edge, pfx, Some("removed"), false)
    }
  }

  if mode == Interactive {
    out.write_string("<g class=\"bpmn-token-layer\"></g>")
    out.write_string("<g class=\"bpmn-overlay-layer\"></g>")
    out.write_string("<g class=\"bpmn-hud-layer\"></g>")
    let meta_json = build_embedded_metadata_json(scene_b, options, None, [])
    out.write_string(
      "<metadata class=\"bpmn-mbt-data\">" +
      xml_escape(meta_json.stringify()) +
      "</metadata>",
    )
    out.write_string(
      "<script type=\"application/ecmascript\"><![CDATA[\n" +
      embedded_interactive_runtime_js(pfx) +
      "\n]]></script>",
    )
  }

  out.write_string("</svg>")
  out.to_string()
}
