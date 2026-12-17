///|
/// Extract only declared expression-valued BPMN properties. Traversal
/// follows semantic containment, excluding documentation, extension payloads,
/// scripts and foreign names even if they contain BPMN-looking XML.
fn expression_snapshot(doc : @bpmn.Document) -> Json raise @model.Failure {
  let mut remaining = 262144
  let items : Array[Json] = []
  let active : Map[Int32, String] = Map([])
  let inherited = doc.tree.root.get("expressionLanguage")
  for entry in doc.entries {
    let role = entry.node.name_part
    guard entry.node.uri == @model.bpmn &&
      !["extensionElements", "documentation", "script", "text"].contains(role) else {
      continue
    }
    guard entry.parent is Some(parent) else {
      if entry.kind == "bpmn:Definitions" {
        active[entry.index] = entry.id().unwrap_or("")
      }
      continue
    }
    guard active.get(parent) is Some(owner_id) else { continue }
    let owner = doc.entries[parent]
    let nearest = entry.id().unwrap_or(owner_id)
    let descriptor = doc.registry
      .properties(owner.kind)
      .iter()
      .find_first(p => {
        p.name == entry.property &&
        p.uri == @model.bpmn &&
        !p.attribute &&
        !p.body &&
        !p.reference
      })
    guard descriptor is Some(property) else { continue }
    if property.kind == "bpmn:Expression" ||
      property.kind == "bpmn:FormalExpression" {
      // formalExpression substitutes for the global expression particle.
      if role != property.name &&
        !(property.name == "expression" && role == "formalExpression") {
        continue
      }
      let language = match entry.node.get("language") {
        Some(s) => Some(s)
        None => inherited
      }
      // Include inherited fields in the budget before serializing; many
      // small expressions can share a very long owner ID or language URI.
      let expression = entry.node.text().trim().to_owned()
      remaining -= expression.length() +
        nearest.length() +
        language.unwrap_or("").length()
      // Forward the XPath namespace context, including data paths. A prefix that has
      // been shadowed by a vendor URI must never enable BPMN accessors.
      let namespaces : Map[String, String] = Map([])
      for prefix, uri in entry.scope {
        if prefix != "" {
          remaining -= prefix.length() + uri.length()
          namespaces[prefix] = uri
        }
      }
      if remaining < 0 || items.length() >= 1024 {
        raise issue("expression-limit", "Expression snapshot limit exceeded")
      }
      let standard = entry.accepts_bpmn_schema_type("FormalExpression") ||
        entry.accepts_bpmn_schema_type("Expression")
      let markup = doc
        .children(entry)
        .any(child => {
          child.node.uri != @model.bpmn ||
          !["documentation", "extensionElements"].contains(child.node.name_part)
        })
      items.push(
        Json::object({
          "element_id": json(nearest),
          "namespaces": json(namespaces),
          "role": json(role),
          "language": match language {
            Some(value) => json(value)
            None => Json::null()
          },
          "expression": json(expression),
          "unsupported": json(!standard || markup),
        }),
      )
    } else if entry.kind.has_prefix("bpmn:") &&
      doc.is_a(entry, property.kind) &&
      entry.accepts_bpmn_schema_type(entry.kind[5:].to_owned()) {
      active[entry.index] = nearest
    }
  }
  Json::array(items)
}
