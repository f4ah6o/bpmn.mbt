///|
/// SVG Output Modes (M01 / M13)
#derive(Eq, ToJson)
pub(all) enum SvgMode {
  Static
  Autoplay
  Interactive
}

///|
/// Animation Kinds (M02 / M13)
#derive(Eq, ToJson)
pub(all) enum AnimationKind {
  ExpandCollapse
  ProcessPlayback
  PathHighlight
  Diff
  SemanticZoom
  GuidedTour
}

///|
/// Animation timing and playback configuration (M02)
#derive(Eq, ToJson)
pub(all) struct AnimationOptions {
  duration_ms : Int
  delay_ms : Int
  easing : String
  stagger_ms : Int
  repeat : Bool
  speed : Double
  reduced_motion : Bool
  kind : AnimationKind
}

///|
pub fn AnimationOptions::default() -> AnimationOptions {
  {
    duration_ms: 350,
    delay_ms: 0,
    easing: "ease-in-out",
    stagger_ms: 60,
    repeat: true,
    speed: 1.0,
    reduced_motion: false,
    kind: ExpandCollapse,
  }
}

///|
/// Independent display view state separated from BPMN XML / DI (M01)
#derive(Eq, ToJson)
pub(all) struct SvgViewState {
  expanded_subprocesses : Array[String]
  collapsed_pools : Array[String]
  collapsed_lanes : Array[String]
  expanded_procedure_groups : Array[String]
  focused_lanes : Array[String]
  focused_elements : Array[String]
  selected_elements : Array[String]
  highlighted_paths : Array[String]
  active_tokens : Array[String]
  zoom_level : Double
  detail_level : Int
  active_documentation : String?
  animation_state : String
}

///|
pub fn SvgViewState::default() -> SvgViewState {
  {
    expanded_subprocesses: [],
    collapsed_pools: [],
    collapsed_lanes: [],
    expanded_procedure_groups: [],
    focused_lanes: [],
    focused_elements: [],
    selected_elements: [],
    highlighted_paths: [],
    active_tokens: [],
    zoom_level: 1.0,
    detail_level: 2,
    active_documentation: None,
    animation_state: "idle",
  }
}

///|
/// Validated external link for an element (M10)
#derive(Eq, ToJson)
pub(all) struct SvgLink {
  label : String
  href : String
}

///|
/// Rich business manual metadata for an element (M09 / M10)
#derive(Eq, ToJson)
pub(all) struct SvgElementMeta {
  documentation : String
  procedures : Array[String]
  inputs : Array[String]
  outputs : Array[String]
  systems : Array[String]
  forms : Array[String]
  notes : Array[String]
  assignee : String
  department : String
  links : Array[SvgLink]
}

///|
pub fn SvgElementMeta::empty() -> SvgElementMeta {
  {
    documentation: "",
    procedures: [],
    inputs: [],
    outputs: [],
    systems: [],
    forms: [],
    notes: [],
    assignee: "",
    department: "",
    links: [],
  }
}

///|
/// Guided tour step definition (Section 18)
#derive(Eq, ToJson)
pub(all) struct TourStep {
  action : String
  target : String?
  duration_ms : Int
  label : String?
}

///|
/// Complete SVG rendering options (M01–M13)
#derive(ToJson)
pub(all) struct SvgOptions {
  mode : SvgMode
  diagram_id : String?
  animation : AnimationOptions
  view_state : SvgViewState
  expand_depth : Int?
  collapse_all : Bool
  dim_others : Bool
  collapse_others : Bool
  semantic_zoom : Bool
  zoom_thresholds : Array[Double]
  include_documentation : Bool
  include_links : Bool
  enable_external_links : Bool
  include_playback : Bool
  max_playback_steps : Int
  scenario : Map[String, String]
  metadata : Map[String, SvgElementMeta]
  tour_steps : Array[TourStep]
  instance_id : String
}

///|
pub fn SvgOptions::default() -> SvgOptions {
  {
    mode: Static,
    diagram_id: None,
    animation: AnimationOptions::default(),
    view_state: SvgViewState::default(),
    expand_depth: None,
    collapse_all: false,
    dim_others: false,
    collapse_others: false,
    semantic_zoom: false,
    zoom_thresholds: [0.35, 0.7, 1.25, 1.8],
    include_documentation: true,
    include_links: true,
    enable_external_links: true,
    include_playback: true,
    max_playback_steps: 100,
    scenario: Map([]),
    metadata: Map([]),
    tour_steps: [],
    instance_id: "",
  }
}

///|
/// Scene Graph Node (M01)
#derive(ToJson)
pub(all) struct SceneNode {
  id : String
  di_key : String
  bpmn_type : String
  kind : String
  label : String
  parent_scope : String?
  lane_id : String?
  pool_id : String?
  attached_to : String?
  children : Array[String]
  bounds : Bounds
  expanded_bounds : Bounds
  collapsed_bounds : Bounds
  label_bounds : Bounds?
  visible : Bool
  opacity : Double
  transform : String
  fill : String
  stroke : String
  symbol : String
  markers : Array[String]
  expanded : Bool
  collapsible : Bool
  pool_with_process : Bool
  horizontal : Bool
  marked : Bool
  throwing : Bool
  dashed : Bool
  depth : Int
  detail_level : Int
  z_order : Int
  focused : Bool
  dimmed : Bool
  collapsed_count : Int
  called_process : String?
  meta : SvgElementMeta
  incoming_ids : Array[String]
  outgoing_ids : Array[String]
}

///|
/// Scene Graph Edge (M01)
#derive(ToJson)
pub(all) struct SceneEdge {
  id : String
  di_key : String
  source_id : String?
  target_id : String?
  kind : String
  label : String
  points : Array[Point]
  label_bounds : Bounds?
  stroke : String
  marker : String
  visible : Bool
  opacity : Double
  proxy_source : String?
  proxy_target : String?
  condition_expr : String
  is_default : Bool
  highlighted : Bool
  handoff : Bool
}

///|
/// Complete Scene Graph intermediate representation (M01)
#derive(ToJson)
pub(all) struct SceneGraph {
  instance_id : String
  diagram_id : String?
  viewport : Bounds
  nodes : Array[SceneNode]
  edges : Array[SceneEdge]
  view_state : SvgViewState
  diagnostics : Array[Diagnostic]
}

///|
/// Validate external URL scheme (M10): allow https, http, mailto, or relative paths only.
pub fn is_safe_url(href : String) -> Bool {
  let trimmed = href.trim(chars=" \t\r\n").to_owned()
  if trimmed == "" {
    return false
  }
  let lower = trimmed.to_lower()
  if lower.has_prefix("javascript:") ||
    lower.has_prefix("data:") ||
    lower.has_prefix("vbscript:") ||
    lower.has_prefix("file:") {
    return false
  }
  lower.has_prefix("https://") ||
  lower.has_prefix("http://") ||
  lower.has_prefix("mailto:") ||
  lower.has_prefix("#") ||
  lower.has_prefix("/") ||
  lower.has_prefix("./") ||
  lower.has_prefix("../")
}

///|
fn compute_instance_id(doc : Document, explicit : String) -> String {
  if explicit != "" {
    return sanitize_svg_id(explicit)
  }
  let mut hash : UInt = 2166136261U
  for entry in doc.entries {
    let s = entry.id().unwrap_or(entry.kind)
    for c in s {
      hash = (hash ^ c.to_int().reinterpret_as_uint()) * 16777619U
    }
  }
  "bpmn-" + (hash % 1000000U).to_string()
}

///|
fn sanitize_svg_id(raw : String) -> String {
  let out = StringBuilder()
  for c in raw {
    if (c >= 'a' && c <= 'z') ||
      (c >= 'A' && c <= 'Z') ||
      (c >= '0' && c <= '9') ||
      c == '-' ||
      c == '_' {
      out.write_char(c)
    } else {
      out.write_char('_')
    }
  }
  let res = out.to_string()
  if res == "" { "bpmn-svg" } else { res }
}

///|
fn extract_documentation(entry : @model.Entry) -> String {
  let parts : Array[String] = []
  for child in entry.node.children() {
    if child.name_part == "documentation" {
      let text = child.text().trim(chars=" \t\r\n").to_owned()
      if text != "" {
        parts.push(text)
      }
    }
  }
  parts.join("\n")
}

///|
fn extract_condition_expression(entry : @model.Entry) -> String {
  for child in entry.node.children() {
    if child.name_part == "conditionExpression" {
      let text = child.text().trim(chars=" \t\r\n").to_owned()
      if text != "" {
        return text
      }
    }
  }
  ""
}

///|
fn extract_extension_meta(entry : @model.Entry) -> SvgElementMeta {
  let mut documentation = extract_documentation(entry)
  let procedures : Array[String] = []
  let inputs : Array[String] = []
  let outputs : Array[String] = []
  let systems : Array[String] = []
  let forms : Array[String] = []
  let notes : Array[String] = []
  let mut assignee = ""
  let mut department = ""
  let links : Array[SvgLink] = []
  for child in entry.node.children() {
    if child.name_part == "extensionElements" {
      for ext in child.children() {
        for attr in ext.attributes {
          match attr.name_part {
            "system" if attr.value != "" => systems.push(attr.value)
            "assignee" | "owner" | "role" if attr.value != "" && assignee == "" =>
              assignee = attr.value
            "department" if attr.value != "" && department == "" =>
              department = attr.value
            "form" | "document" if attr.value != "" => forms.push(attr.value)
            "note" if attr.value != "" => notes.push(attr.value)
            "href" | "url" if is_safe_url(attr.value) =>
              links.push({ label: ext.get("label").unwrap_or("Open link"), href: attr.value })
            _ => ()
          }
        }
        if ext.name_part == "properties" {
          for prop in ext.children() {
            let k = prop.get("name").unwrap_or("")
            let v = prop.get("value").unwrap_or(prop.text().trim(chars=" \t\r\n").to_owned())
            if v != "" {
              match k {
                "system" => systems.push(v)
                "assignee" | "role" => if assignee == "" { assignee = v }
                "department" => if department == "" { department = v }
                "procedure" | "step" => procedures.push(v)
                "input" => inputs.push(v)
                "output" => outputs.push(v)
                "form" => forms.push(v)
                "note" => notes.push(v)
                "documentation" => if documentation == "" { documentation = v }
                "url" | "href" => if is_safe_url(v) { links.push({ label: "Related Link", href: v }) }
                _ => ()
              }
            }
          }
        }
      }
    }
  }
  {
    documentation,
    procedures,
    inputs,
    outputs,
    systems,
    forms,
    notes,
    assignee,
    department,
    links,
  }
}

///|
fn merge_meta(
  base : SvgElementMeta,
  override_opt : SvgElementMeta?,
  enable_external_links : Bool,
) -> SvgElementMeta {
  let merged = match override_opt {
    None => base
    Some(o) => {
      documentation: if o.documentation != "" { o.documentation } else { base.documentation },
      procedures: if o.procedures.length() > 0 { o.procedures } else { base.procedures },
      inputs: if o.inputs.length() > 0 { o.inputs } else { base.inputs },
      outputs: if o.outputs.length() > 0 { o.outputs } else { base.outputs },
      systems: if o.systems.length() > 0 { o.systems } else { base.systems },
      forms: if o.forms.length() > 0 { o.forms } else { base.forms },
      notes: if o.notes.length() > 0 { o.notes } else { base.notes },
      assignee: if o.assignee != "" { o.assignee } else { base.assignee },
      department: if o.department != "" { o.department } else { base.department },
      links: if o.links.length() > 0 { o.links } else { base.links },
    }
  }
  let filtered_links = if enable_external_links {
    merged.links.filter(fn(l) { is_safe_url(l.href) })
  } else {
    []
  }
  { ..merged, links: filtered_links }
}

///|
fn bounds_contains_center(outer : Bounds, inner : Bounds) -> Bool {
  let cx = inner.x + inner.width / 2.0
  let cy = inner.y + inner.height / 2.0
  cx >= outer.x &&
  cx <= outer.x + outer.width &&
  cy >= outer.y &&
  cy <= outer.y + outer.height
}

///|
fn point_on_bounds_toward(b : Bounds, target : Point) -> Point {
  let cx = b.x + b.width / 2.0
  let cy = b.y + b.height / 2.0
  let dx = target.x - cx
  let dy = target.y - cy
  if dx == 0.0 && dy == 0.0 {
    return { x: b.x + b.width, y: cy }
  }
  if dx.abs() * b.height >= dy.abs() * b.width {
    if dx >= 0.0 {
      { x: b.x + b.width, y: cy }
    } else {
      { x: b.x, y: cy }
    }
  } else if dy >= 0.0 {
    { x: cx, y: b.y + b.height }
  } else {
    { x: cx, y: b.y }
  }
}

///|
fn orthogonal_route(start : Point, end : Point) -> Array[Point] {
  if (start.x - end.x).abs() < 1.0 || (start.y - end.y).abs() < 1.0 {
    [start, end]
  } else {
    let mid_x = (start.x + end.x) / 2.0
    [start, { x: mid_x, y: start.y }, { x: mid_x, y: end.y }, end]
  }
}

///|
fn is_subprocess_kind(bpmn_type : String, shape_kind : String) -> Bool {
  shape_kind == "subprocess" ||
  bpmn_type == "bpmn:SubProcess" ||
  bpmn_type == "bpmn:Transaction" ||
  bpmn_type == "bpmn:AdHocSubProcess"
}

///|
fn semantic_detail_level(kind : String, bpmn_type : String, depth : Int) -> Int {
  match kind {
    "pool" => 0
    "lane" => 1
    "subprocess" => if depth <= 1 { 1 } else { 2 }
    "start" | "end" => if depth == 0 { 0 } else { 2 }
    "data" | "store" | "annotation" | "group" => 3
    _ =>
      if bpmn_type == "bpmn:TextAnnotation" {
        3
      } else if depth >= 1 {
        3
      } else {
        2
      }
  }
}

///|
fn parse_svg_mode(s : String) -> SvgMode {
  match s.to_lower() {
    "autoplay" | "animated" => Autoplay
    "interactive" => Interactive
    _ => Static
  }
}

///|
fn parse_animation_kind(s : String) -> AnimationKind {
  match s.to_lower() {
    "process-playback" | "playback" | "token" => ProcessPlayback
    "path-highlight" | "path" | "conditional" => PathHighlight
    "diff" | "animated-diff" => Diff
    "semantic-zoom" | "zoom" => SemanticZoom
    "guided-tour" | "tour" => GuidedTour
    _ => ExpandCollapse
  }
}

///|
fn json_str(obj : Json, key : String) -> String? {
  match @schema.get(obj, key) {
    String(v) => Some(v)
    _ => None
  }
}

///|
fn json_bool(obj : Json, key : String) -> Bool? {
  match @schema.get(obj, key) {
    True => Some(true)
    False => Some(false)
    _ => None
  }
}

///|
fn json_num(obj : Json, key : String) -> Double? {
  match @schema.get(obj, key) {
    Number(v, ..) => Some(v)
    _ => None
  }
}

///|
fn json_str_array(obj : Json, key : String) -> Array[String] {
  match @schema.get(obj, key) {
    Array(items) => {
      let out : Array[String] = []
      for item in items {
        if item is String(s) {
          out.push(s)
        }
      }
      out
    }
    _ => []
  }
}

///|
/// Parse SvgOptions from JSON (used by CLI, JS ESM, Wasm-GC, and Browser Workbench)
pub fn parse_svg_options_json(json : Json) -> SvgOptions {
  let base = SvgOptions::default()
  let mode = match json_str(json, "mode") {
    Some(m) => parse_svg_mode(m)
    None =>
      match json_str(json, "animationMode") {
        Some(m) => parse_svg_mode(m)
        None => base.mode
      }
  }
  let diagram_id = json_str(json, "diagramId")
  let anim_obj = @schema.get(json, "animation")
  let anim_base = base.animation
  let anim_kind = match json_str(anim_obj, "kind") {
    Some(k) => parse_animation_kind(k)
    None =>
      match json_str(json, "kind") {
        Some(k) => parse_animation_kind(k)
        None => anim_base.kind
      }
  }
  let duration_ms = match json_num(anim_obj, "duration") {
    Some(v) => v.to_int()
    None =>
      match json_num(anim_obj, "durationMs") {
        Some(v) => v.to_int()
        None =>
          match json_num(json, "duration") {
            Some(v) => v.to_int()
            None => anim_base.duration_ms
          }
      }
  }
  let delay_ms = match json_num(anim_obj, "delay") {
    Some(v) => v.to_int()
    None => json_num(anim_obj, "delayMs").map(fn(v) { v.to_int() }).unwrap_or(anim_base.delay_ms)
  }
  let stagger_ms = json_num(anim_obj, "stagger").map(fn(v) { v.to_int() }).unwrap_or(anim_base.stagger_ms)
  let easing = json_str(anim_obj, "easing").unwrap_or(anim_base.easing)
  let repeat = json_bool(anim_obj, "repeat").unwrap_or(json_bool(json, "repeat").unwrap_or(anim_base.repeat))
  let speed = json_num(anim_obj, "speed").unwrap_or(json_num(json, "speed").unwrap_or(anim_base.speed))
  let reduced_motion = json_bool(anim_obj, "reducedMotion").unwrap_or(
    json_bool(json, "reducedMotion").unwrap_or(anim_base.reduced_motion),
  )
  let animation : AnimationOptions = {
    duration_ms: if duration_ms > 0 { duration_ms } else { 350 },
    delay_ms: if delay_ms >= 0 { delay_ms } else { 0 },
    easing,
    stagger_ms: if stagger_ms >= 0 { stagger_ms } else { 0 },
    repeat,
    speed: if speed > 0.0 { speed } else { 1.0 },
    reduced_motion,
    kind: anim_kind,
  }
  let view_obj = @schema.get(json, "viewState")
  let expanded_subprocesses = {
    let a = json_str_array(json, "expanded")
    if a.length() > 0 { a } else { json_str_array(view_obj, "expandedSubprocesses") }
  }
  let collapsed_pools = {
    let a = json_str_array(json, "collapsedPools")
    if a.length() > 0 { a } else { json_str_array(view_obj, "collapsedPools") }
  }
  let collapsed_lanes = {
    let a = json_str_array(json, "collapsedLanes")
    if a.length() > 0 { a } else { json_str_array(view_obj, "collapsedLanes") }
  }
  let focused_lanes = {
    let a = json_str_array(json, "focusedLanes")
    if a.length() > 0 { a } else { json_str_array(view_obj, "focusedLanes") }
  }
  let focused_elements = {
    let a = json_str_array(json, "focusedElements")
    if a.length() > 0 { a } else { json_str_array(view_obj, "focusedElements") }
  }
  let highlighted_paths = {
    let a = json_str_array(json, "highlightedPaths")
    if a.length() > 0 { a } else { json_str_array(view_obj, "highlightedPaths") }
  }
  let view_state : SvgViewState = {
    ..SvgViewState::default(),
    expanded_subprocesses,
    collapsed_pools,
    collapsed_lanes,
    focused_lanes,
    focused_elements,
    highlighted_paths,
    zoom_level: json_num(view_obj, "zoomLevel").unwrap_or(1.0),
    detail_level: json_num(view_obj, "detailLevel").map(fn(v) { v.to_int() }).unwrap_or(2),
    active_documentation: json_str(view_obj, "activeDocumentation"),
  }
  let scenario : Map[String, String] = Map([])
  match @schema.get(json, "scenario") {
    Object(obj) =>
      match obj.get("choices") {
        Some(Object(choices)) =>
          for k, v in choices {
            if v is String(s) {
              scenario[k] = s
            }
          }
        _ =>
          for k, v in obj {
            if v is String(s) {
              scenario[k] = s
            }
          }
      }
    _ => ()
  }
  let metadata : Map[String, SvgElementMeta] = Map([])
  let meta_root = match @schema.get(json, "metadata") {
    Object(m) =>
      match m.get("elements") {
        Some(elems) => elems
        None => Json::object(m)
      }
    _ => @schema.get(json, "elements")
  }
  match meta_root {
    Object(elems) =>
      for id, entry in elems {
        if entry is Object(_) {
          let links : Array[SvgLink] = []
          match @schema.get(entry, "links") {
            Array(items) =>
              for item in items {
                let href = json_str(item, "href").unwrap_or("")
                let label = json_str(item, "label").unwrap_or(href)
                if href != "" && is_safe_url(href) {
                  links.push({ label, href })
                }
              }
            _ => ()
          }
          metadata[id] = {
            documentation: json_str(entry, "documentation").unwrap_or(""),
            procedures: json_str_array(entry, "procedures"),
            inputs: json_str_array(entry, "inputs"),
            outputs: json_str_array(entry, "outputs"),
            systems: json_str_array(entry, "systems"),
            forms: json_str_array(entry, "forms"),
            notes: json_str_array(entry, "notes"),
            assignee: json_str(entry, "assignee").unwrap_or(""),
            department: json_str(entry, "department").unwrap_or(""),
            links,
          }
        }
      }
    _ => ()
  }
  let tour_steps : Array[TourStep] = []
  let tour_raw = match @schema.get(json, "tour") {
    Object(t) =>
      match t.get("steps") {
        Some(steps) => steps
        None => Json::null()
      }
    Array(_) as arr => arr
    _ => @schema.get(json, "steps")
  }
  match tour_raw {
    Array(items) =>
      for item in items {
        let action = json_str(item, "action").unwrap_or("")
        if action != "" {
          tour_steps.push({
            action,
            target: json_str(item, "target"),
            duration_ms: json_num(item, "duration").map(fn(v) { v.to_int() }).unwrap_or(800),
            label: json_str(item, "label"),
          })
        }
      }
    _ => ()
  }
  let zoom_thresholds = match @schema.get(json, "zoomThresholds") {
    Array(items) if items.length() == 4 => {
      let arr : Array[Double] = []
      for item in items {
        if item is Number(v, ..) {
          arr.push(v)
        }
      }
      if arr.length() == 4 { arr } else { base.zoom_thresholds }
    }
    _ => base.zoom_thresholds
  }
  {
    mode,
    diagram_id,
    animation,
    view_state,
    expand_depth: json_num(json, "expandDepth").map(fn(v) { v.to_int() }),
    collapse_all: json_bool(json, "collapseAll").unwrap_or(false),
    dim_others: json_bool(json, "dimOthers").unwrap_or(false),
    collapse_others: json_bool(json, "collapseOthers").unwrap_or(false),
    semantic_zoom: json_bool(json, "semanticZoom").unwrap_or(false),
    zoom_thresholds,
    include_documentation: json_bool(json, "documentation").unwrap_or(
      json_bool(json, "includeDocumentation").unwrap_or(true),
    ),
    include_links: json_bool(json, "links").unwrap_or(
      json_bool(json, "includeLinks").unwrap_or(true),
    ),
    enable_external_links: json_bool(json, "enableExternalLinks").unwrap_or(true),
    include_playback: json_bool(json, "playback").unwrap_or(
      json_bool(json, "includePlayback").unwrap_or(true),
    ),
    max_playback_steps: json_num(json, "maxPlaybackSteps")
      .map(fn(v) { v.to_int() })
      .unwrap_or(100),
    scenario,
    metadata,
    tour_steps,
    instance_id: json_str(json, "instanceId").unwrap_or(""),
  }
}

///|
/// Build Scene Graph from BPMN Document + SvgOptions without mutating the source Document (M01/M03/M04/M08/M09/M10/M11)
pub fn build_scene(
  doc : Document,
  options~ : SvgOptions = SvgOptions::default(),
) -> SceneGraph raise Failure {
  let working = doc.copy()
  let detailed = @render.draw_detailed(working, diagram_id?=options.diagram_id)
  let drawing = detailed.drawing
  let instance_id = compute_instance_id(working, options.instance_id)

  // Map semantic IDs to BPMN entries for hierarchy, documentation, lanes, boundary events, etc.
  let entry_by_id : Map[String, @model.Entry] = Map([])
  for entry in working.entries {
    if entry.id() is Some(eid) {
      entry_by_id[eid] = entry
    }
  }

  // Build lane ownership from flowNodeRef
  let lane_of_elem : Map[String, String] = Map([])
  let lane_name_by_id : Map[String, String] = Map([])
  let pool_of_process : Map[String, String] = Map([])
  let process_of_pool : Map[String, String] = Map([])
  let pool_name_by_id : Map[String, String] = Map([])
  let default_flow_of : Map[String, String] = Map([])
  let data_inputs_of : Map[String, Array[String]] = Map([])
  let data_outputs_of : Map[String, Array[String]] = Map([])

  for entry in working.entries {
    if entry.kind == "bpmn:Participant" {
      if entry.id() is Some(pid) {
        pool_name_by_id[pid] = @model_ops.attr(entry, "name")
        let proc_ref = @model_ops.node_ref(working, entry, "processRef")
        if proc_ref != "" {
          pool_of_process[proc_ref] = pid
          process_of_pool[pid] = proc_ref
        }
      }
    } else if entry.kind == "bpmn:Lane" {
      if entry.id() is Some(lid) {
        lane_name_by_id[lid] = @model_ops.attr(entry, "name")
        for child in entry.node.children() {
          if child.name_part == "flowNodeRef" {
            let target = child.text().trim(chars=" \t\r\n").to_owned()
            if target != "" {
              lane_of_elem[target] = lid
            }
          }
        }
      }
    } else {
      let def_flow = @model_ops.node_ref(working, entry, "default")
      if def_flow != "" {
        if entry.id() is Some(eid) {
          default_flow_of[eid] = def_flow
        }
      }
      if entry.id() is Some(eid) {
        for child in entry.node.children() {
          if child.name_part == "dataInputAssociation" {
            for sub in child.children() {
              if sub.name_part == "sourceRef" {
                let ref_id = sub.text().trim(chars=" \t\r\n").to_owned()
                if ref_id != "" {
                  let label = match entry_by_id.get(ref_id) {
                    Some(de) => {
                      let n = @model_ops.attr(de, "name")
                      if n != "" { n } else { ref_id }
                    }
                    None => ref_id
                  }
                  let arr = data_inputs_of.get(eid).unwrap_or([])
                  arr.push(label)
                  data_inputs_of[eid] = arr
                }
              }
            }
          } else if child.name_part == "dataOutputAssociation" {
            for sub in child.children() {
              if sub.name_part == "targetRef" {
                let ref_id = sub.text().trim(chars=" \t\r\n").to_owned()
                if ref_id != "" {
                  let label = match entry_by_id.get(ref_id) {
                    Some(de) => {
                      let n = @model_ops.attr(de, "name")
                      if n != "" { n } else { ref_id }
                    }
                    None => ref_id
                  }
                  let arr = data_outputs_of.get(eid).unwrap_or([])
                  arr.push(label)
                  data_outputs_of[eid] = arr
                }
              }
            }
          }
        }
      }
    }
  }

  // Incoming & outgoing sequence/message flows per element
  let incoming_map : Map[String, Array[String]] = Map([])
  let outgoing_map : Map[String, Array[String]] = Map([])
  for edge in drawing.edges {
    if edge.source_id is Some(src) {
      let arr = outgoing_map.get(src).unwrap_or([])
      arr.push(edge.id)
      outgoing_map[src] = arr
    }
    if edge.target_id is Some(tgt) {
      let arr = incoming_map.get(tgt).unwrap_or([])
      arr.push(edge.id)
      incoming_map[tgt] = arr
    }
  }

  // Build initial SceneNode list from shapes
  let nodes : Array[SceneNode] = []
  let node_index_by_id : Map[String, Int] = Map([])
  for i, shape in drawing.shapes {
    let di_key = detailed.shape_keys.get(i).unwrap_or(shape.di_id)
    let entry_opt = entry_by_id.get(shape.id)
    let bpmn_type = match entry_opt {
      Some(e) => e.kind
      None => "bpmn:" + shape.symbol
    }
    let parent_scope : String? = match entry_opt {
      Some(e) =>
        match e.parent {
          Some(pidx) => working.entries.get(pidx).bind(fn(p) { p.id() })
          None => None
        }
      None => None
    }
    let attached_to : String? = match entry_opt {
      Some(e) if e.kind == "bpmn:BoundaryEvent" => {
        let host = @model_ops.node_ref(working, e, "attachedToRef")
        if host != "" { Some(host) } else { None }
      }
      _ => None
    }
    let called_process : String? = match entry_opt {
      Some(e) if e.kind == "bpmn:CallActivity" => {
        let called = @model_ops.attr(e, "calledElement")
        if called != "" && entry_by_id.contains(called) {
          Some(called)
        } else {
          None
        }
      }
      _ => None
    }
    // Determine nesting depth via ancestor SubProcesses
    let mut depth = 0
    let mut cur_parent = parent_scope
    let mut guard_steps = 0
    while cur_parent is Some(pid) && guard_steps < 16 {
      guard_steps += 1
      match entry_by_id.get(pid) {
        Some(pe) => {
          if pe.kind == "bpmn:SubProcess" ||
            pe.kind == "bpmn:Transaction" ||
            pe.kind == "bpmn:AdHocSubProcess" {
            depth += 1
          }
          cur_parent = pe.parent.bind(fn(idx) {
            working.entries.get(idx).bind(fn(p) { p.id() })
          })
        }
        None => cur_parent = None
      }
    }
    let lane_id = lane_of_elem.get(shape.id)
    let pool_id : String? = if shape.kind == "pool" {
      Some(shape.id)
    } else {
      match parent_scope {
        Some(ps) => pool_of_process.get(ps)
        None => None
      }
    }
    let base_meta = match entry_opt {
      Some(e) => extract_extension_meta(e)
      None => SvgElementMeta::empty()
    }
    let enriched_meta : SvgElementMeta = {
      ..base_meta,
      inputs: if base_meta.inputs.length() > 0 {
        base_meta.inputs
      } else {
        data_inputs_of.get(shape.id).unwrap_or([])
      },
      outputs: if base_meta.outputs.length() > 0 {
        base_meta.outputs
      } else {
        data_outputs_of.get(shape.id).unwrap_or([])
      },
      department: if base_meta.department != "" {
        base_meta.department
      } else {
        match lane_id {
          Some(lid) => lane_name_by_id.get(lid).unwrap_or("")
          None =>
            match pool_id {
              Some(pid) => pool_name_by_id.get(pid).unwrap_or("")
              None => ""
            }
        }
      },
    }
    let final_meta = merge_meta(
      enriched_meta,
      options.metadata.get(shape.id),
      options.include_links && options.enable_external_links,
    )
    let b = public_bounds(shape.bounds)
    let is_sub = is_subprocess_kind(bpmn_type, shape.kind)
    let is_collapsible = is_sub ||
      shape.kind == "lane" ||
      (shape.kind == "pool" && shape.pool_with_process)
    let collapsed_b : Bounds = if is_sub {
      { x: b.x, y: b.y, width: 100.0, height: 80.0 }
    } else if shape.kind == "lane" || shape.kind == "pool" {
      if shape.horizontal {
        { x: b.x, y: b.y, width: b.width, height: 36.0 }
      } else {
        { x: b.x, y: b.y, width: 36.0, height: b.height }
      }
    } else {
      b
    }
    let z_order = match shape.kind {
      "pool" => 10
      "lane" => 20
      "group" => 25
      "subprocess" => 30 + depth * 5
      "boundary" => 90
      _ => 50 + depth * 5
    }
    let node : SceneNode = {
      id: shape.id,
      di_key,
      bpmn_type,
      kind: shape.kind,
      label: shape.label,
      parent_scope,
      lane_id,
      pool_id,
      attached_to,
      children: [],
      bounds: b,
      expanded_bounds: b,
      collapsed_bounds: collapsed_b,
      label_bounds: shape.label_bounds.map(public_bounds),
      visible: true,
      opacity: 1.0,
      transform: "",
      fill: shape.fill,
      stroke: shape.stroke,
      symbol: shape.symbol,
      markers: shape.markers,
      expanded: shape.expanded,
      collapsible: is_collapsible,
      pool_with_process: shape.pool_with_process,
      horizontal: shape.horizontal,
      marked: shape.marked,
      throwing: shape.throwing,
      dashed: shape.dashed,
      depth,
      detail_level: semantic_detail_level(shape.kind, bpmn_type, depth),
      z_order,
      focused: false,
      dimmed: false,
      collapsed_count: 0,
      called_process,
      meta: final_meta,
      incoming_ids: incoming_map.get(shape.id).unwrap_or([]),
      outgoing_ids: outgoing_map.get(shape.id).unwrap_or([]),
    }
    node_index_by_id[shape.id] = nodes.length()
    nodes.push(node)
  }

  // Populate parent -> children relationships (SubProcess children + Lane children + Pool children)
  for i in 0..<nodes.length() {
    let n = nodes[i]
    if n.parent_scope is Some(ps) && node_index_by_id.get(ps) is Some(pidx) {
      if pidx != i && !nodes[pidx].children.contains(n.id) {
        nodes[pidx].children.push(n.id)
      }
    }
    if n.lane_id is Some(lid) && node_index_by_id.get(lid) is Some(lidx) {
      if lidx != i && !nodes[lidx].children.contains(n.id) {
        nodes[lidx].children.push(n.id)
      }
    }
    // Geometric fallback for lanes/pools when flowNodeRef is absent
    if n.lane_id is None && n.kind != "pool" && n.kind != "lane" {
      for j in 0..<nodes.length() {
        if nodes[j].kind == "lane" && bounds_contains_center(nodes[j].bounds, n.bounds) {
          nodes[i] = { ..nodes[i], lane_id: Some(nodes[j].id) }
          if !nodes[j].children.contains(n.id) {
            nodes[j].children.push(n.id)
          }
          break
        }
      }
    }
  }

  // Build SceneEdge list
  let edges : Array[SceneEdge] = []
  for i, edge in drawing.edges {
    let di_key = detailed.edge_keys.get(i).unwrap_or(edge.id)
    let cond = match entry_by_id.get(edge.id) {
      Some(e) => extract_condition_expression(e)
      None => ""
    }
    let is_def = match edge.source_id {
      Some(src) => default_flow_of.get(src) == Some(edge.id)
      None => edge.marker == "default"
    }
    let handoff = match (edge.source_id, edge.target_id) {
      (Some(s), Some(t)) => {
        let sl = node_index_by_id.get(s).bind(fn(idx) { nodes[idx].lane_id })
        let tl = node_index_by_id.get(t).bind(fn(idx) { nodes[idx].lane_id })
        sl is Some(_) && tl is Some(_) && sl != tl
      }
      _ => edge.kind == "message"
    }
    edges.push({
      id: edge.id,
      di_key,
      source_id: edge.source_id,
      target_id: edge.target_id,
      kind: edge.kind,
      label: edge.label,
      points: edge.points.map(public_point),
      label_bounds: edge.label_bounds.map(public_bounds),
      stroke: edge.stroke,
      marker: edge.marker,
      visible: true,
      opacity: 1.0,
      proxy_source: None,
      proxy_target: None,
      condition_expr: cond,
      is_default: is_def,
      highlighted: options.view_state.highlighted_paths.contains(edge.id),
      handoff,
    })
  }

  // Apply M03: SubProcess collapse/expand state (non-destructive, deterministic)
  let collapsed_subprocesses : Map[String, Bool] = Map([])
  for i in 0..<nodes.length() {
    let n = nodes[i]
    if is_subprocess_kind(n.bpmn_type, n.kind) {
      let should_expand = if options.view_state.expanded_subprocesses.contains(n.id) {
        true
      } else if options.collapse_all {
        false
      } else if options.expand_depth is Some(max_d) {
        n.depth < max_d
      } else {
        n.expanded
      }
      if !should_expand {
        collapsed_subprocesses[n.id] = true
        nodes[i] = {
          ..n,
          expanded: false,
          bounds: n.collapsed_bounds,
          collapsed_count: n.children.length(),
        }
      } else {
        nodes[i] = { ..n, expanded: true, bounds: n.expanded_bounds }
      }
    }
  }

  // Hide descendants of collapsed SubProcesses and dock boundary events
  let hidden_by_container : Map[String, String] = Map([])
  for sub_id, _ in collapsed_subprocesses {
    let queue : Array[String] = []
    if node_index_by_id.get(sub_id) is Some(sidx) {
      for cid in nodes[sidx].children {
        queue.push(cid)
      }
      let mut q = 0
      while q < queue.length() {
        let cur = queue[q]
        q += 1
        hidden_by_container[cur] = sub_id
        if node_index_by_id.get(cur) is Some(cidx) {
          nodes[cidx] = { ..nodes[cidx], visible: false, opacity: 0.0 }
          for gc in nodes[cidx].children {
            if !hidden_by_container.contains(gc) {
              queue.push(gc)
            }
          }
        }
      }
      // Keep BoundaryEvents attached to this SubProcess docked to its collapsed border
      let cb = nodes[sidx].bounds
      for i in 0..<nodes.length() {
        if nodes[i].attached_to == Some(sub_id) {
          let bb = nodes[i].bounds
          let clamped_x = @cmp.minimum(
            @cmp.maximum(bb.x, cb.x - bb.width / 2.0),
            cb.x + cb.width - bb.width / 2.0,
          )
          let clamped_y = cb.y + cb.height - bb.height / 2.0
          nodes[i] = {
            ..nodes[i],
            bounds: { ..bb, x: clamped_x, y: clamped_y },
          }
        }
      }
    }
  }

  // Apply M08: Role / Department Focus
  let effective_collapsed_lanes : Array[String] = options.view_state.collapsed_lanes.copy()
  let has_focus = options.view_state.focused_lanes.length() > 0 ||
    options.view_state.focused_elements.length() > 0
  if has_focus {
    let focused_set : Map[String, Bool] = Map([])
    for id in options.view_state.focused_elements {
      focused_set[id] = true
    }
    for i in 0..<nodes.length() {
      let n = nodes[i]
      let in_focused_lane = match n.lane_id {
        Some(lid) => options.view_state.focused_lanes.contains(lid)
        None => false
      }
      let is_focused_lane = options.view_state.focused_lanes.contains(n.id)
      let in_focused_pool = match n.pool_id {
        Some(pid) => options.view_state.focused_lanes.contains(pid)
        None => false
      }
      let matches_dept = options.view_state.focused_lanes.any(fn(f) {
        n.meta.department == f || n.meta.assignee == f
      })
      if focused_set.contains(n.id) ||
        in_focused_lane ||
        is_focused_lane ||
        in_focused_pool ||
        matches_dept {
        nodes[i] = { ..n, focused: true, dimmed: false, opacity: 1.0 }
      } else if options.dim_others && n.kind != "pool" {
        nodes[i] = { ..n, focused: false, dimmed: true, opacity: 0.22 }
      }
      if options.collapse_others &&
        n.kind == "lane" &&
        !is_focused_lane &&
        !effective_collapsed_lanes.contains(n.id) {
        effective_collapsed_lanes.push(n.id)
      }
    }
  }

  // Apply M04: Collapsible Pool / Lane with proxy endpoints
  let y_shifts : Array[(Double, Double)] = []
  let mut total_lane_delta = 0.0
  for i in 0..<nodes.length() {
    let n = nodes[i]
    let is_collapsed_pool = n.kind == "pool" &&
      n.pool_with_process &&
      options.view_state.collapsed_pools.contains(n.id)
    let is_collapsed_lane = n.kind == "lane" &&
      effective_collapsed_lanes.contains(n.id)
    if is_collapsed_pool || is_collapsed_lane {
      let orig_y = n.bounds.y
      let orig_h = n.bounds.height
      let new_b : Bounds = if n.horizontal {
        { x: n.bounds.x, y: orig_y, width: n.bounds.width, height: 36.0 }
      } else {
        { x: n.bounds.x, y: orig_y, width: 36.0, height: orig_h }
      }
      let mut hidden_tasks = 0
      for j in 0..<nodes.length() {
        let child = nodes[j]
        let belongs = if is_collapsed_lane {
          child.lane_id == Some(n.id)
        } else {
          child.pool_id == Some(n.id) && child.id != n.id
        }
        if belongs && child.id != n.id {
          hidden_by_container[child.id] = n.id
          nodes[j] = { ..child, visible: false, opacity: 0.0 }
          if child.kind != "lane" && child.kind != "pool" {
            hidden_tasks += 1
          }
        }
      }
      nodes[i] = {
        ..n,
        expanded: false,
        bounds: new_b,
        collapsed_count: hidden_tasks,
      }
      if n.horizontal && orig_h > 36.0 {
        let delta = orig_h - 36.0
        y_shifts.push((orig_y + orig_h - 1.0, delta))
        if is_collapsed_lane {
          total_lane_delta += delta
        }
      }
    }
  }
  if y_shifts.length() > 0 {
    for i in 0..<nodes.length() {
      let n = nodes[i]
      if !n.visible {
        continue
      }
      if n.kind == "pool" && total_lane_delta > 0.0 && n.bounds.height > total_lane_delta + 36.0 {
        nodes[i] = {
          ..n,
          bounds: { ..n.bounds, height: n.bounds.height - total_lane_delta },
        }
        continue
      }
      let mut dy = 0.0
      for pair in y_shifts {
        let (threshold_y, delta) = pair
        if n.bounds.y >= threshold_y {
          dy += delta
        }
      }
      if dy > 0.0 {
        nodes[i] = {
          ..n,
          bounds: { ..n.bounds, y: n.bounds.y - dy },
          label_bounds: n.label_bounds.map(fn(lb) { { ..lb, y: lb.y - dy } }),
        }
      }
    }
  }

  // Reroute edges connected to hidden elements via collapsed containers (M03 / M04)
  for i in 0..<edges.length() {
    let e = edges[i]
    let src_proxy = e.source_id.bind(fn(s) { hidden_by_container.get(s) })
    let tgt_proxy = e.target_id.bind(fn(t) { hidden_by_container.get(t) })
    match (src_proxy, tgt_proxy) {
      (Some(sp), Some(tp)) if sp == tp =>
        // Completely inside collapsed container
        edges[i] = { ..e, visible: false, opacity: 0.0 }
      (Some(_), _) | (_, Some(_)) => {
        let eff_src = src_proxy.unwrap_or(e.source_id.unwrap_or(""))
        let eff_tgt = tgt_proxy.unwrap_or(e.target_id.unwrap_or(""))
        match (node_index_by_id.get(eff_src), node_index_by_id.get(eff_tgt)) {
          (Some(si), Some(ti)) => {
            let sb = nodes[si].bounds
            let tb = nodes[ti].bounds
            let t_center : Point = {
              x: tb.x + tb.width / 2.0,
              y: tb.y + tb.height / 2.0,
            }
            let s_center : Point = {
              x: sb.x + sb.width / 2.0,
              y: sb.y + sb.height / 2.0,
            }
            let p_start = point_on_bounds_toward(sb, t_center)
            let p_end = point_on_bounds_toward(tb, s_center)
            edges[i] = {
              ..e,
              points: orthogonal_route(p_start, p_end),
              proxy_source: src_proxy,
              proxy_target: tgt_proxy,
            }
          }
          _ => ()
        }
      }
      _ => {
        if y_shifts.length() > 0 {
          let mut shifted = false
          let pts : Array[Point] = []
          for p in e.points {
            let mut dy = 0.0
            for pair in y_shifts {
              let (threshold_y, delta) = pair
              if p.y >= threshold_y {
                dy += delta
              }
            }
            if dy > 0.0 {
              shifted = true
            }
            pts.push({ x: p.x, y: p.y - dy })
          }
          if shifted {
            edges[i] = { ..e, points: pts }
          }
        }
      }
    }
    // Apply dimming to edges if focus mode is active
    if has_focus && options.dim_others && edges[i].visible {
      let s_foc = e.source_id.bind(fn(s) { node_index_by_id.get(s) }).map(fn(idx) { nodes[idx].focused }).unwrap_or(false)
      let t_foc = e.target_id.bind(fn(t) { node_index_by_id.get(t) }).map(fn(idx) { nodes[idx].focused }).unwrap_or(false)
      if !s_foc && !t_foc {
        edges[i] = { ..edges[i], opacity: 0.2 }
      } else if s_foc != t_foc {
        edges[i] = { ..edges[i], handoff: true, highlighted: true, opacity: 1.0 }
      }
    }
  }

  // Recompute viewport bounds cleanly
  let mut viewport = public_bounds(drawing.viewport)
  let mut total_y_shift = 0.0
  for pair in y_shifts {
    total_y_shift += pair.1
  }
  if total_y_shift > 0.0 && viewport.height > total_y_shift + 60.0 {
    viewport = { ..viewport, height: viewport.height - total_y_shift }
  }

  {
    instance_id,
    diagram_id: drawing.diagram_id,
    viewport,
    nodes,
    edges,
    view_state: options.view_state,
    diagnostics: drawing.diagnostics,
  }
}
