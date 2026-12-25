///|
let editors : Map[Int32, @bpmn.Editor] = Map([])

///|
let simulators : Map[Int32, @bpmn.Simulator] = Map([])

///|
let next_handle : Ref[Int32] = { val: 1, }

///|
fn[T : @json.ToJson] json(value : T) -> Json {
  @json.ToJson::to_json(value)
}

///|
fn string(args : Json, key : String) -> String {
  @schema.string(@schema.get(args, key))
}

///|
fn optional(args : Json, key : String) -> String? {
  match @schema.get(args, key) {
    String(value) => Some(value)
    _ => None
  }
}

///|
fn optional_number(args : Json, key : String) -> Double? {
  match @schema.get(args, key) {
    Number(value, ..) => Some(value)
    _ => None
  }
}

///|
fn number(args : Json, key : String) -> Double {
  optional_number(args, key).unwrap_or(-1.0e100)
}

///|
fn serial_number(args : Json, key : String) -> Int32? raise @model.Failure {
  if @schema.get(args, key) is Null {
    return None
  }
  guard optional_number(args, key) is Some(number) &&
    number > 0 &&
    number <= 2147483647.0 &&
    number.to_int().to_double() == number else {
    raise issue(
      "invalid-simulation-address", "Provide a positive token or frame number",
    )
  }
  Some(number.to_int())
}

///|
fn handle(args : Json) -> Int32 {
  number(args, "handle").to_int()
}

///|
fn issue(code : String, message : String) -> @model.Failure {
  @model.Failure::Failure(@model.diagnostic(code, message))
}

///|
fn require_editor(args : Json) -> @bpmn.Editor raise @model.Failure {
  match editors.get(handle(args)) {
    Some(editor) => editor
    None => raise issue("unknown-editor", "Editor has been closed")
  }
}

///|
fn require_simulator(args : Json) -> @bpmn.Simulator raise @model.Failure {
  match simulators.get(handle(args)) {
    Some(simulator) => simulator
    None => raise issue("unknown-simulator", "Simulator has been closed")
  }
}

///|
fn di_address(args : Json) -> @bpmn.DiAddress raise @model.Failure {
  guard optional(args, "diagramKey") is Some(diagram_key) &&
    optional(args, "diKey") is Some(di_key) &&
    diagram_key != "" &&
    di_key != "" else {
    raise issue("invalid-di-address", "Provide a diagramKey and diKey")
  }
  { diagram_key, di_key, }
}

///|
fn source_occurrence(args : Json) -> Int32 raise @model.Failure {
  guard optional_number(args, "occurrence") is Some(index) &&
    index >= 0 &&
    index <= 2147483647.0 &&
    index.to_int().to_double() == index else {
    raise issue(
      "invalid-source-occurrence", "Provide a zero-based sourceRef occurrence",
    )
  }
  index.to_int()
}

///|
fn message_binding(args : Json) -> @bpmn.MessageBinding raise @model.Failure {
  if @schema.get(args, "binding") is Object(binding) {
    match (binding.get("kind"), binding.get("id"), binding.get("name")) {
      (Some(String("existing")), Some(String(id)), None) =>
        return ExistingMessage(id)
      (Some(String("create")), None, Some(String(name))) =>
        return CreateMessage(name)
      _ => ()
    }
  }
  raise issue("invalid-message-binding", "Select or create a BPMN Message")
}

///|
fn command(args : Json) -> @bpmn.Command raise @model.Failure {
  let id = string(args, "id")
  let command_type = string(args, "type")
  match command_type {
    "create" => {
      let parent = string(args, "parent")
      let type_name = string(args, "elementType")
      let name = string(args, "name")
      let x = number(args, "x")
      let y = number(args, "y")
      let attached_to = optional(args, "attachedTo")
      match @schema.get(args, "ioSetIndex") {
        Null => ()
        Number(n, ..) if n >= 0 &&
          n <= 2147483647.0 &&
          n.to_int().to_double() == n &&
          (type_name == "DataInput" || type_name == "DataOutput") &&
          attached_to is None &&
          @schema.get(args, "laneId") is Null =>
          return CreateInIoSet(
            id~,
            parent~,
            input=type_name == "DataInput",
            io_set_index=n.to_int(),
            name~,
            x~,
            y~,
          )
        _ =>
          raise issue(
            "invalid-data-port", "Expected a zero-based IO set index on DataInput or DataOutput",
          )
      }
      match @schema.get(args, "laneId") {
        Null => Create(id~, parent~, type_name~, name~, x~, y~, attached_to~)
        String(lane_id) =>
          CreateInLane(
            id~,
            parent~,
            lane_id~,
            type_name~,
            name~,
            x~,
            y~,
            attached_to~,
          )
        _ => raise issue("invalid-lane", "Expected a lane ID")
      }
    }
    "createChoreographyParticipant" =>
      CreateChoreographyParticipant(
        id~,
        parent=string(args, "parent"),
        name=string(args, "name"),
      )
    "configureChoreographyActivity" =>
      ConfigureChoreographyActivity(
        id~,
        participants=@schema.array(@schema.get(args, "participants")).map(
          @schema.string,
        ),
        request=optional(args, "requestMessageId"),
        response=optional(args, "responseMessageId"),
      )
    "createChoreographyActivity" =>
      CreateChoreographyExchange(
        additional=match @schema.get(args, "additionalParticipants") {
          Null => []
          Array(values) => values.map(@schema.string)
          _ =>
            raise issue(
              "invalid-participant", "Expected an array of additional participant IDs",
            )
        },
        request=string(args, "requestMessageId"),
        response=string(args, "responseMessageId"),
        id~,
        parent=string(args, "parent"),
        type_name=optional(args, "elementType").unwrap_or("ChoreographyTask"),
        initiator=string(args, "initiator"),
        receiver=string(args, "receiver"),
        name=string(args, "name"),
        x=number(args, "x"),
        y=number(args, "y"),
      )
    "createPool" =>
      CreatePool(
        id~,
        parent=string(args, "parent"),
        process_id=string(args, "processId"),
        name=string(args, "name"),
        x=number(args, "x"),
        y=number(args, "y"),
      )
    "createDataObjectReference" =>
      CreateDataObjectReference(
        id~,
        parent=string(args, "parent"),
        data_object_id=string(args, "dataObjectId"),
        name=string(args, "name"),
        x=number(args, "x"),
        y=number(args, "y"),
      )
    "bindDataObject" =>
      BindDataObject(id~, data_object_id=string(args, "dataObjectId"))
    "createDataStoreReference" =>
      CreateDataStoreReference(
        id~,
        parent=string(args, "parent"),
        data_store_id=string(args, "dataStoreId"),
        name=string(args, "name"),
        x=number(args, "x"),
        y=number(args, "y"),
      )
    "bindDataStore" =>
      BindDataStore(id~, data_store_id=string(args, "dataStoreId"))
    "append" =>
      Append(
        id~,
        source=string(args, "source"),
        flow_id=string(args, "flowId"),
        type_name=optional(args, "elementType").unwrap_or("Task"),
        name=string(args, "name"),
        x=number(args, "x"),
        y=number(args, "y"),
      )
    "appendAuto" =>
      AppendAuto(
        id~,
        source=string(args, "source"),
        flow_id=string(args, "flowId"),
        type_name=optional(args, "elementType").unwrap_or("Task"),
        name=string(args, "name"),
      )
    "replaceElement" =>
      ReplaceElement(id~, type_name=string(args, "elementType"))
    "editEventDefinition" => {
      let index = match @schema.get(args, "index") {
        Null => -1
        Number(n, ..) if n >= 0 &&
          n <= 2147483647.0 &&
          n.to_int().to_double() == n => n.to_int()
        _ =>
          raise issue(
            "invalid-event-definition", "Expected a nonnegative integer index",
          )
      }
      let parallel = match @schema.get(args, "parallelMultiple") {
        Null => None
        True => Some(true)
        False => Some(false)
        _ =>
          raise issue(
            "invalid-event-definition", "Expected boolean parallelMultiple",
          )
      }
      EditEventDefinition(
        id~,
        parallel~,
        action=string(args, "action"),
        index~,
        definition_type=string(args, "definitionType"),
        value=string(args, "value"),
        timer_kind=string(args, "timerKind"),
        ref_id=string(args, "ref"),
      )
    }
    "setEventDefinition" =>
      SetEventDefinition(
        id~,
        definition_type=string(args, "definitionType"),
        value=string(args, "value"),
      )
    "replaceTask" => ReplaceTask(id~, type_name=string(args, "elementType"))
    "bindMessage" => BindMessage(id~, binding=message_binding(args))
    "rebindMessage" => RebindMessage(id~, binding=message_binding(args))
    "addBoundaryTimer" =>
      AddBoundaryTimer(id~, minutes=optional(args, "minutes").unwrap_or(""))
    "updateBoundaryTimer" =>
      UpdateBoundaryTimer(id~, minutes=optional(args, "minutes").unwrap_or(""))
    "updateWaypoints" =>
      UpdateWaypoints(
        address=di_address(args),
        points=@schema.array(@schema.get(args, "points")).map(p => @bpmn.Point::{
          x: number(p, "x"),
          y: number(p, "y"),
        }),
      )
    "delete" => Delete(id)
    "move" => Move(id~, x=number(args, "x"), y=number(args, "y"))
    "resize" =>
      Resize(id~, width=number(args, "width"), height=number(args, "height"))
    "moveDi" =>
      MoveDi(address=di_address(args), x=number(args, "x"), y=number(args, "y"))
    "resizeDi" =>
      ResizeDi(
        address=di_address(args),
        width=number(args, "width"),
        height=number(args, "height"),
      )
    "connect" =>
      Connect(
        id~,
        source=string(args, "source"),
        target=string(args, "target"),
        type_name=optional(args, "elementType").unwrap_or("SequenceFlow"),
      )
    "reconnect" =>
      Reconnect(
        id~,
        source=string(args, "source"),
        target=string(args, "target"),
      )
    "setDataSource" =>
      SetDataSource(
        id~,
        occurrence=source_occurrence(args),
        source=string(args, "source"),
      )
    "reconnectDataSource" =>
      ReconnectDataSource(
        id~,
        occurrence=source_occurrence(args),
        source=string(args, "source"),
        target=string(args, "target"),
      )
    "setName" => SetName(id, string(args, "name"))
    "renameId" => RenameId(id, string(args, "newId"))
    "setGatewayDefault" | "setUserTaskDefault" => {
      let flow_id = match args {
        Object(fields) =>
          match fields.get("flowId") {
            Some(Null) => None
            Some(String(value)) => Some(value)
            _ =>
              raise issue(
                "invalid-default-flow", "Provide a flow ID or null to clear the default",
              )
          }
        _ =>
          raise issue(
            "invalid-default-flow", "Provide a flow ID or null to clear the default",
          )
      }
      if command_type == "setGatewayDefault" {
        SetGatewayDefault(id~, flow_id~)
      } else {
        SetUserTaskDefault(id~, flow_id~)
      }
    }
    "createModelElement" => model_element_command(args, true)
    "moveModelElement" | "removeModelElement" | "updateModelElement" =>
      model_element_command(args, false)
    "setProperty" => {
      let property = string(args, "property")
      if property == "documentation" && optional(args, "value") is None {
        raise issue("invalid-property", "Work instructions must be a string")
      }
      SetProperty(id~, property~, value=string(args, "value"))
    }
    "setExtensionElement" => {
      guard @schema.get(args, "attributes") is Object(fields) else {
        raise issue("invalid-extension", "Expected an attribute object")
      }
      let attributes = Map([])
      for key, value in fields {
        guard value is String(text) else {
          raise issue("invalid-extension", "Expected string attribute values")
        }
        attributes[key] = text
      }
      SetExtensionElement(
        id~,
        ns_uri=string(args, "namespace"),
        element=string(args, "element"),
        prefix=optional(args, "prefix").unwrap_or("ext"),
        attributes~,
      )
    }
    "removeExtensionElement" =>
      RemoveExtensionElement(
        id~,
        ns_uri=string(args, "namespace"),
        element=string(args, "element"),
      )
    "applyTemplate" =>
      ApplyTemplateValues(
        id~,
        template=@schema.get(args, "template"),
        previous=match @schema.get(args, "previous") {
          Null => None
          value => Some(value)
        },
        generated=@schema.array(@schema.get(args, "generatedValues")).map(
          @schema.string,
        ),
      )
    "unlinkTemplate" => UnlinkTemplate(id)
    "removeTemplate" =>
      RemoveTemplate(id~, template=@schema.get(args, "template"))
    "setTemplateField" =>
      SetTemplateField(
        id~,
        template=@schema.get(args, "template"),
        field_id=string(args, "fieldId"),
        value=@schema.get(args, "value"),
        generated=@schema.array(@schema.get(args, "generatedValues")).map(
          @schema.string,
        ),
      )
    _ => raise issue("invalid-command", "Unknown edit command")
  }
}

///|
fn parse_document(args : Json) -> @bpmn.Document raise @model.Failure {
  @bpmn.parse(
    string(args, "xml"),
    extensions=@schema.array(@schema.get(args, "extensions")),
  ).0
}

///|
fn document(args : Json) -> @bpmn.Document raise @model.Failure {
  if @schema.get(args, "handle") is Number(_) {
    require_editor(args).document()
  } else {
    parse_document(args)
  }
}

///|
fn result(
  doc : @bpmn.Document,
  diagnostics : Array[@bpmn.Diagnostic],
) -> Json raise @model.Failure {
  Json::object({
    "xml": json(@bpmn.stringify(doc)),
    "diagnostics": json(diagnostics),
    "model": doc.snapshot(),
    "diagramIds": json(@bpmn.diagram_ids(doc)),
  })
}

///|
fn editor_state(
  editor : @bpmn.Editor,
  diagnostics? : Array[@bpmn.Diagnostic],
) -> Json raise @model.Failure {
  let doc = editor.document()
  guard result(doc, diagnostics.unwrap_or(doc.diagnostics)) is Object(value) else {
    abort("Invalid editor state")
  }
  value["canUndo"] = json(editor.can_undo())
  value["canRedo"] = json(editor.can_redo())
  Json::object(value)
}

///|
fn dispatch(args : Json) -> Json raise @model.Failure {
  match string(args, "op") {
    "expressionSnapshot" => expression_snapshot(parse_document(args))
    "importSnapshot" => import_snapshot(parse_document(args))
    "externalSnapshot" => external_snapshot(string(args, "xml"))
    "parse" => {
      let doc = parse_document(args)
      result(doc, doc.diagnostics)
    }
    "stringify" => json(@bpmn.stringify(document(args)))
    "stringifyInteroperable" => {
      let doc = document(args)
      if @schema.get(args, "preserveDocumentation") is True {
        json(@model.stringify_interoperable_preserving_documentation(doc))
      } else {
        json(@bpmn.stringify_interoperable(doc))
      }
    }
    "validateAppearance" => json(@bpmn.validate_appearance(document(args)))
    "validateDiagram" => json(@bpmn.validate_diagram(document(args)))
    "validateSemantics" => json(@bpmn.validate_semantics(document(args)))
    "exportProcessIR" => {
      let doc = document(args)
      let process_id = optional(args, "processId")
      let include_extensions = match @schema.get(args, "includeExtensions") {
        False => false
        _ => true
      }
      @bpmn.export_process_ir(doc, process_id?, include_extensions~)
    }
    "lint" => {
      let overrides = match @schema.get(args, "rules") {
        Object(fields) => fields
        _ => Map([])
      }
      let rules = Map([])
      for key, value in overrides {
        rules[key] = @schema.string(value)
      }
      let preset = optional(args, "preset").unwrap_or("recommended")
      if !["recommended", "correctness", "none", "business-flow"].contains(
          preset,
        ) {
        raise issue("invalid-preset", "Unknown lint preset")
      }
      json(@bpmn.lint(document(args), config={ preset, rules, }))
    }
    "layout" => {
      let direction = match @schema.get(args, "direction") {
        Null => "LR"
        String(value) => value
        _ =>
          raise issue("invalid-layout-direction", "Expected LR, RL, TB or BT")
      }
      let (doc, diagnostics) = @bpmn.layout(
        document(args),
        direction~,
        data_store_placement=optional(args, "dataStorePlacement").unwrap_or(
          "outside",
        ),
        store_lanes=@schema.get(args, "storeLanes"),
        lane_roles=@schema.get(args, "laneRoles"),
        options={
          root_id: optional(args, "rootId"),
          regenerate: @schema.get(args, "regenerate") is True,
        },
      )
      result(doc, diagnostics)
    }
    "renderView" =>
      json(
        @bpmn.render_view(document(args), options=@schema.get(args, "options")),
      )
    "lintView" =>
      json(
        @bpmn.lint_view(document(args), options=@schema.get(args, "options")),
      )
    "formatView" =>
      json(
        @bpmn.format_view(document(args), options=@schema.get(args, "options")),
      )
    "processMetrics" =>
      json(
        @bpmn.process_metrics(
          document(args),
          options=@schema.get(args, "options"),
        ),
      )
    "compareProcesses" =>
      json(
        @bpmn.compare_processes(
          parse_document(@schema.get(args, "asIs")),
          parse_document(@schema.get(args, "toBe")),
          options=@schema.get(args, "options"),
        ),
      )
    "renderComparisonMarkdown" =>
      json(
        @bpmn.render_comparison_markdown(
          @bpmn.compare_processes(
            parse_document(@schema.get(args, "asIs")),
            parse_document(@schema.get(args, "toBe")),
            options=@schema.get(args, "options"),
          ),
        ),
      )
    "renderSvgWithOptions" => {
      let opts = @bpmn.parse_svg_options_json(@schema.get(args, "options"))
      json(@bpmn.render_svg_with_options(document(args), options=opts))
    }
    "renderAnimatedSvg" => {
      let opts = @bpmn.parse_svg_options_json(@schema.get(args, "options"))
      json(@bpmn.render_animated_svg(document(args), options=opts))
    }
    "renderInteractiveSvg" => {
      let opts = @bpmn.parse_svg_options_json(@schema.get(args, "options"))
      json(@bpmn.render_interactive_svg(document(args), options=opts))
    }
    "renderSimulationSvg" => {
      let opts = @bpmn.parse_svg_options_json(@schema.get(args, "options"))
      json(@bpmn.render_simulation_svg(document(args), options=opts))
    }
    "renderDiffSvg" => {
      let opts = @bpmn.parse_svg_options_json(@schema.get(args, "options"))
      json(
        @bpmn.render_diff_svg(
          parse_document(@schema.get(args, "before")),
          parse_document(@schema.get(args, "after")),
          options=opts,
        ),
      )
    }
    "buildScene" => {
      let opts = @bpmn.parse_svg_options_json(@schema.get(args, "options"))
      json(@bpmn.build_scene(document(args), options=opts))
    }
    "planTransition" => {
      let opts_a = @bpmn.parse_svg_options_json(@schema.get(args, "optionsA"))
      let opts_b = @bpmn.parse_svg_options_json(@schema.get(args, "optionsB"))
      let scene_a = @bpmn.build_scene(document(args), options=opts_a)
      let scene_b = @bpmn.build_scene(document(args), options=opts_b)
      json(@bpmn.plan_transition(scene_a, scene_b, options=opts_b.animation))
    }
    "renderComparisonSvg" =>
      json(
        @bpmn.render_comparison_svg(
          parse_document(@schema.get(args, "asIs")),
          parse_document(@schema.get(args, "toBe")),
          options=@schema.get(args, "options"),
        ),
      )
    "renderSvg" =>
      json(
        @bpmn.render_svg(
          document(args),
          diagram_id?=optional(args, "diagramId"),
        ),
      )
    "draw" =>
      json(@bpmn.draw(document(args), diagram_id?=optional(args, "diagramId")))
    "drawDetailed" =>
      json(
        @bpmn.draw_detailed(
          document(args),
          diagram_key?=optional(args, "diagramKey"),
        ),
      )
    "renderSvgDetailed" =>
      json(
        @bpmn.render_svg_detailed(
          document(args),
          diagram_key?=optional(args, "diagramKey"),
        ),
      )
    "diffXml" =>
      json(@bpmn.diff_xml(string(args, "before"), string(args, "after")))
    "validateSimulation" =>
      json(
        @bpmn.validate_simulation(
          document(args),
          string(args, "processId"),
          start_id?=optional(args, "startId"),
        ),
      )
    "diff" =>
      json(
        @bpmn.diff(
          parse_document(@schema.get(args, "before")),
          parse_document(@schema.get(args, "after")),
        ),
      )
    "diffDetailed" =>
      json(
        @bpmn.diff_detailed(
          parse_document(@schema.get(args, "before")),
          parse_document(@schema.get(args, "after")),
        ),
      )
    "properties" => json(@bpmn.properties(document(args), string(args, "id")))
    "templateCompatible" =>
      json(
        @bpmn.template_compatible(
          document(args),
          string(args, "id"),
          @schema.get(args, "template"),
        ),
      )
    "templateFields" =>
      json(
        @bpmn.template_fields(
          document(args),
          string(args, "id"),
          @schema.get(args, "template"),
        ),
      )
    "validateTemplate" =>
      json(@bpmn.validate_template(@schema.get(args, "template")))
    "createEditor" => {
      let editor = @bpmn.Editor::new(
        parse_document(args),
        history_limit=optional_number(args, "historyLimit")
          .unwrap_or(50.0)
          .to_int(),
      )
      let id = next_handle.val
      next_handle.val += 1
      guard editor_state(editor) is Object(value) else {
        abort("Invalid editor state")
      }
      value["handle"] = json(id)
      editors[id] = editor
      Json::object(value)
    }
    "editorState" => editor_state(require_editor(args))
    "canAddBoundaryTimer" =>
      json(require_editor(args).can_add_boundary_timer(string(args, "id")))
    "boundaryTimerMinutes" =>
      match require_editor(args).boundary_timer_minutes(string(args, "id")) {
        Some(minutes) => json(minutes)
        None => Json::null()
      }
    "gatewayDefaultOptions" =>
      match require_editor(args).gateway_default_options(string(args, "id")) {
        Some(options) => json(options)
        None => Json::null()
      }
    "userTaskDefaultOptions" =>
      match require_editor(args).user_task_default_options(string(args, "id")) {
        Some(options) => json(options)
        None => Json::null()
      }
    "messageBindingOptions" =>
      match require_editor(args).message_binding_options(string(args, "id")) {
        Some(options) => json(options)
        None => Json::null()
      }
    "messageRebindingOptions" =>
      match require_editor(args).message_rebinding_options(string(args, "id")) {
        Some(options) => json(options)
        None => Json::null()
      }
    "apply" => {
      let editor = require_editor(args)
      let edit = command(@schema.get(args, "command"))
      let diagnostics = if optional(args, "diagramKey") is Some(key) {
        editor.apply_on_diagram(edit, key)
      } else {
        editor.apply(edit, diagram_id?=optional(args, "diagramId"))
      }
      editor_state(editor, diagnostics~)
    }
    "applyBatch" => {
      let editor = require_editor(args)
      guard @schema.get(args, "commands") is Array(commands) else {
        raise issue(
          "invalid-command-list", "Provide an array of editor commands",
        )
      }
      let edits = []
      for value in commands {
        edits.push(command(value))
      }
      let diagnostics = if optional(args, "diagramKey") is Some(key) {
        editor.apply_batch_on_diagram(edits, key)
      } else {
        editor.apply_batch(edits, diagram_id?=optional(args, "diagramId"))
      }
      editor_state(editor, diagnostics~)
    }
    "moveSelection" => {
      let editor = require_editor(args)
      guard @schema.get(args, "moves") is Array(moves) else {
        raise issue(
          "invalid-move-list", "Provide an array of shape destinations",
        )
      }
      let positions = moves.map(fn(destination) {
        let point : @bpmn.Point = {
          x: number(destination, "x"),
          y: number(destination, "y"),
        }
        (string(destination, "diKey"), point)
      })
      // JSON serializes nonfinite values as null. Keep invalid supplied
      // hints distinct from an omitted hint.
      let delta : @bpmn.Point? = match args {
        Object(fields) =>
          fields
          .get("delta")
          .map(hint => {
            x: optional_number(hint, "x").unwrap_or(@double.not_a_number),
            y: optional_number(hint, "y").unwrap_or(@double.not_a_number),
          })
        _ => None
      }
      let diagnostics = editor.move_selection(
        positions,
        string(args, "diagramKey"),
        delta?,
      )
      editor_state(editor, diagnostics~)
    }
    "moveTaskGrowingSubprocess" => {
      let editor = require_editor(args)
      let diagnostics = editor.move_task_growing_subprocess(
        di_address(args),
        number(args, "x"),
        number(args, "y"),
      )
      editor_state(editor, diagnostics~)
    }
    "moveTaskToLane" => {
      let editor = require_editor(args)
      let diagnostics = editor.move_task_to_lane(
        di_address(args),
        string(args, "laneId"),
        number(args, "x"),
        number(args, "y"),
      )
      editor_state(editor, diagnostics~)
    }
    "arrangeSelection" => {
      let editor = require_editor(args)
      let mode : @bpmn.ArrangeMode = match string(args, "mode") {
        "alignLeft" => AlignLeft
        "alignTop" => AlignTop
        "distributeHorizontal" => DistributeHorizontal
        "distributeVertical" => DistributeVertical
        _ =>
          raise issue(
            "invalid-arrangement", "Choose an alignment or distribution mode",
          )
      }
      let di_keys = @schema.array(@schema.get(args, "diKeys")).map(
        @schema.string,
      )
      let diagnostics = editor.arrange_selection(
        di_keys,
        string(args, "diagramKey"),
        mode,
      )
      editor_state(editor, diagnostics~)
    }
    "copySelection" | "cutSelection" => {
      let editor = require_editor(args)
      let ids = @schema.array(@schema.get(args, "ids")).map(@schema.string)
      let diagram = string(args, "diagramKey")
      json(
        if string(args, "op") == "copySelection" {
          editor.copy_selection(ids, diagram)
        } else {
          editor.cut_selection(ids, diagram)
        },
      )
    }
    "pasteSelection" => {
      let editor = require_editor(args)
      let diagnostics = editor.paste_selection(
        string(args, "fragment"),
        string(args, "diagramKey"),
        dx=number(args, "dx"),
        dy=number(args, "dy"),
      )
      editor_state(editor, diagnostics~)
    }
    "commitDocument" => {
      let editor = require_editor(args)
      let diagnostics = editor.commit_document(parse_document(args))
      editor_state(editor, diagnostics~)
    }
    "undo" => {
      let editor = require_editor(args)
      ignore(editor.undo())
      editor_state(editor)
    }
    "redo" => {
      let editor = require_editor(args)
      ignore(editor.redo())
      editor_state(editor)
    }
    "closeEditor" => {
      editors.remove(handle(args))
      Json::null()
    }
    "createSimulator" => {
      let simulator = @bpmn.Simulator::new(
        document(args),
        string(args, "processId"),
        start_id?=optional(args, "startId"),
      )
      let id = next_handle.val
      next_handle.val += 1
      simulators[id] = simulator
      json(id)
    }
    "simulationState" => json(require_simulator(args).state())
    "step" => {
      let simulator = require_simulator(args)
      let serial = serial_number(args, "serial")
      if @schema.get(args, "choices") is Null {
        json(
          simulator.step(
            serial?,
            choice?=optional(args, "choice"),
            trigger=@schema.get(args, "trigger") is True,
          ),
        )
      } else {
        guard @schema.get(args, "choices") is Array(items) &&
          @schema.get(args, "choice") is Null &&
          !(@schema.get(args, "trigger") is True) &&
          items.all(item => item is String(_)) else {
          raise issue(
            "invalid-choice", "Provide only an array of outgoing flow IDs",
          )
        }
        json(simulator.step_inclusive(items.map(@schema.string), serial?))
      }
    }
    "boundaryTargets" => json(require_simulator(args).boundary_targets())
    "triggerBoundary" => {
      let options = @schema.get(args, "host")
      let token = serial_number(options, "tokenSerial")
      let frame = serial_number(options, "frameId")
      let host : @bpmn.BoundaryHost? = match (token, frame) {
        (Some(token), None) => Some(TokenHost(token))
        (None, Some(frame)) => Some(FrameHost(frame))
        (None, None) if options is Null => None
        _ =>
          raise issue(
            "invalid-simulation-address", "Provide a tokenSerial or frameId",
          )
      }
      json(
        require_simulator(args).trigger_boundary(
          string(args, "boundaryId"),
          host?,
        ),
      )
    }
    "reset" => json(require_simulator(args).reset())
    "closeSimulator" => {
      simulators.remove(handle(args))
      Json::null()
    }
    _ => raise issue("unknown-operation", "Unknown BPMN operation")
  }
}

///|
#export_name("invoke")
pub fn invoke(input : String) -> String {
  let output = try {
    let request = @json.parse(input) catch {
      _ => raise issue("invalid-request", "Request must be JSON")
    }
    Json::object({ "ok": Json::boolean(true), "value": dispatch(request) })
  } catch {
    @model.Failure::Failure(diagnostic) =>
      Json::object({
        "ok": Json::boolean(false),
        "diagnostic": json(diagnostic),
      })
  }
  output.stringify()
}
