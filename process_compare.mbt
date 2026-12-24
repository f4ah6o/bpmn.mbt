///|
#derive(ToJson)
pub struct ProcessMetrics {
  tasks : Int32
  human_tasks : Int32
  automatic_tasks : Int32
  subprocesses : Int32
  gateways : Int32
  events : Int32
  lanes : Int32
  pools : Int32
  lane_handoffs : Int32
  pool_handoffs : Int32
  system_handoffs : Int32
  data_objects : Int32
  paper_objects : Int32
  electronic_objects : Int32
  data_stores : Int32
  approvals : Int32
  reentries : Int32
  prints : Int32
  scans : Int32
  systems : Array[String]
}

///|
#derive(ToJson)
pub struct MetricsDiff {
  as_is : ProcessMetrics
  to_be : ProcessMetrics
  delta : Map[String, Int32]
}

///|
#derive(ToJson)
pub struct ProcessCorrespondence {
  as_is : Array[String]
  to_be : Array[String]
  source : String
  kind : String
  tags : Array[String]
  note : String
}

///|
#derive(ToJson)
pub struct SuggestedMapping {
  as_is : Array[String]
  to_be : Array[String]
  score : Double
  confidence : String
  suggested_kind : String
  reasons : Array[String]
}

///|
#derive(ToJson)
pub struct LaneEffortSummary {
  lane : String
  as_is_minutes : Double
  to_be_minutes : Double
  delta_minutes : Double
}

///|
#derive(ToJson)
pub struct EffortSummary {
  enabled : Bool
  currency : String
  monthly_volume : Double
  hourly_rate : Double
  as_is_minutes_per_case : Double
  to_be_minutes_per_case : Double
  saved_minutes_per_case : Double
  as_is_hours_per_month : Double
  to_be_hours_per_month : Double
  saved_hours_per_month : Double
  as_is_cost_per_month : Double
  to_be_cost_per_month : Double
  saved_cost_per_month : Double
  saved_cost_per_year : Double
  by_lane : Array[LaneEffortSummary]
}

///|
#derive(ToJson)
pub struct TransitionRisk {
  code : String
  severity : String
  element_id : String
  message : String
}

///|
#derive(ToJson)
pub struct ManualUpdateItem {
  id : String
  name : String
  lane : String
  reason : String
  as_is_ids : Array[String]
}

///|
#derive(ToJson)
pub struct ProcessComparison {
  metrics : MetricsDiff
  correspondences : Array[ProcessCorrespondence]
  suggested_mappings : Array[SuggestedMapping]
  effort : EffortSummary
  summary : Map[String, Int32]
  transition_risks : Array[TransitionRisk]
  manual_updates : Array[ManualUpdateItem]
  diagnostics : Array[Diagnostic]
}

///|
fn pc_build_input(doc : Document, config : Json?) -> FlowInput {
  let f : FlowInput = {
    lanes: [],
    owners: {},
    elements: {},
    order: [],
    pools: {},
    edges: [],
    metadata: {},
    blocked: {},
    issues: [],
  }
  f.collect(doc.tree.root, "", "", "", "")
  if config is Some(c) {
    match c {
      Null => ()
      _ => f.config(c)
    }
  }
  f.prepare()
  f
}

///|
fn pc_documentation(el : @tree.Element) -> String {
  let parts : Array[String] = []
  for child in el.children() {
    if child.uri == @model.bpmn && child.name_part == "documentation" {
      let text = child.text().trim().to_owned()
      if text != "" {
        parts.push(text)
      }
    }
  }
  parts.join("\n")
}

///|
fn pc_normalize_label(s : String) -> String {
  let trimmed = s.trim().to_owned()
  let out = StringBuilder()
  let mut prev_space = false
  for ch in trimmed {
    let code = ch.to_int()
    if ch == ' ' || ch == '\t' || ch == '\n' || ch == '\r' {
      if !prev_space {
        out.write_char(' ')
        prev_space = true
      }
    } else {
      prev_space = false
      if code >= 65 && code <= 90 {
        out.write_char(Int::unsafe_to_char(code + 32))
      } else {
        out.write_char(ch)
      }
    }
  }
  out.to_string()
}

///|
fn pc_round2(v : Double) -> Double {
  let scaled = v * 100.0
  let rounded = if scaled >= 0.0 {
    (scaled + 0.5).to_int64().to_double()
  } else {
    (scaled - 0.5).to_int64().to_double()
  }
  rounded / 100.0
}

///|
fn pc_json_number(value : Json, fallback : Double) -> Double {
  match value {
    Number(n, ..) => n
    _ => fallback
  }
}

///|
fn pc_bigrams(s : String) -> Array[String] {
  let chars : Array[Char] = []
  for ch in pc_normalize_label(s) {
    if ch != ' ' && ch != '_' && ch != '-' && ch != '/' && ch != '・' {
      chars.push(ch)
    }
  }
  if chars.length() == 0 {
    return []
  }
  if chars.length() == 1 {
    let sb = StringBuilder()
    sb.write_char(chars[0])
    return [sb.to_string()]
  }
  let out : Array[String] = []
  for i = 0; i + 1 < chars.length(); i = i + 1 {
    let sb = StringBuilder()
    sb.write_char(chars[i])
    sb.write_char(chars[i + 1])
    out.push(sb.to_string())
  }
  out
}

///|
fn pc_label_similarity(a : String, b : String) -> Double {
  let ga = pc_bigrams(a)
  let gb = pc_bigrams(b)
  if ga.length() == 0 || gb.length() == 0 {
    return 0.0
  }
  let counts : Map[String, Int] = {}
  for g in ga {
    counts[g] = counts.get(g).unwrap_or(0) + 1
  }
  let mut inter = 0
  for g in gb {
    let c = counts.get(g).unwrap_or(0)
    if c > 0 {
      inter += 1
      counts[g] = c - 1
    }
  }
  (2.0 * inter.to_double()) / (ga.length() + gb.length()).to_double()
}

///|
fn pc_is_system_lane(f : FlowInput, lane_id : String) -> Bool {
  f.lanes.any(fn(l) { l.id == lane_id && l.system })
}

///|
fn pc_is_automatic_task(f : FlowInput, id : String) -> Bool {
  let k = f.kind(id)
  if !bf_task(k) {
    return false
  }
  if k == "serviceTask" || k == "scriptTask" || k == "businessRuleTask" {
    return true
  }
  let lane_id = f.owners.get(id).unwrap_or("")
  pc_is_system_lane(f, lane_id)
}

///|
fn pc_lane_name(f : FlowInput, id : String) -> String {
  let lane_id = f.owners.get(id).unwrap_or("")
  for l in f.lanes {
    if l.id == lane_id {
      return l.name
    }
  }
  lane_id
}

///|
fn pc_element_name(f : FlowInput, id : String) -> String {
  match f.elements.get(id) {
    Some(el) => el.get("name").unwrap_or(id)
    None => id
  }
}

///|
fn pc_push_unique(items : Array[String], value : String) -> Unit {
  if value != "" && !items.contains(value) {
    items.push(value)
  }
}

///|
fn pc_compute_metrics(f : FlowInput) -> ProcessMetrics {
  let mut tasks : Int32 = 0
  let mut human_tasks : Int32 = 0
  let mut automatic_tasks : Int32 = 0
  let mut subprocesses : Int32 = 0
  let mut gateways : Int32 = 0
  let mut events : Int32 = 0
  let mut data_objects : Int32 = 0
  let mut paper_objects : Int32 = 0
  let mut electronic_objects : Int32 = 0
  let mut data_stores : Int32 = 0
  let mut approvals : Int32 = 0
  let mut reentries : Int32 = 0
  let mut prints : Int32 = 0
  let mut scans : Int32 = 0
  let systems : Array[String] = []
  let pools : Array[String] = []

  for l in f.lanes {
    pc_push_unique(pools, l.pool)
  }

  for id in f.order {
    let k = f.kind(id)
    let op = f.field(id, "operation")
    let sys = f.field(id, "system")
    if sys != "" {
      pc_push_unique(systems, sys)
    }
    match op {
      "approve" => approvals += 1
      "reentry" => reentries += 1
      "print" => prints += 1
      "scan" => scans += 1
      _ => ()
    }
    if bf_task(k) {
      tasks += 1
      if pc_is_automatic_task(f, id) {
        automatic_tasks += 1
      } else {
        human_tasks += 1
      }
    } else if k == "subProcess" ||
      k == "callActivity" ||
      k == "transaction" ||
      k == "adHocSubProcess" {
      subprocesses += 1
    } else if k.has_suffix("Gateway") {
      gateways += 1
    } else if k.has_suffix("Event") {
      events += 1
    } else if k == "dataStoreReference" {
      data_stores += 1
    } else if bf_object(k) {
      data_objects += 1
      let medium = f.field(id, "medium")
      if medium == "paper" {
        paper_objects += 1
      } else if medium == "electronic" {
        electronic_objects += 1
      }
    }
  }

  let mut lane_handoffs : Int32 = 0
  let mut pool_handoffs : Int32 = 0
  let mut system_handoffs : Int32 = 0
  for e in f.edges {
    if e.kind == "sequenceFlow" {
      let src_lane = f.owners.get(e.source).unwrap_or("")
      let dst_lane = f.owners.get(e.target).unwrap_or("")
      if src_lane != "" && dst_lane != "" && src_lane != dst_lane {
        lane_handoffs += 1
      }
      let src_sys = f.field(e.source, "system")
      let dst_sys = f.field(e.target, "system")
      if src_sys != "" && dst_sys != "" && src_sys != dst_sys {
        system_handoffs += 1
      }
    } else if e.kind == "messageFlow" {
      pool_handoffs += 1
    }
  }

  systems.sort()
  {
    tasks,
    human_tasks,
    automatic_tasks,
    subprocesses,
    gateways,
    events,
    lanes: f.lanes.length(),
    pools: pools.length(),
    lane_handoffs,
    pool_handoffs,
    system_handoffs,
    data_objects,
    paper_objects,
    electronic_objects,
    data_stores,
    approvals,
    reentries,
    prints,
    scans,
    systems,
  }
}

///|
pub fn process_metrics(
  doc : Document,
  options~ : Json = Json::empty_object(),
) -> ProcessMetrics {
  let config = match @schema.get(options, "config") {
    Null => None
    value => Some(value)
  }
  let f = pc_build_input(doc, config)
  pc_compute_metrics(f)
}

///|
fn pc_metrics_delta(
  as_is : ProcessMetrics,
  to_be : ProcessMetrics,
) -> Map[String, Int32] {
  {
    "tasks": to_be.tasks - as_is.tasks,
    "human_tasks": to_be.human_tasks - as_is.human_tasks,
    "automatic_tasks": to_be.automatic_tasks - as_is.automatic_tasks,
    "subprocesses": to_be.subprocesses - as_is.subprocesses,
    "gateways": to_be.gateways - as_is.gateways,
    "events": to_be.events - as_is.events,
    "lanes": to_be.lanes - as_is.lanes,
    "pools": to_be.pools - as_is.pools,
    "lane_handoffs": to_be.lane_handoffs - as_is.lane_handoffs,
    "pool_handoffs": to_be.pool_handoffs - as_is.pool_handoffs,
    "system_handoffs": to_be.system_handoffs - as_is.system_handoffs,
    "data_objects": to_be.data_objects - as_is.data_objects,
    "paper_objects": to_be.paper_objects - as_is.paper_objects,
    "electronic_objects": to_be.electronic_objects - as_is.electronic_objects,
    "data_stores": to_be.data_stores - as_is.data_stores,
    "approvals": to_be.approvals - as_is.approvals,
    "reentries": to_be.reentries - as_is.reentries,
    "prints": to_be.prints - as_is.prints,
    "scans": to_be.scans - as_is.scans,
  }
}

///|
fn pc_family(kind : String) -> String {
  if bf_task(kind) ||
    kind == "subProcess" ||
    kind == "callActivity" ||
    kind == "transaction" ||
    kind == "adHocSubProcess" {
    "activity"
  } else if bf_object(kind) || kind == "dataStoreReference" {
    "data"
  } else if kind.has_suffix("Gateway") {
    "gateway"
  } else if kind.has_suffix("Event") {
    "event"
  } else {
    ""
  }
}

///|
fn pc_comparable(f : FlowInput, id : String) -> Bool {
  let fam = pc_family(f.kind(id))
  fam == "activity" || fam == "data"
}

///|
fn pc_set_equal(a : Array[String], b : Array[String]) -> Bool {
  a.length() == b.length() && a.all(fn(x) { b.contains(x) })
}

///|
fn pc_classify_pair(
  before : FlowInput,
  after : FlowInput,
  as_is_ids : Array[String],
  to_be_ids : Array[String],
  explicit_kind : String,
) -> (String, Array[String]) {
  let tags : Array[String] = []
  let mut before_human : Int32 = 0
  let mut before_auto : Int32 = 0
  let mut after_human : Int32 = 0
  let mut after_auto : Int32 = 0
  let mut before_paper = false
  let mut after_electronic = false
  let mut before_reentry = false
  let mut after_reentry = false
  let mut before_print = false
  let mut after_print = false
  let mut before_scan = false
  let mut after_scan = false
  let mut before_approve = false
  let mut after_approve = false
  let before_lanes : Array[String] = []
  let after_lanes : Array[String] = []
  let before_systems : Array[String] = []
  let after_systems : Array[String] = []
  let before_docs : Array[String] = []
  let after_docs : Array[String] = []

  for id in as_is_ids {
    if bf_task(before.kind(id)) {
      if pc_is_automatic_task(before, id) {
        before_auto += 1
      } else {
        before_human += 1
      }
    }
    if before.field(id, "medium") == "paper" {
      before_paper = true
    }
    match before.field(id, "operation") {
      "reentry" => before_reentry = true
      "print" => before_print = true
      "scan" => before_scan = true
      "approve" => before_approve = true
      _ => ()
    }
    pc_push_unique(before_lanes, pc_normalize_label(pc_lane_name(before, id)))
    pc_push_unique(before_systems, before.field(id, "system"))
    if before.elements.get(id) is Some(el) {
      let d = pc_documentation(el)
      if d != "" {
        before_docs.push(d)
      }
    }
  }

  for id in to_be_ids {
    if bf_task(after.kind(id)) {
      if pc_is_automatic_task(after, id) {
        after_auto += 1
      } else {
        after_human += 1
      }
    }
    if after.field(id, "medium") == "electronic" {
      after_electronic = true
    }
    match after.field(id, "operation") {
      "reentry" => after_reentry = true
      "print" => after_print = true
      "scan" => after_scan = true
      "approve" => after_approve = true
      _ => ()
    }
    pc_push_unique(after_lanes, pc_normalize_label(pc_lane_name(after, id)))
    pc_push_unique(after_systems, after.field(id, "system"))
    if after.elements.get(id) is Some(el) {
      let d = pc_documentation(el)
      if d != "" {
        after_docs.push(d)
      }
    }
  }

  if before_human > 0 && after_auto > before_auto && after_human < before_human {
    pc_push_unique(tags, "automated")
  } else if before_auto > 0 &&
    after_human > before_human &&
    after_auto < before_auto {
    pc_push_unique(tags, "manualized")
  }
  if (before_paper && after_electronic) ||
    (before_print && !after_print) ||
    (before_scan && !after_scan) {
    pc_push_unique(tags, "paperless")
  }
  if before_reentry && !after_reentry {
    pc_push_unique(tags, "reentry-eliminated")
  }
  if before_print && !after_print {
    pc_push_unique(tags, "print-eliminated")
  }
  if before_scan && !after_scan {
    pc_push_unique(tags, "scan-eliminated")
  }
  if before_approve != after_approve {
    pc_push_unique(tags, "approval-changed")
  }
  if !pc_set_equal(before_lanes, after_lanes) {
    pc_push_unique(tags, "lane-shift")
  }
  if !pc_set_equal(before_systems, after_systems) {
    pc_push_unique(tags, "system-changed")
  }
  if before_docs != after_docs {
    pc_push_unique(tags, "documentation-changed")
  }

  let mut renamed = false
  let mut kind_changed = false
  if as_is_ids.length() == 1 && to_be_ids.length() == 1 {
    let a = as_is_ids[0]
    let b = to_be_ids[0]
    if pc_normalize_label(pc_element_name(before, a)) !=
      pc_normalize_label(pc_element_name(after, b)) {
      renamed = true
      pc_push_unique(tags, "renamed")
    }
    if before.kind(a) != after.kind(b) {
      kind_changed = true
    }
  }

  let inferred = if tags.contains("automated") {
    "automated"
  } else if tags.contains("manualized") {
    "manualized"
  } else if tags.contains("paperless") &&
    as_is_ids.length() == 1 &&
    to_be_ids.length() == 1 {
    "digitized"
  } else if as_is_ids.length() > 1 && to_be_ids.length() == 1 {
    "consolidated"
  } else if as_is_ids.length() == 1 && to_be_ids.length() > 1 {
    "split"
  } else if as_is_ids.length() > 1 && to_be_ids.length() > 1 {
    "replaced"
  } else if tags.contains("lane-shift") && !renamed && !kind_changed {
    "transferred"
  } else if tags.length() > 0 || kind_changed {
    "modified"
  } else {
    "unchanged"
  }

  let kind = if explicit_kind != "" { explicit_kind } else { inferred }
  (kind, tags)
}

///|
fn pc_neighbors(f : FlowInput, id : String, outgoing : Bool) -> Array[String] {
  let out : Array[String] = []
  for e in f.edges {
    if e.kind == "sequenceFlow" {
      if outgoing && e.source == id {
        pc_push_unique(out, e.target)
      } else if !outgoing && e.target == id {
        pc_push_unique(out, e.source)
      }
    }
  }
  out
}

///|
fn pc_neighbor_matches(
  before : FlowInput,
  after : FlowInput,
  a_neighbors : Array[String],
  b_neighbors : Array[String],
  matched_partners : Map[String, Array[String]],
) -> Bool {
  for na in a_neighbors {
    if b_neighbors.contains(na) {
      return true
    }
    match matched_partners.get(na) {
      Some(partners) =>
        for p in partners {
          if b_neighbors.contains(p) {
            return true
          }
        }
      None => ()
    }
    let norm_a = pc_normalize_label(pc_element_name(before, na))
    if norm_a != "" {
      for nb in b_neighbors {
        if norm_a == pc_normalize_label(pc_element_name(after, nb)) {
          return true
        }
      }
    }
  }
  false
}

///|
fn pc_suggest_mappings(
  before : FlowInput,
  after : FlowInput,
  correspondences : Array[ProcessCorrespondence],
  unmatched_before : Array[String],
  unmatched_after : Array[String],
  min_score : Double,
) -> Array[SuggestedMapping] {
  if unmatched_before.length() == 0 || unmatched_after.length() == 0 {
    return []
  }
  let matched_partners : Map[String, Array[String]] = {}
  for c in correspondences {
    if c.as_is.length() > 0 && c.to_be.length() > 0 {
      for a in c.as_is {
        if !matched_partners.contains(a) {
          matched_partners[a] = []
        }
        for b in c.to_be {
          pc_push_unique(matched_partners[a], b)
        }
      }
    }
  }

  let candidates : Array[SuggestedMapping] = []
  for a_id in unmatched_before {
    let fam_a = pc_family(before.kind(a_id))
    let name_a = pc_element_name(before, a_id)
    let lane_a = pc_normalize_label(pc_lane_name(before, a_id))
    let op_a = before.field(a_id, "operation")
    let preds_a = pc_neighbors(before, a_id, false)
    let succs_a = pc_neighbors(before, a_id, true)
    let human_a = bf_task(before.kind(a_id)) &&
      !pc_is_automatic_task(before, a_id)

    for b_id in unmatched_after {
      if pc_family(after.kind(b_id)) != fam_a {
        continue
      }
      let name_b = pc_element_name(after, b_id)
      let lane_b = pc_normalize_label(pc_lane_name(after, b_id))
      let op_b = after.field(b_id, "operation")
      let preds_b = pc_neighbors(after, b_id, false)
      let succs_b = pc_neighbors(after, b_id, true)
      let auto_b = bf_task(after.kind(b_id)) && pc_is_automatic_task(after, b_id)

      let label_sim = pc_label_similarity(name_a, name_b)
      let pred_match = pc_neighbor_matches(
        before, after, preds_a, preds_b, matched_partners,
      )
      let succ_match = pc_neighbor_matches(
        before, after, succs_a, succs_b, matched_partners,
      )
      let same_lane = lane_a != "" && lane_a == lane_b
      let same_op = op_a != "" && op_a == op_b
      let same_kind = before.kind(a_id) == after.kind(b_id)

      let mut score = label_sim * 0.50
      let reasons : Array[String] = []
      if label_sim >= 0.30 {
        reasons.push("similar-label")
      }
      if pred_match {
        score += 0.125
        reasons.push("same-predecessor")
      }
      if succ_match {
        score += 0.125
        reasons.push("same-successor")
      }
      if same_lane {
        score += 0.10
        reasons.push("same-lane")
      }
      if same_op {
        score += 0.15
        reasons.push("same-operation")
      } else if same_kind {
        score += 0.08
        reasons.push("same-kind")
      }
      if human_a && auto_b && (label_sim >= 0.25 || pred_match || succ_match) {
        score += 0.07
        reasons.push("automation-candidate")
      }
      if score > 1.0 {
        score = 1.0
      }
      let rounded = pc_round2(score)
      if rounded >= min_score {
        let confidence = if rounded >= 0.70 {
          "high"
        } else if rounded >= 0.50 {
          "medium"
        } else {
          "low"
        }
        let (suggested_kind, _) = pc_classify_pair(
          before,
          after,
          [a_id],
          [b_id],
          "",
        )
        candidates.push({
          as_is: [a_id],
          to_be: [b_id],
          score: rounded,
          confidence,
          suggested_kind,
          reasons,
        })
      }
    }
  }

  // Deterministic sort: highest score first, then As-Is ID, then To-Be ID
  candidates.sort_by(fn(x, y) {
    if x.score > y.score {
      -1
    } else if x.score < y.score {
      1
    } else {
      let c1 = x.as_is[0].compare(y.as_is[0])
      if c1 != 0 {
        c1
      } else {
        x.to_be[0].compare(y.to_be[0])
      }
    }
  })

  // Greedy 1-to-1 selection
  let used_a : Map[String, Bool] = {}
  let used_b : Map[String, Bool] = {}
  let selected : Array[SuggestedMapping] = []
  for cand in candidates {
    let a_id = cand.as_is[0]
    let b_id = cand.to_be[0]
    if !used_a.contains(a_id) && !used_b.contains(b_id) {
      used_a[a_id] = true
      used_b[b_id] = true
      selected.push(cand)
    }
  }
  selected
}

///|
fn pc_compute_effort(
  before : FlowInput,
  after : FlowInput,
  effort_json : Json,
) -> EffortSummary {
  guard effort_json is Object(_) else {
    return {
      enabled: false,
      currency: "JPY",
      monthly_volume: 0.0,
      hourly_rate: 0.0,
      as_is_minutes_per_case: 0.0,
      to_be_minutes_per_case: 0.0,
      saved_minutes_per_case: 0.0,
      as_is_hours_per_month: 0.0,
      to_be_hours_per_month: 0.0,
      saved_hours_per_month: 0.0,
      as_is_cost_per_month: 0.0,
      to_be_cost_per_month: 0.0,
      saved_cost_per_month: 0.0,
      saved_cost_per_year: 0.0,
      by_lane: [],
    }
  }
  let monthly_volume = pc_json_number(
    @schema.get(effort_json, "monthlyVolume"),
    100.0,
  )
  let hourly_rate = pc_json_number(
    @schema.get(effort_json, "hourlyRate"),
    3000.0,
  )
  let currency_raw = @schema.string(@schema.get(effort_json, "currency"))
  let currency = if currency_raw != "" { currency_raw } else { "JPY" }
  let default_human = pc_json_number(
    @schema.get(effort_json, "defaultHumanMinutes"),
    10.0,
  )
  let default_auto = pc_json_number(
    @schema.get(effort_json, "defaultAutoMinutes"),
    0.5,
  )
  let as_is_overrides = @schema.get(effort_json, "asIsMinutes")
  let to_be_overrides = @schema.get(effort_json, "toBeMinutes")

  let lane_order : Array[String] = []
  let lane_before : Map[String, Double] = {}
  let lane_after : Map[String, Double] = {}

  let mut as_is_total = 0.0
  for id in before.order {
    if !bf_task(before.kind(id)) {
      continue
    }
    let fallback = if pc_is_automatic_task(before, id) {
      default_auto
    } else {
      default_human
    }
    let mins = pc_json_number(@schema.get(as_is_overrides, id), fallback)
    as_is_total += mins
    let lname_raw = pc_lane_name(before, id)
    let lname = if lname_raw != "" { lname_raw } else { "(Unassigned)" }
    pc_push_unique(lane_order, lname)
    lane_before[lname] = lane_before.get(lname).unwrap_or(0.0) + mins
  }

  let mut to_be_total = 0.0
  for id in after.order {
    if !bf_task(after.kind(id)) {
      continue
    }
    let fallback = if pc_is_automatic_task(after, id) {
      default_auto
    } else {
      default_human
    }
    let mins = pc_json_number(@schema.get(to_be_overrides, id), fallback)
    to_be_total += mins
    let lname_raw = pc_lane_name(after, id)
    let lname = if lname_raw != "" { lname_raw } else { "(Unassigned)" }
    pc_push_unique(lane_order, lname)
    lane_after[lname] = lane_after.get(lname).unwrap_or(0.0) + mins
  }

  let by_lane : Array[LaneEffortSummary] = []
  for lname in lane_order {
    let bm = pc_round2(lane_before.get(lname).unwrap_or(0.0))
    let am = pc_round2(lane_after.get(lname).unwrap_or(0.0))
    by_lane.push({
      lane: lname,
      as_is_minutes: bm,
      to_be_minutes: am,
      delta_minutes: pc_round2(am - bm),
    })
  }

  let as_is_min = pc_round2(as_is_total)
  let to_be_min = pc_round2(to_be_total)
  let saved_min = pc_round2(as_is_total - to_be_total)
  let as_is_hours = pc_round2(as_is_total * monthly_volume / 60.0)
  let to_be_hours = pc_round2(to_be_total * monthly_volume / 60.0)
  let saved_hours = pc_round2((as_is_total - to_be_total) * monthly_volume / 60.0)
  let as_is_cost = pc_round2(as_is_hours * hourly_rate)
  let to_be_cost = pc_round2(to_be_hours * hourly_rate)
  let saved_cost = pc_round2(as_is_cost - to_be_cost)
  let saved_year = pc_round2(saved_cost * 12.0)

  {
    enabled: true,
    currency,
    monthly_volume: pc_round2(monthly_volume),
    hourly_rate: pc_round2(hourly_rate),
    as_is_minutes_per_case: as_is_min,
    to_be_minutes_per_case: to_be_min,
    saved_minutes_per_case: saved_min,
    as_is_hours_per_month: as_is_hours,
    to_be_hours_per_month: to_be_hours,
    saved_hours_per_month: saved_hours,
    as_is_cost_per_month: as_is_cost,
    to_be_cost_per_month: to_be_cost,
    saved_cost_per_month: saved_cost,
    saved_cost_per_year: saved_year,
    by_lane,
  }
}

///|
fn pc_transition_risks(
  before : FlowInput,
  after : FlowInput,
  before_metrics : ProcessMetrics,
  after_metrics : ProcessMetrics,
) -> Array[TransitionRisk] {
  let risks : Array[TransitionRisk] = []

  // Detect dropped data outputs (DataObject / DataStore written in As-Is but not in To-Be).
  let after_outputs : Array[String] = []
  for e in after.edges {
    if e.kind == "dataOutputAssociation" {
      pc_push_unique(after_outputs, e.target)
      pc_push_unique(
        after_outputs,
        pc_normalize_label(pc_element_name(after, e.target)),
      )
    }
  }
  let seen_dropped_output : Array[String] = []
  for e in before.edges {
    if e.kind == "dataOutputAssociation" {
      let target = e.target
      let norm = pc_normalize_label(pc_element_name(before, target))
      if !after_outputs.contains(target) &&
        !after_outputs.contains(norm) &&
        !seen_dropped_output.contains(target) {
        seen_dropped_output.push(target)
        risks.push({
          code: "dropped-data-output",
          severity: "warning",
          element_id: target,
          message: "Data output '" +
          pc_element_name(before, target) +
          "' is produced in As-Is but not written in To-Be.",
        })
      }
    }
  }

  // Detect dropped message flows (external communication removed).
  let after_messages : Array[String] = []
  for e in after.edges {
    if e.kind == "messageFlow" {
      pc_push_unique(after_messages, e.id)
      let label = pc_normalize_label(e.name)
      if label != "" {
        pc_push_unique(after_messages, label)
      }
    }
  }
  for e in before.edges {
    if e.kind == "messageFlow" {
      let label = pc_normalize_label(e.name)
      if !after_messages.contains(e.id) &&
        (label == "" || !after_messages.contains(label)) {
        risks.push({
          code: "dropped-message-flow",
          severity: "warning",
          element_id: e.id,
          message: "Message flow '" +
          (if e.name != "" { e.name } else { e.id }) +
          "' exists in As-Is but is absent in To-Be.",
        })
      }
    }
  }

  // Detect newly introduced or dropped systems.
  for sys in after_metrics.systems {
    if !before_metrics.systems.contains(sys) {
      risks.push({
        code: "new-system",
        severity: "info",
        element_id: sys,
        message: "System '" +
        sys +
        "' is newly introduced in To-Be (check integration and provisioning).",
      })
    }
  }
  for sys in before_metrics.systems {
    if !after_metrics.systems.contains(sys) {
      risks.push({
        code: "dropped-system",
        severity: "info",
        element_id: sys,
        message: "System '" +
        sys +
        "' is no longer referenced in To-Be (check decommissioning).",
      })
    }
  }

  // Detect lanes newly accessing a system in To-Be.
  let before_access : Array[String] = []
  for id in before.order {
    let sys = before.field(id, "system")
    if sys != "" {
      let lane = pc_normalize_label(pc_lane_name(before, id))
      pc_push_unique(before_access, lane + "::" + sys)
    }
  }
  let seen_access : Array[String] = []
  for id in after.order {
    let sys = after.field(id, "system")
    if sys != "" {
      let lane_raw = pc_lane_name(after, id)
      let key = pc_normalize_label(lane_raw) + "::" + sys
      if !before_access.contains(key) && !seen_access.contains(key) {
        seen_access.push(key)
        risks.push({
          code: "new-system-access",
          severity: "info",
          element_id: id,
          message: "Lane '" +
          lane_raw +
          "' newly interacts with system '" +
          sys +
          "' in To-Be (review access permissions).",
        })
      }
    }
  }

  risks
}

///|
fn pc_manual_updates(
  after : FlowInput,
  correspondences : Array[ProcessCorrespondence],
) -> Array[ManualUpdateItem] {
  let items : Array[ManualUpdateItem] = []
  let seen : Array[String] = []
  for c in correspondences {
    for id in c.to_be {
      if seen.contains(id) {
        continue
      }
      if !bf_task(after.kind(id)) || pc_is_automatic_task(after, id) {
        continue
      }
      let reason = if c.kind == "added" {
        "added"
      } else if c.tags.contains("lane-shift") {
        "lane-shift"
      } else if c.tags.contains("documentation-changed") {
        "documentation-changed"
      } else if [
          "modified", "split", "consolidated", "replaced", "manualized", "digitized",
        ].contains(c.kind) {
        "modified"
      } else {
        ""
      }
      if reason != "" {
        seen.push(id)
        items.push({
          id,
          name: pc_element_name(after, id),
          lane: pc_lane_name(after, id),
          reason,
          as_is_ids: c.as_is,
        })
      }
    }
  }
  items
}

///|
pub fn compare_processes(
  as_is : Document,
  to_be : Document,
  options~ : Json = Json::empty_object(),
) -> ProcessComparison {
  let as_is_config = match @schema.get(options, "asIsConfig") {
    Null => None
    value => Some(value)
  }
  let to_be_config = match @schema.get(options, "toBeConfig") {
    Null => None
    value => Some(value)
  }
  let match_by_label = match @schema.get(options, "matchByLabel") {
    False => false
    _ => true
  }
  let suggest_min_score = pc_json_number(
    @schema.get(options, "suggestMinScore"),
    0.35,
  )

  let before = pc_build_input(as_is, as_is_config)
  let after = pc_build_input(to_be, to_be_config)
  let diagnostics : Array[Diagnostic] = []
  for issue in before.issues {
    diagnostics.push(issue)
  }
  for issue in after.issues {
    diagnostics.push(issue)
  }

  let before_metrics = pc_compute_metrics(before)
  let after_metrics = pc_compute_metrics(after)
  let metrics : MetricsDiff = {
    as_is: before_metrics,
    to_be: after_metrics,
    delta: pc_metrics_delta(before_metrics, after_metrics),
  }

  let correspondences : Array[ProcessCorrespondence] = []
  let matched_before : Map[String, Bool] = {}
  let matched_after : Map[String, Bool] = {}

  let valid_kinds = [
    "", "unchanged", "modified", "automated", "manualized", "digitized", "consolidated",
    "split", "replaced", "transferred", "removed", "added",
  ]

  // 1. Explicit correspondences from options.mapping
  match @schema.get(options, "mapping") {
    Null => ()
    Array(entries) =>
      for entry in entries {
        guard entry is Object(_) else {
          diagnostics.push(
            @model.diagnostic(
              "invalid-compare-mapping",
              "Mapping entry must be an object.",
              severity="error",
            ),
          )
          continue
        }
        let raw_before = @schema.array(@schema.get(entry, "asIs")).map(
          @schema.string,
        )
        let raw_after = @schema.array(@schema.get(entry, "toBe")).map(
          @schema.string,
        )
        let explicit_kind = @schema.string(@schema.get(entry, "kind"))
        let note = @schema.string(@schema.get(entry, "note"))
        if !valid_kinds.contains(explicit_kind) {
          diagnostics.push(
            @model.diagnostic(
              "invalid-compare-mapping",
              "Unknown correspondence kind: " + explicit_kind,
              severity="error",
            ),
          )
          continue
        }
        if raw_before.length() == 0 && raw_after.length() == 0 {
          diagnostics.push(
            @model.diagnostic(
              "invalid-compare-mapping",
              "Mapping entry must reference at least one As-Is or To-Be element.",
              severity="error",
            ),
          )
          continue
        }
        let mut ok = true
        for id in raw_before {
          if !before.elements.contains(id) {
            diagnostics.push(
              @model.diagnostic(
                "invalid-compare-mapping",
                "Unknown As-Is element ID in mapping: " + id,
                element_id=id,
                severity="error",
              ),
            )
            ok = false
          }
        }
        for id in raw_after {
          if !after.elements.contains(id) {
            diagnostics.push(
              @model.diagnostic(
                "invalid-compare-mapping",
                "Unknown To-Be element ID in mapping: " + id,
                element_id=id,
                severity="error",
              ),
            )
            ok = false
          }
        }
        if !ok {
          continue
        }
        for id in raw_before {
          if matched_before.contains(id) {
            diagnostics.push(
              @model.diagnostic(
                "duplicate-compare-mapping",
                "As-Is element '" + id + "' appears in multiple mapping entries.",
                element_id=id,
                severity="warning",
              ),
            )
          }
          matched_before[id] = true
        }
        for id in raw_after {
          if matched_after.contains(id) {
            diagnostics.push(
              @model.diagnostic(
                "duplicate-compare-mapping",
                "To-Be element '" + id + "' appears in multiple mapping entries.",
                element_id=id,
                severity="warning",
              ),
            )
          }
          matched_after[id] = true
        }
        if raw_before.length() > 0 && raw_after.length() == 0 {
          correspondences.push({
            as_is: raw_before,
            to_be: [],
            source: "explicit",
            kind: if explicit_kind != "" {
              explicit_kind
            } else {
              "removed"
            },
            tags: [],
            note,
          })
        } else if raw_before.length() == 0 && raw_after.length() > 0 {
          correspondences.push({
            as_is: [],
            to_be: raw_after,
            source: "explicit",
            kind: if explicit_kind != "" {
              explicit_kind
            } else {
              "added"
            },
            tags: [],
            note,
          })
        } else {
          let (kind, tags) = pc_classify_pair(
            before, after, raw_before, raw_after, explicit_kind,
          )
          correspondences.push({
            as_is: raw_before,
            to_be: raw_after,
            source: "explicit",
            kind,
            tags,
            note,
          })
        }
      }
    _ =>
      diagnostics.push(
        @model.diagnostic(
          "invalid-compare-mapping",
          "Expected mapping to be an array.",
          severity="error",
        ),
      )
  }

  // 2. Automatic exact-ID matching for remaining comparable elements
  for id in before.order {
    if matched_before.contains(id) || !pc_comparable(before, id) {
      continue
    }
    if !matched_after.contains(id) &&
      after.order.contains(id) &&
      pc_family(before.kind(id)) == pc_family(after.kind(id)) {
      matched_before[id] = true
      matched_after[id] = true
      let (kind, tags) = pc_classify_pair(before, after, [id], [id], "")
      correspondences.push({
        as_is: [id],
        to_be: [id],
        source: "id",
        kind,
        tags,
        note: "",
      })
    }
  }

  // 3. Automatic unique normalized-label matching (when enabled)
  if match_by_label {
    let before_labels : Map[String, Array[String]] = {}
    let after_labels : Map[String, Array[String]] = {}
    for id in before.order {
      if matched_before.contains(id) || !pc_comparable(before, id) {
        continue
      }
      let norm = pc_normalize_label(pc_element_name(before, id))
      if norm == "" {
        continue
      }
      let key = pc_family(before.kind(id)) + "::" + norm
      if !before_labels.contains(key) {
        before_labels[key] = []
      }
      before_labels[key].push(id)
    }
    for id in after.order {
      if matched_after.contains(id) || !pc_comparable(after, id) {
        continue
      }
      let norm = pc_normalize_label(pc_element_name(after, id))
      if norm == "" {
        continue
      }
      let key = pc_family(after.kind(id)) + "::" + norm
      if !after_labels.contains(key) {
        after_labels[key] = []
      }
      after_labels[key].push(id)
    }
    for id in before.order {
      if matched_before.contains(id) || !pc_comparable(before, id) {
        continue
      }
      let norm = pc_normalize_label(pc_element_name(before, id))
      if norm == "" {
        continue
      }
      let key = pc_family(before.kind(id)) + "::" + norm
      if before_labels.get(key).map(fn(a) { a.length() }).unwrap_or(0) == 1 &&
        after_labels.get(key).map(fn(a) { a.length() }).unwrap_or(0) == 1 {
        let target = after_labels[key][0]
        if !matched_after.contains(target) {
          matched_before[id] = true
          matched_after[target] = true
          let (kind, tags) = pc_classify_pair(
            before,
            after,
            [id],
            [target],
            "",
          )
          correspondences.push({
            as_is: [id],
            to_be: [target],
            source: "label",
            kind,
            tags,
            note: "",
          })
        }
      }
    }
  }

  // 4. Unmatched removed / added comparable elements
  let unmatched_before : Array[String] = []
  let unmatched_after : Array[String] = []
  for id in before.order {
    if matched_before.contains(id) || !pc_comparable(before, id) {
      continue
    }
    unmatched_before.push(id)
    let tags : Array[String] = []
    match before.field(id, "operation") {
      "reentry" => pc_push_unique(tags, "reentry-eliminated")
      "print" => {
        pc_push_unique(tags, "print-eliminated")
        pc_push_unique(tags, "paperless")
      }
      "scan" => {
        pc_push_unique(tags, "scan-eliminated")
        pc_push_unique(tags, "paperless")
      }
      "approve" => pc_push_unique(tags, "approval-changed")
      _ => ()
    }
    if before.field(id, "medium") == "paper" {
      pc_push_unique(tags, "paperless")
    }
    correspondences.push({
      as_is: [id],
      to_be: [],
      source: "unmatched",
      kind: "removed",
      tags,
      note: "",
    })
  }
  for id in after.order {
    if matched_after.contains(id) || !pc_comparable(after, id) {
      continue
    }
    unmatched_after.push(id)
    let tags : Array[String] = []
    if after.field(id, "operation") == "approve" {
      pc_push_unique(tags, "approval-changed")
    }
    correspondences.push({
      as_is: [],
      to_be: [id],
      source: "unmatched",
      kind: "added",
      tags,
      note: "",
    })
  }

  // 5. Heuristic correspondence suggestions for remaining unmatched elements
  let suggested_mappings = pc_suggest_mappings(
    before, after, correspondences, unmatched_before, unmatched_after, suggest_min_score,
  )

  // 6. Effort & cost simulation (when options.effort is provided)
  let effort = pc_compute_effort(before, after, @schema.get(options, "effort"))

  // 7. Summary counts by kind
  let summary : Map[String, Int32] = {
    "unchanged": 0,
    "modified": 0,
    "automated": 0,
    "manualized": 0,
    "digitized": 0,
    "consolidated": 0,
    "split": 0,
    "replaced": 0,
    "transferred": 0,
    "removed": 0,
    "added": 0,
  }
  for c in correspondences {
    if summary.contains(c.kind) {
      summary[c.kind] += 1
    } else {
      summary[c.kind] = 1
    }
  }

  let transition_risks = pc_transition_risks(
    before, after, before_metrics, after_metrics,
  )
  let manual_updates = pc_manual_updates(after, correspondences)

  {
    metrics,
    correspondences,
    suggested_mappings,
    effort,
    summary,
    transition_risks,
    manual_updates,
    diagnostics,
  }
}

///|
fn pc_signed(v : Int32) -> String {
  if v > 0 {
    "+" + v.to_string()
  } else {
    v.to_string()
  }
}

///|
fn pc_md_cell(s : String) -> String {
  s.replace_all(old="|", new="\\|").replace_all(old="\n", new=" ")
}

///|
pub fn render_comparison_markdown(report : ProcessComparison) -> String {
  let s = StringBuilder()
  let a = report.metrics.as_is
  let b = report.metrics.to_be
  s.write_string("# As-Is vs To-Be Process Comparison\n\n")
  s.write_string("## Metrics Summary\n\n")
  s.write_string("| Metric | As-Is | To-Be | Delta |\n")
  s.write_string("| --- | ---: | ---: | ---: |\n")
  let rows : Array[(String, Int32, Int32)] = [
    ("Tasks (Total)", a.tasks, b.tasks),
    ("Human Tasks", a.human_tasks, b.human_tasks),
    ("Automatic Tasks", a.automatic_tasks, b.automatic_tasks),
    ("Lane Handoffs", a.lane_handoffs, b.lane_handoffs),
    ("Pool Handoffs", a.pool_handoffs, b.pool_handoffs),
    ("System Handoffs", a.system_handoffs, b.system_handoffs),
    ("Paper Objects", a.paper_objects, b.paper_objects),
    ("Electronic Objects", a.electronic_objects, b.electronic_objects),
    ("Approvals", a.approvals, b.approvals),
    ("Reentries", a.reentries, b.reentries),
    ("Prints", a.prints, b.prints),
    ("Scans", a.scans, b.scans),
  ]
  for row in rows {
    let (label, av, bv) = row
    s.write_string(
      "| " +
      label +
      " | " +
      av.to_string() +
      " | " +
      bv.to_string() +
      " | " +
      pc_signed(bv - av) +
      " |\n",
    )
  }

  if report.effort.enabled {
    let e = report.effort
    s.write_string("\n## Effort & Cost Estimate\n\n")
    s.write_string(
      "- Monthly volume: " +
      e.monthly_volume.to_string() +
      " cases / Hourly rate: " +
      e.hourly_rate.to_string() +
      " " +
      e.currency +
      "\n",
    )
    s.write_string(
      "- Per case: " +
      e.as_is_minutes_per_case.to_string() +
      " min -> " +
      e.to_be_minutes_per_case.to_string() +
      " min (saved " +
      e.saved_minutes_per_case.to_string() +
      " min)\n",
    )
    s.write_string(
      "- Monthly hours: " +
      e.as_is_hours_per_month.to_string() +
      " h -> " +
      e.to_be_hours_per_month.to_string() +
      " h (saved " +
      e.saved_hours_per_month.to_string() +
      " h)\n",
    )
    s.write_string(
      "- Monthly cost: " +
      e.as_is_cost_per_month.to_string() +
      " -> " +
      e.to_be_cost_per_month.to_string() +
      " " +
      e.currency +
      " (saved " +
      e.saved_cost_per_month.to_string() +
      " " +
      e.currency +
      "/mo, " +
      e.saved_cost_per_year.to_string() +
      " " +
      e.currency +
      "/yr)\n",
    )
  }

  s.write_string("\n## Element Correspondences\n\n")
  s.write_string("| As-Is | To-Be | Kind | Source | Tags | Note |\n")
  s.write_string("| --- | --- | --- | --- | --- | --- |\n")
  for c in report.correspondences {
    let left = if c.as_is.length() == 0 { "-" } else { c.as_is.join(", ") }
    let right = if c.to_be.length() == 0 { "-" } else { c.to_be.join(", ") }
    let tags = if c.tags.length() == 0 { "-" } else { c.tags.join(", ") }
    let note = if c.note == "" { "-" } else { pc_md_cell(c.note) }
    s.write_string(
      "| " +
      pc_md_cell(left) +
      " | " +
      pc_md_cell(right) +
      " | " +
      c.kind +
      " | " +
      c.source +
      " | " +
      pc_md_cell(tags) +
      " | " +
      note +
      " |\n",
    )
  }

  if report.suggested_mappings.length() > 0 {
    s.write_string("\n## Suggested Correspondences\n\n")
    s.write_string("| As-Is | To-Be | Score | Confidence | Suggested Kind | Reasons |\n")
    s.write_string("| --- | --- | ---: | --- | --- | --- |\n")
    for sg in report.suggested_mappings {
      s.write_string(
        "| " +
        pc_md_cell(sg.as_is.join(", ")) +
        " | " +
        pc_md_cell(sg.to_be.join(", ")) +
        " | " +
        sg.score.to_string() +
        " | " +
        sg.confidence +
        " | " +
        sg.suggested_kind +
        " | " +
        pc_md_cell(sg.reasons.join(", ")) +
        " |\n",
      )
    }
  }

  if report.transition_risks.length() > 0 {
    s.write_string("\n## Transition Risks & System Impacts\n\n")
    for r in report.transition_risks {
      s.write_string(
        "- **[" +
        r.severity +
        " / " +
        r.code +
        "]** `" +
        r.element_id +
        "`: " +
        r.message +
        "\n",
      )
    }
  }

  if report.manual_updates.length() > 0 {
    s.write_string("\n## Work Instruction Updates\n\n")
    s.write_string("| To-Be ID | Name | Lane | Reason | As-Is Refs |\n")
    s.write_string("| --- | --- | --- | --- | --- |\n")
    for m in report.manual_updates {
      let refs = if m.as_is_ids.length() == 0 {
        "-"
      } else {
        m.as_is_ids.join(", ")
      }
      s.write_string(
        "| " +
        pc_md_cell(m.id) +
        " | " +
        pc_md_cell(m.name) +
        " | " +
        pc_md_cell(m.lane) +
        " | " +
        m.reason +
        " | " +
        pc_md_cell(refs) +
        " |\n",
      )
    }
  }

  s.to_string()
}
