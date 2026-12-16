///|
/// Author a two-party choreography. A task owns one initiating message
/// exchange; the message flow lives in the collaboration part of the root.
pub fn create_choreography_activity(
  doc : @model.Document,
  plane : @model.Entry,
  parent : String,
  node_id : String,
  type_name : String,
  initiator : String,
  receiver : String,
  name : String,
  x : Double,
  y : Double,
) -> Unit raise @model.Failure {
  available(doc, node_id)
  let dance = @model_ops.required(doc, parent)
  guard @model_ops.kind(dance, "Choreography") &&
    in_plane(doc, plane, dance) &&
    initiator != receiver else {
    raise @model_ops.fail(
      "invalid-choreography",
      "Choose a choreography and two distinct participants",
      id=node_id,
    )
  }
  for key in [initiator, receiver] {
    let party = @model_ops.required(doc, key)
    guard @model_ops.kind(party, "Participant") &&
      party.parent == Some(dance.index) else {
      raise @model_ops.fail(
        "invalid-participant",
        "Expected a participant of this choreography",
        id=key,
      )
    }
  }
  let tag = match type_name {
    "ChoreographyTask" => "choreographyTask"
    "CallChoreography" => "callChoreography"
    "SubChoreography" => "subChoreography"
    _ =>
      raise @model_ops.fail(
        "unsupported-type",
        "Expected a choreography activity",
        id=node_id,
      )
  }
  validate_extent(x, y, 150.0, 100.0, node_id)
  let used : Map[String, Bool] = Map([])
  used[node_id] = true
  let activity = @model_ops.model_node(tag)
  activity.set("id", node_id)
  if name != "" {
    activity.set("name", name)
  }
  activity.set("initiatingParticipantRef", initiator)
  let shape_id = @di.fresh_id(doc, used, node_id + "_di")
  plane.node.append(
    @di.make_shape(
      node_id,
      shape_id,
      { x, y, width: 150.0, height: 100.0, },
      false,
    ),
  )
  for key in [initiator, receiver] {
    let ref_node = @model_ops.model_node("participantRef")
    ref_node.set_text(key)
    activity.append(ref_node)
    let first = key == initiator
    let band = @di.make_shape(
      key,
      @di.fresh_id(doc, used, node_id + "_band"),
      { x, y: if first { y } else { y + 80.0 }, width: 150.0, height: 20.0, },
      false,
    )
    band.set(
      "participantBandKind",
      if first {
        "top_initiating"
      } else {
        "bottom_non_initiating"
      },
    )
    band.set("choreographyActivityShape", shape_id)
    plane.node.append(band)
  }
  if tag == "choreographyTask" {
    let flow_id = @di.fresh_id(doc, used, node_id + "_message")
    let flow = @model_ops.model_node("messageFlow")
    flow.set("id", flow_id)
    flow.set("sourceRef", initiator)
    flow.set("targetRef", receiver)
    let content = dance.node.content
    let index = content
      .search_by(item => {
        match item {
          @tree.Child(c) if c.uri == @model.bpmn =>
            ![
              "documentation", "extensionElements", "participant", "messageFlow",
            ].contains(c.name_part)
          _ => false
        }
      })
      .unwrap_or(content.length())
    content.insert(index, @tree.Child(flow))
    let link = @model_ops.model_node("messageFlowRef")
    link.set_text(flow_id)
    activity.append(link)
  }
  dance.node.append(activity)
}
