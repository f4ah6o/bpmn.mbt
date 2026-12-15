///|
fn check_data_object(
  doc : @model.Document,
  object_id : String,
  parent : Int32?,
) -> Unit raise @model.Failure {
  let object = @model_ops.required(doc, object_id)
  if !@model_ops.kind(object, "DataObject") ||
    parent is None ||
    object.parent != parent {
    raise @model_ops.fail(
      "invalid-data-object",
      "Expected a DataObject in the same flow container",
      id=object_id,
    )
  }
}

///|
pub fn bind_data_object(
  doc : @model.Document,
  entry : @model.Entry,
  object_id : String,
) -> Bool raise @model.Failure {
  if !@model_ops.kind(entry, "DataObjectReference") {
    raise @model_ops.fail(
      "invalid-data-object-reference",
      "Expected a DataObjectReference",
      id=@model_ops.id(entry),
    )
  }
  check_data_object(doc, object_id, entry.parent)
  if @model_ops.node_ref(doc, entry, "dataObjectRef") == object_id {
    return false
  }
  entry.node.set("dataObjectRef", object_id)
  true
}
