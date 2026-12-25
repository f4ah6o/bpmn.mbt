///|
/// Versioned executable Process IR exported directly from the canonical BPMN
/// semantic model (`@model.Document`). Avoids regex/string parsing so XML
/// comments, CDATA sections, `>` in attributes, arbitrary namespace prefixes,
/// and multiple `<process>` definitions are handled faithfully.
pub let process_ir_version : String = "bpmn.mbt/process-ir@1"

///|
fn strip_bpmn_prefix(kind : String) -> String {
  if kind.has_prefix("bpmn:") {
    kind[5:].to_owned()
  } else {
    kind
  }
}

///|
fn opt_or(primary : String?, fallback : String?) -> String? {
  match primary {
    Some(_) => primary
    None => fallback
  }
}

///|
fn opt_string_json(value : String?) -> Json {
  match value {
    Some(s) => Json::string(s)
    None => Json::null()
  }
}

///|
fn opt_bool_json(value : Bool?) -> Json {
  match value {
    Some(b) => Json::boolean(b)
    None => Json::null()
  }
}

///|
fn string_array_json(items : Array[String]) -> Json {
  Json::array(items.map(s => Json::string(s)))
}

///|
fn diagnostic_to_json(diag : Diagnostic) -> Json {
  let obj : Map[String, Json] = Map([
    ("code", Json::string(diag.code)),
    ("message", Json::string(diag.message)),
    ("severity", Json::string(diag.severity)),
  ])
  if diag.element_id is Some(id) {
    obj["element_id"] = Json::string(id)
  }
  if diag.line is Some(line) {
    obj["line"] = Json::number(line.to_double())
  }
  if diag.column is Some(col) {
    obj["column"] = Json::number(col.to_double())
  }
  Json::object(obj)
}

///|
fn extract_extensions(entry : @model.Entry) -> Array[Json] {
  let result : Array[Json] = []
  for child in entry.node.children() {
    guard child.uri == @model.bpmn && child.name_part == "extensionElements" else {
      continue
    }
    for ext in child.children() {
      let attrs : Map[String, Json] = Map([])
      for a in ext.attributes {
        let key = if a.name_part != "" { a.name_part } else { a.qualified }
        attrs[key] = Json::string(a.value)
      }
      result.push(
        Json::object({
          "namespace": Json::string(ext.uri),
          "local_name": Json::string(ext.name_part),
          "attributes": Json::object(attrs),
          "text": Json::string(ext.text().trim().to_owned()),
        }),
      )
    }
  }
  result
}

///|
fn child_bpmn_text(element : @tree.Element, local_name : String) -> String? {
  for child in element.children() {
    if child.uri == @model.bpmn && child.name_part == local_name {
      return Some(child.text().trim().to_owned())
    }
  }
  None
}

///|
fn extract_event_definitions(
  doc : Document,
  entry : @model.Entry,
) -> Array[Json] {
  let result : Array[Json] = []
  for def in @graph.event_defs(doc, entry) {
    let kind = strip_bpmn_prefix(def.kind)
    let time_duration = child_bpmn_text(def.node, "timeDuration")
    let time_date = child_bpmn_text(def.node, "timeDate")
    let time_cycle = child_bpmn_text(def.node, "timeCycle")
    let message_ref = opt_or(
      doc.resolve_ref_attribute(def, "messageRef").bind(target => target.id()),
      def.node.get("messageRef"),
    )
    let signal_ref = opt_or(
      doc.resolve_ref_attribute(def, "signalRef").bind(target => target.id()),
      def.node.get("signalRef"),
    )
    let error_ref = opt_or(
      doc.resolve_ref_attribute(def, "errorRef").bind(target => target.id()),
      def.node.get("errorRef"),
    )
    result.push(
      Json::object({
        "kind": Json::string(kind),
        "time_duration": opt_string_json(time_duration),
        "time_date": opt_string_json(time_date),
        "time_cycle": opt_string_json(time_cycle),
        "message_ref": opt_string_json(message_ref),
        "signal_ref": opt_string_json(signal_ref),
        "error_ref": opt_string_json(error_ref),
      }),
    )
  }
  result
}

///|
fn extract_condition(
  flow : @model.Entry,
  inherited_language : String?,
) -> Json {
  for child in flow.node.children() {
    if child.uri == @model.bpmn && child.name_part == "conditionExpression" {
      let lang = opt_or(child.get("language"), inherited_language)
      return Json::object({
        "expression": Json::string(child.text().trim().to_owned()),
        "language": opt_string_json(lang),
      })
    }
  }
  Json::null()
}

///|
fn collect_lanes_from_set(
  doc : Document,
  lane_set : @model.Entry,
  lanes : Array[Json],
) -> Unit {
  for lane in doc.children(lane_set) {
    guard lane.kind == "bpmn:Lane" else { continue }
    let refs : Array[String] = []
    for ref_child in lane.node.children() {
      if ref_child.uri == @model.bpmn && ref_child.name_part == "flowNodeRef" {
        let target_id = ref_child.text().trim().to_owned()
        if target_id != "" {
          refs.push(target_id)
        }
      }
    }
    lanes.push(
      Json::object({
        "id": Json::string(lane.id().unwrap_or("")),
        "name": Json::string(lane.node.get("name").unwrap_or("")),
        "flow_node_refs": string_array_json(refs),
      }),
    )
    for sub in doc.children(lane) {
      if sub.kind == "bpmn:LaneSet" {
        collect_lanes_from_set(doc, sub, lanes)
      }
    }
  }
}

///|
fn extract_lanes(doc : Document, proc : @model.Entry) -> Array[Json] {
  let lanes : Array[Json] = []
  for child in doc.children(proc) {
    guard child.kind == "bpmn:LaneSet" else { continue }
    collect_lanes_from_set(doc, child, lanes)
  }
  lanes
}

///|
fn export_single_process(
  doc : Document,
  proc : @model.Entry,
  inherited_language : String?,
  include_extensions : Bool,
) -> Json {
  let incoming_by_node : Map[String, Array[String]] = Map([])
  let outgoing_by_node : Map[String, Array[String]] = Map([])
  let default_flow_by_node : Map[String, String] = Map([])
  let flow_entries : Array[@model.Entry] = []
  let node_entries : Array[@model.Entry] = []

  for child in doc.children(proc) {
    if child.kind == "bpmn:SequenceFlow" {
      flow_entries.push(child)
    } else if @model_ops.is_a(doc, child, "FlowNode") {
      node_entries.push(child)
      let node_id = child.id().unwrap_or("")
      let default_id = opt_or(
        doc.resolve_ref_attribute(child, "default").bind(target => target.id()),
        child.node.get("default"),
      ).unwrap_or("")
      if node_id != "" && default_id != "" {
        default_flow_by_node[node_id] = default_id
      }
    }
  }

  let flows_json : Array[Json] = []
  for flow in flow_entries {
    let flow_id = flow.id().unwrap_or("")
    let (src_entry, tgt_entry) = @graph.edge_endpoints(doc, flow)
    let source_id = opt_or(
      src_entry.bind(e => e.id()),
      flow.node.get("sourceRef"),
    ).unwrap_or("")
    let target_id = opt_or(
      tgt_entry.bind(e => e.id()),
      flow.node.get("targetRef"),
    ).unwrap_or("")
    if source_id != "" && flow_id != "" {
      let list = outgoing_by_node.get(source_id).unwrap_or([])
      list.push(flow_id)
      outgoing_by_node[source_id] = list
    }
    if target_id != "" && flow_id != "" {
      let list = incoming_by_node.get(target_id).unwrap_or([])
      list.push(flow_id)
      incoming_by_node[target_id] = list
    }
    let is_default = flow_id != "" &&
      default_flow_by_node.get(source_id) == Some(flow_id)
    flows_json.push(
      Json::object({
        "id": Json::string(flow_id),
        "name": Json::string(flow.node.get("name").unwrap_or("")),
        "source": Json::string(source_id),
        "target": Json::string(target_id),
        "is_default": Json::boolean(is_default),
        "condition": extract_condition(flow, inherited_language),
      }),
    )
  }

  let nodes_json : Array[Json] = []
  for node in node_entries {
    let node_id = node.id().unwrap_or("")
    let default_flow = default_flow_by_node.get(node_id).unwrap_or("")
    let incoming = incoming_by_node.get(node_id).unwrap_or([])
    let outgoing = outgoing_by_node.get(node_id).unwrap_or([])
    let attached_to_ref : String? = if node.kind == "bpmn:BoundaryEvent" {
      opt_or(
        doc
        .resolve_ref_attribute(node, "attachedToRef")
        .bind(target => target.id()),
        node.node.get("attachedToRef"),
      )
    } else {
      None
    }
    let cancel_activity : Bool? = if node.kind == "bpmn:BoundaryEvent" {
      match node.node.get("cancelActivity") {
        Some("false") | Some("0") => Some(false)
        _ => Some(true)
      }
    } else {
      None
    }
    let extensions = if include_extensions {
      extract_extensions(node)
    } else {
      []
    }
    nodes_json.push(
      Json::object({
        "id": Json::string(node_id),
        "kind": Json::string(strip_bpmn_prefix(node.kind)),
        "bpmn_type": Json::string(node.kind),
        "name": Json::string(node.node.get("name").unwrap_or("")),
        "default_flow": Json::string(default_flow),
        "incoming": string_array_json(incoming),
        "outgoing": string_array_json(outgoing),
        "event_definitions": Json::array(extract_event_definitions(doc, node)),
        "attached_to_ref": opt_string_json(attached_to_ref),
        "cancel_activity": opt_bool_json(cancel_activity),
        "extensions": Json::array(extensions),
      }),
    )
  }

  let is_executable = match proc.node.get("isExecutable") {
    Some(v) => v == "true" || v == "1"
    None => false
  }
  Json::object({
    "id": Json::string(proc.id().unwrap_or("")),
    "name": Json::string(proc.node.get("name").unwrap_or("")),
    "is_executable": Json::boolean(is_executable),
    "nodes": Json::array(nodes_json),
    "flows": Json::array(flows_json),
    "lanes": Json::array(extract_lanes(doc, proc)),
  })
}

///|
/// Export a versioned, deterministic executable Process IR JSON payload from a
/// parsed BPMN 2.0 `Document`.
pub fn export_process_ir(
  doc : Document,
  process_id? : String,
  include_extensions~ : Bool = true,
) -> Json raise Failure {
  let inherited_language = doc.tree.root.get("expressionLanguage")
  let processes : Array[Json] = []
  let mut matched_requested = false
  for entry in doc.entries {
    guard entry.kind == "bpmn:Process" else { continue }
    let pid = entry.id().unwrap_or("")
    match process_id {
      Some(requested) =>
        if pid != requested {
          continue
        } else {
          matched_requested = true
        }
      None => ()
    }
    processes.push(
      export_single_process(doc, entry, inherited_language, include_extensions),
    )
  }
  match process_id {
    Some(requested) if !matched_requested =>
      raise @model.Failure::Failure(
        @model.diagnostic(
          "unknown-process",
          "Process not found: " + requested,
          element_id=requested,
        ),
      )
    _ => ()
  }
  let diagnostics = Json::array(validate_semantics(doc).map(diagnostic_to_json))
  Json::object({
    "ir_version": Json::string(process_ir_version),
    "definitions_id": Json::string(doc.tree.root.get("id").unwrap_or("")),
    "expression_language": opt_string_json(inherited_language),
    "processes": Json::array(processes),
    "diagnostics": diagnostics,
  })
}
