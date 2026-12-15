///|
let data_object_source : String =
  #|<b:definitions xmlns:b="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:p="urn:files" targetNamespace="urn:files">
  #|  <b:process id="Process">
  #|    <b:task id="Task"/>
  #|    <b:dataObject id="Original"/>
  #|    <b:dataObjectReference id="OldRef" dataObjectRef="p:Original"/>
  #|    <b:subProcess id="Nested"><b:dataObject id="Inner"/></b:subProcess>
  #|    <b:textAnnotation id="Comment"><b:text>description</b:text></b:textAnnotation>
  #|  </b:process>
  #|</b:definitions>

///|
fn add_file(reference : String, object : String) -> Command {
  CreateDataObjectReference(
    parent="Process",
    id=reference,
    data_object_id=object,
    name="CSV",
    x=200,
    y=120,
  )
}

///|
test "create and reuse DataObject with one DI for each reference and exact history" {
  let editor = Editor::new(parse(data_object_source).0)
  let before = stringify(editor.document())
  // Deliberately collide with the preferred DI ID.
  ignore(editor.apply(add_file("File", "File_di")))
  let after = stringify(editor.document())
  let doc = parse(after).0
  let reference = doc.lookup("File").unwrap()
  assert_eq(@model_ops.node_ref(doc, reference, "dataObjectRef"), "File_di")
  assert_eq(doc.lookup("File_di").unwrap().kind, "bpmn:DataObject")
  assert_eq(doc.lookup("File_di_2").unwrap().kind, "bpmndi:BPMNShape")
  assert_true(editor.undo())
  assert_eq(stringify(editor.document()), before)
  assert_true(editor.redo())
  assert_eq(stringify(editor.document()), after)
  ignore(editor.apply(add_file("Other", "File_di")))
  let rebound = BindDataObject(id="Other", data_object_id="Original")
  ignore(editor.apply(rebound))
  let doc = editor.document()
  assert_eq(
    @model_ops.node_ref(doc, doc.lookup("Other").unwrap(), "dataObjectRef"),
    "Original",
  )
  assert_eq(
    @model_ops.node_ref(doc, doc.lookup("File").unwrap(), "dataObjectRef"),
    "File_di",
  )
}

///|
test "binding is semantic, idempotent and rejects invalid edits atomically" {
  let editor = Editor::new(parse(data_object_source).0)
  let before = stringify(editor.document())
  ignore(editor.apply(BindDataObject(id="OldRef", data_object_id="Original")))
  assert_eq(stringify(editor.document()), before)
  assert_false(editor.can_undo())
  for
    edit in [
      add_file("File", "File"),
      add_file("File", ""),
      add_file("File", "Task"),
      add_file("File", "Inner"),
      add_file("OldRef", "New"),
      BindDataObject(id="Task", data_object_id="Original"),
      BindDataObject(id="OldRef", data_object_id="Task"),
      BindDataObject(id="OldRef", data_object_id="Inner"),
      BindDataObject(id="OldRef", data_object_id="Missing"),
    ] {
    let failed = try {
      ignore(editor.apply(edit))
      false
    } catch {
      @model.Failure::Failure(_) => true
    }
    assert_true(failed)
    assert_eq(stringify(editor.document()), before)
    assert_false(editor.can_undo())
  }
}
