///|
using @model_ops {required}

///|
using @di {diagrams}

///|
using @modeling {create, diagram_plane, move_shapes, connect, delete, set_name}

///|
using @extensions {apply_template, set_property}

///|
pub using @modeling {
  type DefaultFlowChoice,
  type GatewayDefaultOptions,
  type UserTaskDefaultOptions,
  type MessageBinding,
  type MessageChoice,
  type ModelElement,
  type MessageRebindingOptions,
}

///|
pub(all) enum Command {
  Create(
    parent~ : String,
    type_name~ : String,
    id~ : String,
    name~ : String,
    x~ : Double,
    y~ : Double,
    attached_to~ : String?,
  )
  CreatePool(
    parent~ : String,
    id~ : String,
    process_id~ : String,
    name~ : String,
    x~ : Double,
    y~ : Double,
  )
  CreateInLane(
    parent~ : String,
    lane_id~ : String,
    type_name~ : String,
    id~ : String,
    name~ : String,
    x~ : Double,
    y~ : Double,
    attached_to~ : String?,
  )
  CreateChoreographyParticipant(parent~ : String, id~ : String, name~ : String)
  ConfigureChoreographyActivity(
    id~ : String,
    participants~ : Array[String],
    request~ : String?,
    response~ : String?,
  )
  CreateChoreographyExchange(
    parent~ : String,
    id~ : String,
    type_name~ : String,
    initiator~ : String,
    receiver~ : String,
    name~ : String,
    x~ : Double,
    y~ : Double,
    additional~ : Array[String],
    request~ : String,
    response~ : String,
  )
  CreateChoreographyActivity(
    parent~ : String,
    id~ : String,
    type_name~ : String,
    initiator~ : String,
    receiver~ : String,
    name~ : String,
    x~ : Double,
    y~ : Double,
  )
  CreateDataObjectReference(
    parent~ : String,
    id~ : String,
    data_object_id~ : String,
    name~ : String,
    x~ : Double,
    y~ : Double,
  )
  BindDataObject(id~ : String, data_object_id~ : String)
  CreateInIoSet(
    parent~ : String,
    id~ : String,
    input~ : Bool,
    io_set_index~ : Int32,
    name~ : String,
    x~ : Double,
    y~ : Double,
  )
  CreateDataStoreReference(
    parent~ : String,
    id~ : String,
    data_store_id~ : String,
    name~ : String,
    x~ : Double,
    y~ : Double,
  )
  BindDataStore(id~ : String, data_store_id~ : String)
  Append(
    source~ : String,
    id~ : String,
    flow_id~ : String,
    type_name~ : String,
    name~ : String,
    x~ : Double,
    y~ : Double,
  )
  AppendAuto(
    source~ : String,
    id~ : String,
    flow_id~ : String,
    type_name~ : String,
    name~ : String,
  )
  ReplaceTask(id~ : String, type_name~ : String)
  ReplaceElement(id~ : String, type_name~ : String)
  EditEventDefinition(
    id~ : String,
    action~ : String,
    index~ : Int32,
    definition_type~ : String,
    value~ : String,
    timer_kind~ : String,
    ref_id~ : String,
    parallel~ : Bool?,
  )
  SetEventDefinition(id~ : String, definition_type~ : String, value~ : String)
  BindMessage(id~ : String, binding~ : MessageBinding)
  RebindMessage(id~ : String, binding~ : MessageBinding)
  AddBoundaryTimer(id~ : String, minutes~ : String)
  UpdateBoundaryTimer(id~ : String, minutes~ : String)
  UpdateWaypoints(address~ : DiAddress, points~ : Array[Point])
  Delete(String)
  Move(id~ : String, x~ : Double, y~ : Double)
  Resize(id~ : String, width~ : Double, height~ : Double)
  MoveDi(address~ : DiAddress, x~ : Double, y~ : Double)
  ResizeDi(address~ : DiAddress, width~ : Double, height~ : Double)
  Connect(id~ : String, source~ : String, target~ : String, type_name~ : String)
  Reconnect(id~ : String, source~ : String, target~ : String)
  SetDataSource(id~ : String, occurrence~ : Int32, source~ : String)
  ReconnectDataSource(
    id~ : String,
    occurrence~ : Int32,
    source~ : String,
    target~ : String,
  )
  SetName(String, String)
  SetGatewayDefault(id~ : String, flow_id~ : String?)
  SetUserTaskDefault(id~ : String, flow_id~ : String?)
  RemoveModelElement(path~ : Array[(String, Int32)])
  MoveModelElement(path~ : Array[(String, Int32)], index~ : Int32)
  CreateModelElement(
    parent~ : String?,
    path~ : Array[(String, Int32)],
    element~ : ModelElement,
  )
  UpdateModelElement(
    id~ : String?,
    path~ : Array[(String, Int32)],
    attributes~ : Map[String, String?],
    text~ : String?,
  )
  SetProperty(id~ : String, property~ : String, value~ : String)
  SetExtensionElement(
    id~ : String,
    ns_uri~ : String,
    element~ : String,
    prefix~ : String,
    attributes~ : Map[String, String],
  )
  RemoveExtensionElement(id~ : String, ns_uri~ : String, element~ : String)
  RenameId(String, String)
  ApplyTemplate(id~ : String, template~ : Json, previous~ : Json?)
  ApplyTemplateValues(
    id~ : String,
    template~ : Json,
    previous~ : Json?,
    generated~ : Array[String],
  )
  UnlinkTemplate(String)
  RemoveTemplate(id~ : String, template~ : Json)
  SetTemplateField(
    id~ : String,
    template~ : Json,
    field_id~ : String,
    value~ : Json,
    generated~ : Array[String],
  )
}

///|
pub struct Editor {
  priv mut current : Document
  priv history_limit : Int32
  priv past : Array[Document]
  priv future : Array[Document]
}

///|
pub fn Editor::new(
  document : Document,
  history_limit~ : Int32 = 50,
) -> Editor raise Failure {
  if history_limit < 0 {
    raise @model_ops.fail(
      "invalid-history-limit", "History limit must be nonnegative",
    )
  }
  { history_limit, current: document.copy(), past: [], future: [], }
}

///|
pub fn Editor::document(self : Editor) -> Document raise Failure {
  self.current.copy()
}

///|
/// Return named local messages for a blank Intermediate Catch event.
/// An absent result means message binding is unavailable for the element.
pub fn Editor::message_binding_options(
  self : Editor,
  id : String,
) -> Array[MessageChoice]? {
  @modeling.message_binding_options(self.current, id)
}

///|
/// Return the current local message and alternatives for a supported bound
/// Intermediate Catch event. An absent result means rebinding is unavailable.
pub fn Editor::message_rebinding_options(
  self : Editor,
  id : String,
) -> MessageRebindingOptions? {
  @modeling.message_rebinding_options(self.current, id)
}

///|
/// Report whether a plain interrupting Boundary Event can receive a timer.
pub fn Editor::can_add_boundary_timer(self : Editor, id : String) -> Bool {
  @modeling.can_add_boundary_timer(self.current, id)
}

///|
/// Return the current whole-minute duration if the timer is editable.
pub fn Editor::boundary_timer_minutes(self : Editor, id : String) -> String? {
  @modeling.boundary_timer_minutes(self.current, id)
}

///|
/// Return the current default reference and eligible replacements for an Exclusive Gateway.
pub fn Editor::gateway_default_options(
  self : Editor,
  id : String,
) -> GatewayDefaultOptions? {
  @modeling.gateway_default_options(self.current, id)
}

///|
/// Return the current default reference and eligible replacements for a standard User Task.
pub fn Editor::user_task_default_options(
  self : Editor,
  id : String,
) -> UserTaskDefaultOptions? {
  @modeling.user_task_default_options(self.current, id)
}

///|
pub fn Editor::can_undo(self : Editor) -> Bool {
  !self.past.is_empty()
}

///|
pub fn Editor::can_redo(self : Editor) -> Bool {
  !self.future.is_empty()
}

///|
pub fn Editor::undo(self : Editor) -> Bool {
  guard self.past.pop() is Some(previous) else { return false }
  self.future.push(self.current)
  self.current = previous
  true
}

///|
pub fn Editor::redo(self : Editor) -> Bool {
  guard self.future.pop() is Some(next) else { return false }
  self.past.push(self.current)
  self.current = next
  true
}

///|
pub fn Editor::apply(
  self : Editor,
  command : Command,
  diagram_id? : String,
) -> Array[Diagnostic] raise Failure {
  self.apply_commands([command], diagram_id, None)
}

///|
pub fn Editor::apply_on_diagram(
  self : Editor,
  command : Command,
  diagram_key : String,
) -> Array[Diagnostic] raise Failure {
  self.apply_commands([command], None, Some(diagram_key))
}

///|
/// Apply ordered edits as a single history entry. A failed edit changes no state.
pub fn Editor::apply_batch(
  self : Editor,
  commands : Array[Command],
  diagram_id? : String,
) -> Array[Diagnostic] raise Failure {
  self.apply_commands(commands, diagram_id, None)
}

///|
/// Apply a batch using the same addressed diagram for all diagram-relative edits.
pub fn Editor::apply_batch_on_diagram(
  self : Editor,
  commands : Array[Command],
  diagram_key : String,
) -> Array[Diagnostic] raise Failure {
  self.apply_commands(commands, None, Some(diagram_key))
}

///|
/// Move addressed shapes together in one history entry, preserving eligible
/// sequence flows between selected tasks on this diagram.
/// A supplied delta must reproduce the final positions of both endpoints.
pub fn Editor::move_selection(
  self : Editor,
  moves : Array[(String, Point)],
  diagram_key : String,
  delta? : Point,
) -> Array[Diagnostic] raise Failure {
  let commands = moves.map(fn(destination) {
    let (di_key, point) = destination
    MoveDi(address={ diagram_key, di_key, }, x=point.x, y=point.y)
  })
  if commands.length() < 2 {
    return self.apply_batch_on_diagram(commands, diagram_key)
  }
  let mut candidate = self.current.copy()
  let diagnostics = []
  for command in commands {
    let (edited, warnings, _) = edit_candidate(
      candidate,
      command,
      None,
      Some(diagram_key),
      single=false,
    )
    candidate = edited
    diagnostics.append(warnings)
  }
  @modeling.preserve_group_routes(
    self.current,
    candidate,
    diagram_key,
    moves.map(destination => destination.0),
    delta.map(internal_point),
  )
  self.commit_edit(candidate, diagnostics)
}

///|
/// Atomically commit a validated candidate document as a single undoable history entry.
pub fn Editor::commit_document(
  self : Editor,
  document : Document,
) -> Array[Diagnostic] raise Failure {
  self.commit_edit(document.copy(), [])
}

///|
fn Editor::apply_commands(
  self : Editor,
  commands : Array[Command],
  diagram_id : String?,
  diagram_key : String?,
) -> Array[Diagnostic] raise Failure {
  if commands.is_empty() {
    return []
  }
  let mut candidate = self.current.copy()
  let diagnostics = []
  let mut changed = false
  for command in commands {
    let (edited, warnings, command_changed) = edit_candidate(
      candidate,
      command,
      diagram_id,
      diagram_key,
      single=commands.length() == 1,
    )
    candidate = edited
    diagnostics.append(warnings)
    changed = changed || command_changed
  }
  if !changed {
    return self.current.diagnostics.copy()
  }
  self.commit_edit(candidate, diagnostics)
}

///|
fn Editor::commit_edit(
  self : Editor,
  candidate : Document,
  diagnostics : Array[Diagnostic],
) -> Array[Diagnostic] raise Failure {
  ignore(stringify(candidate))
  if self.history_limit > 0 {
    if self.past.length() == self.history_limit {
      ignore(self.past.remove(0))
    }
    self.past.push(self.current)
  }
  self.future.clear()
  self.current = candidate
  diagnostics.append(candidate.diagnostics)
  diagnostics
}

///|
/// Selection-wide positioning, without moving shapes to other lanes.
pub(all) enum ArrangeMode {
  AlignLeft
  AlignTop
  DistributeHorizontal
  DistributeVertical
}

///|
/// Arrange addressed flow nodes in one undoable edit.
pub fn Editor::arrange_selection(
  self : Editor,
  di_keys : Array[String],
  diagram_key : String,
  mode : ArrangeMode,
) -> Array[Diagnostic] raise Failure {
  let destinations = @modeling.arrangement_positions(
    self.current,
    diagram_key,
    di_keys,
    horizontal=mode is (AlignLeft | DistributeHorizontal),
    distribute=mode is (DistributeHorizontal | DistributeVertical),
  )
  let commands = destinations.map(target => {
    let (di_key, point) = target
    MoveDi(address={ diagram_key, di_key, }, x=point.x, y=point.y)
  })
  self.apply_batch_on_diagram(commands, diagram_key)
}

///|
/// Move an addressed task and grow its expanded subprocess as one edit.
pub fn Editor::move_task_growing_subprocess(
  self : Editor,
  address : DiAddress,
  x : Double,
  y : Double,
) -> Array[Diagnostic] raise Failure {
  let candidate = self.current.copy()
  if !@modeling.move_task_growing_subprocess(candidate, address, x, y) {
    return []
  }
  self.commit_edit(candidate, [])
}

///|
/// Move an activity and its attachments between leaf lanes, including independent activities across pools.
pub fn Editor::move_task_to_lane(
  self : Editor,
  address : DiAddress,
  lane_id : String,
  x : Double,
  y : Double,
) -> Array[Diagnostic] raise Failure {
  let candidate = self.current.copy()
  @modeling.move_task_to_lane(candidate, address, lane_id, x, y)
  self.commit_edit(candidate, [])
}

///|
/// Copy a process selection as a self-contained BPMN and DI fragment.
pub fn Editor::copy_selection(
  self : Editor,
  ids : Array[String],
  diagram_key : String,
) -> String raise Failure {
  @modeling.capture_clipboard(self.current, diagram_key, ids)
}

///|
/// Copy, then remove the selection in one history entry.
pub fn Editor::cut_selection(
  self : Editor,
  ids : Array[String],
  diagram_key : String,
) -> String raise Failure {
  let fragment = @modeling.capture_clipboard(
    self.current,
    diagram_key,
    ids,
    cut=true,
  )
  let unique = Set(ids)
  let commands = []
  for entry in self.current.entries {
    if entry.id() is Some(id) &&
      unique.contains(id) &&
      entry.kind == "bpmn:SequenceFlow" {
      commands.push(Delete(id))
    }
  }
  for id in unique {
    if required(self.current, id).kind != "bpmn:SequenceFlow" {
      commands.push(Delete(id))
    }
  }
  ignore(self.apply_batch_on_diagram(commands, diagram_key))
  fragment
}

///|
/// Paste the fragment into a process diagram after shifting its DI by the supplied offset.
pub fn Editor::paste_selection(
  self : Editor,
  fragment : String,
  diagram_key : String,
  dx~ : Double,
  dy~ : Double,
) -> Array[Diagnostic] raise Failure {
  let candidate = self.current.copy()
  @modeling.insert_clipboard(candidate, diagram_key, fragment, dx, dy)
  candidate.reindex()
  self.commit_edit(candidate, [])
}

///|
fn edit_candidate(
  document : Document,
  command : Command,
  diagram_id : String?,
  diagram_key : String?,
  single~ : Bool,
) -> (Document, Array[Diagnostic], Bool) raise Failure {
  let mut candidate = document
  let mut diagnostics = []
  let geometry = match command {
    Create(..)
    | CreatePool(..)
    | CreateInLane(..)
    | CreateChoreographyActivity(..)
    | CreateChoreographyExchange(..)
    | CreateDataObjectReference(..)
    | CreateInIoSet(..)
    | CreateDataStoreReference(..)
    | Move(..)
    | Resize(..)
    | MoveDi(..)
    | ResizeDi(..)
    | Connect(..)
    | Reconnect(..)
    | ReconnectDataSource(..)
    | Append(..)
    | AppendAuto(..)
    | UpdateWaypoints(..) => true
    _ => false
  }
  if geometry && diagrams(candidate).is_empty() {
    let (laid_out, warnings) = layout(candidate)
    candidate = laid_out
    diagnostics = warnings
  }
  fn plane(doc : Document) -> @model.Entry raise Failure {
    if diagram_key is Some(key) {
      let diagram = @di.resolve_diagram(doc, key)
      guard diagram.plane is Some(plane) else {
        raise @model_ops.fail(
          "missing-plane",
          "A diagram plane is required for the edit",
          id=key,
        )
      }
      plane
    } else {
      diagram_plane(doc, diagram_id)
    }
  }
  match command {
    CreatePool(parent~, id~, process_id~, name~, x~, y~) =>
      create(
        candidate,
        plane(candidate),
        parent,
        "Participant",
        id,
        name,
        x,
        y,
        None,
        process_id~,
      )
    Create(parent~, type_name~, id~, name~, x~, y~, attached_to~) =>
      create(
        candidate,
        plane(candidate),
        parent,
        type_name,
        id,
        name,
        x,
        y,
        attached_to,
      )
    CreateInLane(
      parent~,
      lane_id~,
      type_name~,
      id~,
      name~,
      x~,
      y~,
      attached_to~,
    ) =>
      create(
        candidate,
        plane(candidate),
        parent,
        type_name,
        id,
        name,
        x,
        y,
        attached_to,
        lane_id~,
      )
    CreateChoreographyParticipant(parent~, id~, name~) =>
      @modeling.create_choreography_participant(candidate, parent, id, name)
    ConfigureChoreographyActivity(id~, participants~, request~, response~) =>
      @modeling.configure_choreography_activity(
        candidate, id, participants, request, response,
      )
    CreateChoreographyExchange(
      parent~,
      id~,
      type_name~,
      initiator~,
      receiver~,
      name~,
      x~,
      y~,
      additional~,
      request~,
      response~,
    ) =>
      @modeling.create_choreography_activity(
        candidate,
        plane(candidate),
        parent,
        id,
        type_name,
        initiator,
        receiver,
        name,
        x,
        y,
        additional~,
        request~,
        response~,
      )
    CreateChoreographyActivity(
      parent~,
      id~,
      type_name~,
      initiator~,
      receiver~,
      name~,
      x~,
      y~,
    ) =>
      @modeling.create_choreography_activity(
        candidate,
        plane(candidate),
        parent,
        id,
        type_name,
        initiator,
        receiver,
        name,
        x,
        y,
      )
    CreateDataObjectReference(parent~, id~, data_object_id~, name~, x~, y~) =>
      create(
        candidate,
        plane(candidate),
        parent,
        "DataObjectReference",
        id,
        name,
        x,
        y,
        None,
        data_object_id~,
      )
    BindDataObject(id~, data_object_id~) =>
      if !@modeling.bind_data_object(
          candidate,
          required(candidate, id),
          data_object_id,
        ) {
        return (candidate, diagnostics, false)
      }
    CreateInIoSet(parent~, id~, input~, io_set_index~, name~, x~, y~) =>
      create(
        candidate,
        plane(candidate),
        parent,
        if input {
          "DataInput"
        } else {
          "DataOutput"
        },
        id,
        name,
        x,
        y,
        None,
        io_set_index~,
      )
    CreateDataStoreReference(parent~, id~, data_store_id~, name~, x~, y~) =>
      create(
        candidate,
        plane(candidate),
        parent,
        "DataStoreReference",
        id,
        name,
        x,
        y,
        None,
        data_store_id~,
      )
    BindDataStore(id~, data_store_id~) =>
      if !@modeling.bind_data_store(
          candidate,
          required(candidate, id),
          data_store_id,
        ) {
        return (candidate, diagnostics, false)
      }
    Append(source~, id~, flow_id~, type_name~, name~, x~, y~) =>
      @modeling.append_task(
        candidate,
        plane(candidate),
        required(candidate, source),
        id,
        flow_id,
        type_name,
        name,
        Some({ x, y, }),
      )
    AppendAuto(source~, id~, flow_id~, type_name~, name~) =>
      @modeling.append_task(
        candidate,
        plane(candidate),
        required(candidate, source),
        id,
        flow_id,
        type_name,
        name,
        None,
      )
    ReplaceElement(id~, type_name~) =>
      @extensions.replace_element(candidate, required(candidate, id), type_name)
    EditEventDefinition(
      id~,
      action~,
      index~,
      definition_type~,
      value~,
      timer_kind~,
      ref_id~,
      parallel~,
    ) =>
      @modeling.edit_event_definition(
        candidate,
        required(candidate, id),
        action,
        index,
        definition_type,
        value,
        timer_kind,
        ref_id,
        parallel,
      )
    SetEventDefinition(id~, definition_type~, value~) =>
      @modeling.set_event_definition(
        candidate,
        required(candidate, id),
        definition_type,
        value,
      )
    ReplaceTask(id~, type_name~) =>
      @extensions.replace_task(candidate, required(candidate, id), type_name)
    BindMessage(id~, binding~) =>
      @modeling.bind_message(candidate, required(candidate, id), binding)
    RebindMessage(id~, binding~) =>
      @modeling.rebind_message(candidate, required(candidate, id), binding)
    AddBoundaryTimer(id~, minutes~) =>
      @modeling.add_boundary_timer(candidate, id, minutes)
    UpdateBoundaryTimer(id~, minutes~) =>
      if !@modeling.update_boundary_timer(candidate, id, minutes) {
        return (candidate, diagnostics, false)
      }
    UpdateWaypoints(address~, points~) =>
      @modeling.update_waypoints(
        candidate,
        address,
        points.map(p => @di.Point::{ x: p.x, y: p.y, }),
      )
    Delete(id) => delete(candidate, id)
    Move(id~, x~, y~) =>
      move_shapes(
        candidate,
        plane(candidate),
        id,
        Some(x),
        Some(y),
        None,
        None,
        translate_internal_routes=single,
      )
    Resize(id~, width~, height~) =>
      move_shapes(
        candidate,
        plane(candidate),
        id,
        None,
        None,
        Some(width),
        Some(height),
      )
    MoveDi(address~, x~, y~) =>
      @modeling.move_di(
        candidate,
        address,
        Some(x),
        Some(y),
        None,
        None,
        translate_internal_routes=single,
      )
    ResizeDi(address~, width~, height~) =>
      @modeling.move_di(
        candidate,
        address,
        None,
        None,
        Some(width),
        Some(height),
      )
    Connect(id~, source~, target~, type_name~) =>
      connect(candidate, plane(candidate), id, source, target, type_name, None)
    Reconnect(id~, source~, target~) => {
      let entry = required(candidate, id)
      connect(
        candidate,
        plane(candidate),
        id,
        source,
        target,
        @schema.name_part(entry.kind),
        Some(entry),
      )
    }
    SetDataSource(id~, occurrence~, source~) =>
      @modeling.set_data_source(
        candidate,
        required(candidate, id),
        occurrence,
        source,
      )
    ReconnectDataSource(id~, occurrence~, source~, target~) =>
      @modeling.reconnect_data_association(
        candidate,
        plane(candidate),
        required(candidate, id),
        required(candidate, source),
        required(candidate, target),
        source_occurrence=occurrence,
      )
    SetName(id, name) => set_name(candidate, required(candidate, id), name)
    RenameId(before, after) => candidate.rename_id(before, after)
    SetGatewayDefault(id~, flow_id~) =>
      @modeling.set_gateway_default(candidate, id, flow_id)
    SetUserTaskDefault(id~, flow_id~) =>
      @modeling.set_user_task_default(candidate, id, flow_id)
    RemoveModelElement(path~) => @modeling.edit_sibling(candidate, path, None)
    MoveModelElement(path~, index~) =>
      @modeling.edit_sibling(candidate, path, Some(index))
    CreateModelElement(parent~, path~, element~) =>
      @modeling.create_model_element(candidate, parent, path, element)
    UpdateModelElement(id~, path~, attributes~, text~) =>
      @modeling.update_model_element(candidate, id, path, attributes, text)
    SetProperty(id~, property~, value~) =>
      if !set_property(candidate, required(candidate, id), property, value) {
        return (candidate, diagnostics, false)
      }
    SetExtensionElement(id~, ns_uri~, element~, prefix~, attributes~) =>
      if !@extensions.edit_extension_element(
          candidate,
          required(candidate, id),
          ns_uri,
          element,
          prefix,
          Some(attributes),
        ) {
        return (candidate, diagnostics, false)
      }
    RemoveExtensionElement(id~, ns_uri~, element~) =>
      if !@extensions.edit_extension_element(
          candidate,
          required(candidate, id),
          ns_uri,
          element,
          "ext",
          None,
        ) {
        return (candidate, diagnostics, false)
      }
    ApplyTemplate(id~, template~, previous~) =>
      apply_template(candidate, required(candidate, id), template, previous)
    ApplyTemplateValues(id~, template~, previous~, generated~) =>
      @extensions.apply_template_values(
        candidate,
        required(candidate, id),
        template,
        previous,
        generated,
      )
    UnlinkTemplate(id) => @extensions.unlink_template(required(candidate, id))
    RemoveTemplate(id~, template~) =>
      @extensions.remove_template(candidate, required(candidate, id), template)
    SetTemplateField(id~, template~, field_id~, value~, generated~) =>
      @extensions.set_template_field(
        candidate,
        required(candidate, id),
        template,
        field_id,
        value,
        generated,
      )
  }
  candidate.reindex()
  (candidate, diagnostics, true)
}
