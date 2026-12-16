///|
fn invalid_element_args() -> @model.Failure {
  issue("invalid-model-element", "Invalid semantic model command")
}

///|
fn element_string(args : Json, key : String) -> String? raise @model.Failure {
  guard args is Object(fields) else { raise invalid_element_args() }
  match fields.get(key) {
    None => None
    Some(String(value)) => Some(value)
    _ => raise invalid_element_args()
  }
}

///|
fn element_list(args : Json, key : String) -> Array[Json] raise @model.Failure {
  guard args is Object(fields) else { raise invalid_element_args() }
  match fields.get(key) {
    None => []
    Some(Array(values)) => values
    _ => raise invalid_element_args()
  }
}

///|
fn model_element_arg(
  args : Json,
  depth : Int32,
) -> @bpmn.ModelElement raise @model.Failure {
  guard depth <= 512 &&
    args is Object(fields) &&
    element_string(args, "tag") is Some(tag) else {
    raise invalid_element_args()
  }
  for key, _ in fields {
    if !["tag", "attributes", "children", "text", "xsiType"].contains(key) {
      raise invalid_element_args()
    }
  }
  let attributes = Map([])
  if fields.get("attributes") is Some(attrs) {
    guard attrs is Object(pairs) else { raise invalid_element_args() }
    for key, value in pairs {
      guard value is String(s) else { raise invalid_element_args() }
      attributes[key] = s
    }
  }
  let children = []
  for child in element_list(args, "children") {
    children.push(model_element_arg(child, depth + 1))
  }
  {
    tag,
    attributes,
    children,
    text: element_string(args, "text"),
    xsi_type: element_string(args, "xsiType"),
  }
}

///|
fn model_element_command(
  args : Json,
  create : Bool,
) -> @bpmn.Command raise @model.Failure {
  guard args is Object(fields) else { raise invalid_element_args() }
  let path = []
  for step in element_list(args, "path") {
    guard step is Object(data) && element_string(step, "tag") is Some(tag) else {
      raise invalid_element_args()
    }
    let offset = match data.get("index") {
      None => 0
      Some(Number(n, ..)) if n >= 0 &&
        n <= 2147483647.0 &&
        n.to_int().to_double() == n => n.to_int()
      _ => raise invalid_element_args()
    }
    path.push((tag, offset))
  }
  match element_string(args, "type") {
    Some("removeModelElement") => return RemoveModelElement(path~)
    Some("moveModelElement") => {
      guard fields.get("index") is Some(Number(n, ..)) &&
        n >= 0 &&
        n <= 2147483647.0 &&
        n.to_int().to_double() == n else {
        raise invalid_element_args()
      }
      return MoveModelElement(path~, index=n.to_int())
    }
    _ => ()
  }
  if create {
    let element = model_element_arg(@schema.get(args, "element"), 1)
    return CreateModelElement(
      parent=element_string(args, "parent"),
      path~,
      element~,
    )
  }
  let attributes = Map([])
  if fields.get("attributes") is Some(attrs) {
    guard attrs is Object(pairs) else { raise invalid_element_args() }
    for key, value in pairs {
      attributes[key] = match value {
        Null => None
        String(s) => Some(s)
        _ => raise invalid_element_args()
      }
    }
  }
  UpdateModelElement(
    id=element_string(args, "id"),
    path~,
    attributes~,
    text=element_string(args, "text"),
  )
}
