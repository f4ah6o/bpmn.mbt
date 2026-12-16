///|
fn check_store(doc : Document, store_id : String) -> Unit raise Failure {
  let store = required(doc, store_id)
  guard kind(store, "DataStore") && store.parent == Some(0) else {
    raise fail(
      "invalid-data-store",
      "Expected a definitions-level DataStore",
      id=store_id,
    )
  }
}

///|
fn ensure_store(
  doc : Document,
  store_id : String,
  name : String,
) -> Unit raise Failure {
  if doc.ids.contains(store_id) {
    check_store(doc, store_id)
    return
  }
  available(doc, store_id)
  let store = model_node("dataStore")
  store.set("id", store_id)
  if name != "" {
    store.set("name", name)
  }
  let root = doc.tree.root
  let index = root.content
    .search_by(item => {
      match item {
        @tree.Child(child) =>
          (child.uri == @model.bpmndi && child.name_part == "BPMNDiagram") ||
          (child.uri == @model.bpmn && child.name_part == "relationship")
        _ => false
      }
    })
    .unwrap_or(root.content.length())
  root.content.insert(index, @tree.Child(store))
}

///|
pub fn bind_data_store(
  doc : Document,
  entry : @model.Entry,
  store_id : String,
) -> Bool raise Failure {
  guard kind(entry, "DataStoreReference") else {
    raise fail(
      "invalid-data-store-reference",
      "Expected a DataStoreReference",
      id=id(entry),
    )
  }
  check_store(doc, store_id)
  if node_ref(doc, entry, "dataStoreRef") == store_id {
    return false
  }
  entry.node.set("dataStoreRef", store_id)
  true
}

///|
/// Process ioSpecification belongs to CallableElement, before auditing.
/// SubProcess inherits its IO from Activity after incoming and outgoing.
fn insert_visual_io(
  doc : Document,
  parent : @model.Entry,
  node : @tree.Element,
  key : String,
  input : Bool,
  set_index : Int32?,
) -> Unit raise Failure {
  let spec = match children_of(doc, parent, "InputOutputSpecification") {
    [existing] => existing.node
    [] => {
      let spec = model_node("ioSpecification")
      spec.append(model_node("inputSet"))
      spec.append(model_node("outputSet"))
      if kind(parent, "Process") {
        let content = parent.node.content
        let index = content
          .search_by(item => {
            match item {
              @tree.Child(child) =>
                child.uri == @model.bpmn &&
                !["documentation", "extensionElements", "supportedInterfaceRef"].contains(
                  child.name_part,
                )
              _ => false
            }
          })
          .unwrap_or(content.length())
        content.insert(index, @tree.Child(spec))
      } else {
        insert_io(parent.node, spec, "ioSpecification")
      }
      spec
    }
    _ => raise fail("invalid-data-port", "Ambiguous IO specification", id=key)
  }
  let role = if input { "dataInput" } else { "dataOutput" }
  let group = if input { "inputSet" } else { "outputSet" }
  let sets = spec.content.filter_map(item => {
    match item {
      @tree.Child(child) if child.uri == @model.bpmn && child.name_part == group =>
        Some(child)
      _ => None
    }
  })
  let set = match set_index {
    Some(index) if index >= 0 && index < sets.length() => sets[index]
    None if sets.length() == 1 => sets[0]
    _ =>
      raise fail(
        "invalid-data-port",
        "Choose a unique IO set using ioSetIndex",
        id=key,
      )
  }
  insert_io(spec, node, role)
  let ref_node = model_node(role + "Refs")
  ref_node.set_text(key)
  insert_io(set, ref_node, role + "Refs")
}
