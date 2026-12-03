///|
pub(all) enum MessageBinding {
  ExistingMessage(String)
  CreateMessage(String)
}

///|
#derive(ToJson)
pub struct MessageChoice {
  id : String
  name : String
}

///|
fn blank_message_catch(doc : Document, event : @model.Entry) -> Bool {
  event.kind == "bpmn:IntermediateCatchEvent" &&
  event.node.uri == @model.bpmn &&
  event.node.name_part == "intermediateCatchEvent" &&
  @model.valid_id(id(event)) &&
  event.node.get("eventDefinitionRef") is None &&
  !doc
  .children(event)
  .any(child => {
    child.property == "eventDefinitions" ||
    child.property == "eventDefinitionRef" ||
    is_a(doc, child, "EventDefinition")
  })
}

///|
fn named_local_message(entry : @model.Entry) -> Bool {
  entry.parent == Some(0) &&
  entry.kind == "bpmn:Message" &&
  entry.node.uri == @model.bpmn &&
  entry.node.name_part == "message" &&
  @model.valid_id(id(entry)) &&
  !attr(entry, "name").trim().is_empty()
}

///|
pub fn message_binding_options(
  doc : Document,
  event_id : String,
) -> Array[MessageChoice]? {
  let duplicates = Map([])
  for issue in doc.diagnostics {
    if issue.code == "duplicate-id" && issue.element_id is Some(id) {
      duplicates[id] = true
    }
  }
  guard !duplicates.contains(event_id) &&
    doc.lookup(event_id) is Some(event) &&
    blank_message_catch(doc, event) else {
    return None
  }
  Some(
    doc
    .children(doc.entries[0])
    .filter_map(entry => {
      if named_local_message(entry) && !duplicates.contains(id(entry)) {
        Some({ id: id(entry), name: attr(entry, "name"), })
      } else {
        None
      }
    }),
  )
}

///|
pub fn bind_message(
  doc : Document,
  event : @model.Entry,
  binding : MessageBinding,
) -> Unit raise Failure {
  let event_id = id(event)
  guard blank_message_catch(doc, event) else {
    raise fail(
      "nonblank-message-catch",
      "Select a blank Intermediate Catch event",
      id=event_id,
    )
  }
  let message_id = match binding {
    ExistingMessage(message_id) => {
      guard doc.lookup(message_id) is Some(message) &&
        named_local_message(message) else {
        raise fail(
          "invalid-message-id",
          "Select a local named BPMN Message by ID",
          id=event_id,
        )
      }
      ignore(required(doc, message_id))
      message_id
    }
    CreateMessage(name) => {
      let name = name.trim().to_owned()
      guard name != "" else {
        raise fail("invalid-message-name", "Enter a message name", id=event_id)
      }
      let used = Map([])
      // Avoid binding any existing dangling reference as a side effect.
      for reference in doc.references() {
        if reference.target is None {
          let reserved = match reference.text.split_once(":") {
            Some((_, suffix)) => suffix.to_owned()
            None => reference.text
          }
          used[reserved] = true
        }
      }
      let message_id = fresh_id(doc, used, "Message")
      let message = model_node("message")
      message.set("id", message_id)
      message.set("name", name)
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
      root.content.insert(index, @tree.Child(message))
      message_id
    }
  }
  let definition = model_node("messageEventDefinition")
  definition.set("messageRef", message_id)
  event.node.append(definition)
}
