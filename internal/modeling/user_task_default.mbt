///|
#derive(ToJson)
pub struct UserTaskDefaultOptions {
  reference : String?
  current : DefaultFlowChoice?
  alternatives : Array[DefaultFlowChoice]
}

///|
let default_xsi = "http://www.w3.org/2001/XMLSchema-instance"

///|
fn direct_default_element(
  doc : Document,
  entry : @model.Entry,
  name : String,
  tag : String,
) -> Bool {
  entry.node.uri == @model.bpmn &&
  entry.node.name_part == tag &&
  kind(entry, name) &&
  entry.node.get("type", uri=default_xsi) is None &&
  entry.node.get("nil", uri=default_xsi) is None &&
  builtin_bpmn_declaration(doc, name, tag)
}

///|
fn owned_task_flow_scope(doc : Document, scope : @model.Entry) -> Bool {
  for entry = scope {
    guard doc.parent(entry) is Some(parent) else { return false }
    if entry.property == "rootElements" &&
      direct_default_element(doc, entry, "Process", "process") {
      return parent.parent is None &&
        direct_default_element(doc, parent, "Definitions", "definitions")
    }
    guard entry.property == "flowElements" else { return false }
    guard direct_default_element(doc, entry, "SubProcess", "subProcess") ||
      direct_default_element(doc, entry, "AdHocSubProcess", "adHocSubProcess") ||
      direct_default_element(doc, entry, "Transaction", "transaction") else {
      return false
    }
    continue parent
  }
}

///|
/// Accept only a single unqualified attribute, or no attribute when optional.
fn simple_default_attribute(
  entry : @model.Entry,
  name : String,
  optional~ : Bool = false,
) -> Bool {
  guard !entry.node.children().any(child => child.name_part == name) else {
    return false
  }
  match entry.node.attributes.filter(attribute => attribute.name_part == name) {
    [] => optional
    [attribute] => attribute.uri == ""
    _ => false
  }
}

///|
// BPMN 2.0.2 BPMN20.xsd and Semantic.xsd element names, including local
// declarations such as conditionExpression and ioSpecification. The applied
// registry can change a type or add names to the BPMN namespace.
let default_bpmn_element_names : Set[String] = {
  let names =
    #|activationCondition activity adHocSubProcess artifact assignment association auditing
    #|baseElement baseElementWithMixedContent boundaryEvent businessRuleTask callActivity
    #|callChoreography callConversation callableElement cancelEventDefinition catchEvent
    #|category categoryValue categoryValueRef childLaneSet choreography choreographyActivity
    #|choreographyRef choreographyTask collaboration compensateEventDefinition
    #|completionCondition complexBehaviorDefinition complexGateway condition
    #|conditionExpression conditionalEventDefinition conversation conversationAssociation
    #|conversationLink conversationNode correlationKey correlationProperty
    #|correlationPropertyBinding correlationPropertyRef correlationPropertyRetrievalExpression
    #|correlationSubscription dataAssociation dataInput dataInputAssociation dataInputRefs
    #|dataObject dataObjectReference dataOutput dataOutputAssociation dataOutputRefs dataPath
    #|dataState dataStore dataStoreReference definitions documentation endEvent endPoint
    #|endPointRef error errorEventDefinition errorRef escalation escalationEventDefinition
    #|event eventBasedGateway eventDefinition eventDefinitionRef exclusiveGateway expression
    #|extension extensionElements flowElement flowNode flowNodeRef formalExpression from
    #|gateway globalBusinessRuleTask globalChoreographyTask globalConversation
    #|globalManualTask globalScriptTask globalTask globalUserTask group humanPerformer
    #|implicitThrowEvent import inMessageRef inclusiveGateway incoming innerParticipantRef
    #|inputDataItem inputSet inputSetRefs interface interfaceRef intermediateCatchEvent
    #|intermediateThrowEvent ioBinding ioSpecification itemDefinition lane laneSet
    #|linkEventDefinition loopCardinality loopCharacteristics loopCondition loopDataInputRef
    #|loopDataOutputRef manualTask message messageEventDefinition messageFlow
    #|messageFlowAssociation messageFlowRef messagePath monitoring
    #|multiInstanceLoopCharacteristics operation operationRef optionalInputRefs
    #|optionalOutputRefs outMessageRef outerParticipantRef outgoing outputDataItem outputSet
    #|outputSetRefs parallelGateway participant participantAssociation participantMultiplicity
    #|participantRef partitionElement partnerEntity partnerRole performer potentialOwner
    #|process property receiveTask relationship rendering resource
    #|resourceAssignmentExpression resourceParameter resourceParameterBinding resourceRef
    #|resourceRole rootElement script scriptTask sendTask sequenceFlow serviceTask signal
    #|signalEventDefinition source sourceRef standardLoopCharacteristics startEvent
    #|subChoreography subConversation subProcess supportedInterfaceRef supports target
    #|targetRef task terminateEventDefinition text textAnnotation throwEvent timeCycle
    #|timeDate timeDuration timerEventDefinition to transaction transformation userTask
    #|whileExecutingInputRefs whileExecutingOutputRefs
  Set(
    names
    .replace_all(old="\n", new=" ")
    .split(" ")
    .map(tag => tag.to_owned())
    .to_array(),
  )
}

///|
fn default_di_tag(entry : @model.Entry, parent_tag : String) -> String {
  // The Plane accepts Shape/Edge substitutions or di:DiagramElement with
  // any concrete BPMNDI subtype of DI DiagramElement.
  if entry.node.uri == @model.di &&
    entry.node.name_part == "DiagramElement" &&
    parent_tag == "BPMNPlane" {
    for tag in ["BPMNShape", "BPMNEdge", "BPMNPlane", "BPMNLabel"] {
      if has_canonical_route_type(entry, @model.bpmndi, tag, false) {
        return tag
      }
    }
  }
  guard entry.node.uri == @model.bpmndi else { return "" }
  let tag = entry.node.name_part
  match (parent_tag, tag) {
    ("definitions", "BPMNDiagram")
    | ("BPMNDiagram", "BPMNPlane" | "BPMNLabelStyle")
    | ("BPMNPlane", "BPMNShape" | "BPMNEdge")
    | ("BPMNShape" | "BPMNEdge", "BPMNLabel") => tag
    _ => ""
  }
}

///|
fn user_task_default_identity(
  doc : Document,
) -> (Map[String, @model.Entry], Set[String]) {
  let duplicates : Set[String] = Set([])
  let seen : Set[String] = Set([])
  let standard_parents : Set[Int32] = Set([])
  let diagram_parents : Map[Int32, String] = Map([])
  let ids : Map[String, @model.Entry] = Map([])
  // Read raw xs:ID attributes even when the descriptor index omits them.
  // Resolve semantic references through the same ownership boundary so an
  // indexed ID in metadata cannot shadow an actual User Task or endpoint.
  for entry in doc.entries {
    let tag = entry.node.name_part
    let semantic = entry.node.uri == @model.bpmn &&
      default_bpmn_element_names.contains(tag) &&
      tag != "extensionElements" &&
      (match entry.parent {
        Some(parent) => standard_parents.contains(parent)
        None => tag == "definitions"
      })
    if semantic {
      // These mixed-content elements may carry markup unrelated to the model.
      if !(tag is ("documentation" | "script" | "text")) {
        standard_parents.insert(entry.index)
      }
      if entry.parent is None {
        diagram_parents[entry.index] = "definitions"
      }
      if entry.id() is Some(id) && id != "" {
        if ids.contains(id) {
          duplicates.insert(id)
        } else {
          ids[id] = entry
        }
      }
    } else {
      guard entry.parent is Some(parent) &&
        diagram_parents.get(parent) is Some(parent_tag) else {
        continue
      }
      let di_tag = default_di_tag(entry, parent_tag)
      guard di_tag != "" else { continue }
      // Each allowed declaration inherits id from Diagram, DiagramElement
      // or Style. DC geometry and di:extension have no xs:ID here.
      diagram_parents[entry.index] = di_tag
    }
    if entry.node.get("id") is Some(raw) {
      // xs:ID collapses XML whitespace. Only the edges can affect a match
      // against a valid NCName because an NCName cannot contain whitespace.
      let key = raw.trim(chars=" \t\r\n").to_owned()
      if seen.contains(key) {
        duplicates.insert(key)
      }
      seen.insert(key)
    }
  }
  (ids, duplicates)
}

///|
fn owned_default_reference(
  resolved : @model.Entry?,
  ids : Map[String, @model.Entry],
) -> @model.Entry? {
  // Keep the model's reference token and namespace handling, but use the
  // semantic owner of the resolved ID if metadata was indexed first.
  resolved.bind(entry => entry.id().bind(id => ids.get(id)))
}

///|
fn identified_default_element(
  entry : @model.Entry,
  duplicates : Set[String],
) -> Bool {
  identified_entry(entry, duplicates) &&
  simple_default_attribute(entry, "id") &&
  entry.node.get("id") == entry.id()
}

///|
fn has_standard_default_reference(
  doc : Document,
  entry : @model.Entry,
  name : String,
  kind : String,
) -> Bool {
  let properties = doc.registry
    .properties(entry.kind)
    .filter(property => {
      property.name == name &&
      (property.body || doc.attribute_uri(entry, property) == "")
    })
  match properties {
    [property] =>
      property.uri == @model.bpmn &&
      property.kind == kind &&
      property.attribute &&
      property.reference &&
      !property.many &&
      !property.body &&
      !property.identifier
    _ => false
  }
}

///|
fn user_task_default_scope(
  doc : Document,
  task : @model.Entry,
  duplicates : Set[String],
) -> @model.Entry? {
  guard direct_default_element(doc, task, "UserTask", "userTask") &&
    task.property == "flowElements" &&
    identified_default_element(task, duplicates) &&
    builtin_bpmn_declaration(doc, "SequenceFlow", "sequenceFlow") &&
    has_standard_default_reference(doc, task, "default", "bpmn:SequenceFlow") &&
    simple_default_attribute(task, "default", optional=true) &&
    doc.parent(task) is Some(scope) &&
    owned_task_flow_scope(doc, scope) else {
    return None
  }
  Some(scope)
}

///|
fn valid_default_ref_prefix(value : String) -> Bool {
  match value.trim(chars=" \t\r\n").split_once(":") {
    Some((prefix, _)) => @model.valid_id(prefix.to_owned())
    None => true
  }
}

///|
// The element declaration must be flowElement or one of its XSD substitutes.
let default_flow_element_names : Set[String] = {
  let names =
    #|adHocSubProcess boundaryEvent businessRuleTask callActivity callChoreography
    #|choreographyTask complexGateway dataObject dataObjectReference dataStoreReference
    #|endEvent event eventBasedGateway exclusiveGateway flowElement implicitThrowEvent
    #|inclusiveGateway intermediateCatchEvent intermediateThrowEvent manualTask
    #|parallelGateway receiveTask scriptTask sendTask sequenceFlow serviceTask startEvent
    #|subChoreography subProcess task transaction userTask
  Set(
    names
    .replace_all(old="\n", new=" ")
    .split(" ")
    .map(tag => tag.to_owned())
    .to_array(),
  )
}

///|
fn valid_user_task_default_target(
  doc : Document,
  target : @model.Entry,
) -> Bool {
  let tag = target.node.name_part
  let declared_kind = doc.registry.type_for(@model.bpmn, tag)
  guard target.node.uri == @model.bpmn &&
    target.property == "flowElements" &&
    default_flow_element_names.contains(tag) &&
    target.node.get("nil", uri=default_xsi) is None &&
    declared_kind.split_once(":") is Some(("bpmn", declared)) else {
    return false
  }
  // Resolve the candidate type for this edit only. The index can retain the
  // declared kind when xsi:type is padded. Check the full QName below.
  let effective_kind = match target.node.get("type", uri=default_xsi) {
    None => declared_kind
    Some(raw) => {
      let qname = raw.trim(chars=" \t\r\n")
      let local_name = match qname.split_once(":") {
        Some((_, name)) => name
        None => qname
      }
      doc.registry.xsi_type(@model.bpmn, local_name.to_owned()).unwrap_or("")
    }
  }
  guard effective_kind.split_once(":") is Some(("bpmn", effective)) else {
    return false
  }
  let declared = declared.to_owned()
  let effective = effective.to_owned()
  // Only concrete FlowNodes can receive this sequence flow.
  guard doc.registry.is_a(effective_kind, "bpmn:FlowNode") &&
    !(effective
    is ("FlowElement"
    | "FlowNode"
    | "Activity"
    | "Gateway"
    | "Event"
    | "CatchEvent"
    | "ThrowEvent"
    | "ChoreographyActivity"
    | "StartEvent"
    | "BoundaryEvent")) &&
    doc.registry.type_by_name(effective_kind) is Some(schema) &&
    builtin_bpmn_declaration(doc, declared, tag) &&
    (
      declared == effective ||
      builtin_bpmn_declaration(doc, effective, schema.tag)
    ) &&
    doc.registry.is_a(effective_kind, declared_kind) &&
    has_canonical_route_type(
      target,
      @model.bpmn,
      "t" + effective,
      declared == effective,
    ) else {
    return false
  }
  // Check the authored flag even when the indexed type has no such property.
  let triggered = attr(target, "triggeredByEvent").trim(chars=" \t\r\n")
  !(doc.registry.is_a(effective_kind, "bpmn:SubProcess") &&
  (triggered == "true" || triggered == "1"))
}

///|
fn user_task_default_flow(
  doc : Document,
  task : @model.Entry,
  flow : @model.Entry,
  ids : Map[String, @model.Entry],
  duplicates : Set[String],
) -> Bool {
  direct_default_element(doc, flow, "SequenceFlow", "sequenceFlow") &&
  flow.property == "flowElements" &&
  identified_default_element(flow, duplicates) &&
  builtin_bpmn_declaration(doc, "FlowNode", "flowNode") &&
  has_standard_default_reference(doc, flow, "sourceRef", "bpmn:FlowNode") &&
  has_standard_default_reference(doc, flow, "targetRef", "bpmn:FlowNode") &&
  simple_default_attribute(flow, "sourceRef") &&
  simple_default_attribute(flow, "targetRef") &&
  valid_default_ref_prefix(attr(flow, "sourceRef")) &&
  valid_default_ref_prefix(attr(flow, "targetRef")) &&
  !flow.node.attributes.any(attr => attr.name_part == "conditionExpression") &&
  !doc
  .children(flow)
  .any(child => {
    child.property == "conditionExpression" ||
    child.node.name_part == "conditionExpression"
  }) &&
  flow.parent == task.parent &&
  owned_default_reference(doc.resolve_ref_attribute(flow, "sourceRef"), ids)
  is Some(source) &&
  source.index == task.index &&
  owned_default_reference(doc.resolve_ref_attribute(flow, "targetRef"), ids)
  is Some(target) &&
  target.parent == task.parent &&
  identified_default_element(target, duplicates) &&
  !is_true(doc, target, "triggeredByEvent") &&
  valid_user_task_default_target(doc, target)
}

///|
fn current_user_task_default(
  doc : Document,
  task : @model.Entry,
  ids : Map[String, @model.Entry],
) -> @model.Entry? {
  guard task.node.get("default") is Some(raw) && valid_default_ref_prefix(raw) else {
    return None
  }
  owned_default_reference(
    doc.resolve(task, raw.trim(chars=" \t\r\n").to_owned()),
    ids,
  )
}

///|
pub fn user_task_default_options(
  doc : Document,
  task_id : String,
) -> UserTaskDefaultOptions? {
  let (ids, duplicates) = user_task_default_identity(doc)
  guard ids.get(task_id) is Some(task) &&
    user_task_default_scope(doc, task, duplicates) is Some(scope) else {
    return None
  }
  let reference = task.node.get("default")
  let current = match current_user_task_default(doc, task, ids) {
    Some(flow) if user_task_default_flow(doc, task, flow, ids, duplicates) =>
      Some(default_flow_choice(flow))
    _ => None
  }
  let alternatives = doc
    .children(scope)
    .filter_map(flow => {
      if current.map(choice => choice.id) != flow.id() &&
        user_task_default_flow(doc, task, flow, ids, duplicates) {
        Some(default_flow_choice(flow))
      } else {
        None
      }
    })
  Some({ reference, current, alternatives, })
}

///|
pub fn set_user_task_default(
  doc : Document,
  task_id : String,
  flow_id : String?,
) -> Unit raise Failure {
  let (ids, duplicates) = user_task_default_identity(doc)
  let task = match ids.get(task_id) {
    Some(task) => task
    None => required(doc, task_id)
  }
  guard user_task_default_scope(doc, task, duplicates) is Some(_) else {
    raise fail(
      "invalid-default-user-task",
      "Select a standard BPMN User Task with a supported default attribute in a flow scope",
      id=task_id,
    )
  }
  match flow_id {
    None => {
      guard task.node.get("default") is Some(_) else {
        raise fail(
          "unchanged-default-flow",
          "The User Task has no default flow",
          id=task_id,
        )
      }
      if current_user_task_default(doc, task, ids) is Some(flow) &&
        (
          duplicates.contains(id(flow)) ||
          (
            owned_default_reference(
              doc.resolve_ref_attribute(flow, "targetRef"),
              ids,
            )
            is Some(target) &&
            duplicates.contains(id(target))
          )
        ) {
        raise fail(
          "invalid-default-flow",
          "The current default flow or its target has a duplicate ID",
          id=id(flow),
        )
      }
      task.node.unset("default")
    }
    Some(flow_id) => {
      let flow = match ids.get(flow_id) {
        Some(flow) => flow
        None => required(doc, flow_id)
      }
      guard user_task_default_flow(doc, task, flow, ids, duplicates) else {
        raise fail(
          "invalid-default-flow",
          "Select an unconditional outgoing Sequence Flow with resolved endpoints in the User Task's scope",
          id=flow_id,
        )
      }
      guard current_user_task_default(doc, task, ids).map(entry => entry.index) !=
        Some(flow.index) else {
        raise fail(
          "unchanged-default-flow",
          "The flow is already the default",
          id=flow_id,
        )
      }
      task.node.set("default", flow_id)
    }
  }
}
