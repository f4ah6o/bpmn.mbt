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
#derive(ToJson)
pub struct MessageRebindingOptions {
  current : MessageChoice
  alternatives : Array[MessageChoice]
}

///|
fn inline_message_catch(event : @model.Entry) -> Bool {
  event.kind == "bpmn:IntermediateCatchEvent" &&
  event.node.uri == @model.bpmn &&
  event.node.name_part == "intermediateCatchEvent" &&
  @model.valid_id(id(event)) &&
  !event.node.attributes.any(a => a.name_part == "eventDefinitionRef")
}

///|
fn catch_definitions(
  doc : Document,
  event : @model.Entry,
) -> Array[@model.Entry] {
  doc
  .children(event)
  .filter(child => {
    child.property == "eventDefinitions" ||
    child.node.name_part == "eventDefinition" ||
    child.node.name_part == "eventDefinitionRef" ||
    child.node.name_part.has_suffix("EventDefinition") ||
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
fn duplicate_ids(doc : Document) -> Set[String] {
  let duplicates = Set([])
  for issue in doc.diagnostics {
    if issue.code == "duplicate-id" && issue.element_id is Some(id) {
      duplicates.insert(id)
    }
  }
  duplicates
}

///|
fn message_choice(entry : @model.Entry) -> MessageChoice {
  { id: id(entry), name: attr(entry, "name"), }
}

///|
fn local_message_choices(
  doc : Document,
  duplicates : Set[String],
  exclude~ : String = "",
) -> Array[MessageChoice] {
  doc
  .children(doc.entries[0])
  .filter_map(entry => {
    if named_local_message(entry) &&
      id(entry) != exclude &&
      !duplicates.contains(id(entry)) {
      Some(message_choice(entry))
    } else {
      None
    }
  })
}

///|
pub fn message_binding_options(
  doc : Document,
  event_id : String,
) -> Array[MessageChoice]? {
  let duplicates = duplicate_ids(doc)
  guard !duplicates.contains(event_id) &&
    doc.lookup(event_id) is Some(event) &&
    inline_message_catch(event) &&
    catch_definitions(doc, event).is_empty() else {
    return None
  }
  Some(local_message_choices(doc, duplicates))
}

///|
fn bound_message_catch(
  doc : Document,
  event : @model.Entry,
  duplicates : Set[String],
) -> (@model.Entry, @model.Entry)? {
  guard inline_message_catch(event) &&
    catch_definitions(doc, event) is [definition] &&
    definition.kind == "bpmn:MessageEventDefinition" &&
    definition.node.uri == @model.bpmn &&
    definition.node.name_part == "messageEventDefinition" &&
    standard_message_definition_type(doc, definition) &&
    definition.node.get("messageRef", uri=@model.bpmn) is None &&
    !doc
    .children(definition)
    .any(child => {
      child.node.name_part == "messageRef" &&
      (child.node.uri == "" || child.node.uri == @model.bpmn)
    }) &&
    definition.node.get("messageRef") is Some(raw_ref) else {
    return None
  }
  // A second event may refer to this inline definition by ID. Rebinding it
  // would indirectly edit that event as well.
  if definition.id() is Some(definition_id) &&
    (
      duplicates.contains(definition_id) ||
      doc
      .references()
      .any(reference => {
        reference.property == "eventDefinitionRef" &&
        reference.target is Some(target) &&
        target.index == definition.index
      })
    ) {
    return None
  }
  let reference = raw_ref.trim(chars=" \t\r\n").to_owned()
  if reference.split_once(":") is Some((prefix, _)) &&
    !@model.valid_id(prefix.to_owned()) {
    return None
  }
  guard doc.resolve(definition, reference) is Some(message) &&
    named_local_message(message) &&
    !duplicates.contains(id(message)) else {
    return None
  }
  Some((definition, message))
}

///|
fn standard_message_definition_type(
  doc : Document,
  definition : @model.Entry,
) -> Bool {
  // The model index falls back to the tag's type when xsi:type cannot be resolved.
  guard definition.node.get(
      "type",
      uri="http://www.w3.org/2001/XMLSchema-instance",
    )
    is Some(value) else {
    return true
  }
  let name = value.trim(chars=" \t\r\n").to_owned()
  let (prefix, local_name) = match name.split_once(":") {
    Some((prefix, local_name)) => {
      guard @model.valid_id(prefix.to_owned()) else { return false }
      (prefix.to_owned(), local_name.to_owned())
    }
    None => ("", name)
  }
  definition.scope.get(prefix) == Some(@model.bpmn) &&
  doc.registry.xsi_type(@model.bpmn, local_name) ==
  Some("bpmn:MessageEventDefinition")
}

///|
pub fn message_rebinding_options(
  doc : Document,
  event_id : String,
) -> MessageRebindingOptions? {
  let duplicates = duplicate_ids(doc)
  guard !duplicates.contains(event_id) &&
    doc.lookup(event_id) is Some(event) &&
    bound_message_catch(doc, event, duplicates) is Some((_, message)) else {
    return None
  }
  Some({
    current: message_choice(message),
    alternatives: local_message_choices(doc, duplicates, exclude=id(message)),
  })
}

///|
fn resolve_or_create_message(
  doc : Document,
  event_id : String,
  binding : MessageBinding,
) -> String raise Failure {
  match binding {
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
}

///|
pub fn bind_message(
  doc : Document,
  event : @model.Entry,
  binding : MessageBinding,
) -> Unit raise Failure {
  let event_id = id(event)
  guard inline_message_catch(event) && catch_definitions(doc, event).is_empty() else {
    raise fail(
      "nonblank-message-catch",
      "Select a blank Intermediate Catch event",
      id=event_id,
    )
  }
  let message_id = resolve_or_create_message(doc, event_id, binding)
  let definition = model_node("messageEventDefinition")
  definition.set("messageRef", message_id)
  event.node.append(definition)
}

///|
pub fn rebind_message(
  doc : Document,
  event : @model.Entry,
  binding : MessageBinding,
) -> Unit raise Failure {
  let event_id = id(event)
  guard bound_message_catch(doc, event, duplicate_ids(doc))
    is Some((definition, current)) else {
    raise fail(
      "unsupported-message-catch",
      "Select an Intermediate Catch event with one inline definition bound to a local named BPMN Message",
      id=event_id,
    )
  }
  let message_id = resolve_or_create_message(doc, event_id, binding)
  guard message_id != id(current) else {
    raise fail("unchanged-message", "Select a different message", id=event_id)
  }
  definition.node.set("messageRef", message_id)
}
