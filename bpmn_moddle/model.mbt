///|
pub let bpmn = "http://www.omg.org/spec/BPMN/20100524/MODEL"

///|
pub let bpmndi = "http://www.omg.org/spec/BPMN/20100524/DI"

///|
pub let dc = "http://www.omg.org/spec/DD/20100524/DC"

///|
pub let di = "http://www.omg.org/spec/DD/20100524/DI"

///|
let xsi = "http://www.w3.org/2001/XMLSchema-instance"

///|
#derive(ToJson)
pub(all) struct Diagnostic {
  code : String
  severity : String
  message : String
  element_id : String?
  line : Int32?
  column : Int32?
}

///|
pub(all) suberror Failure {
  Failure(Diagnostic)
}

///|
pub struct Entry {
  node : @tree.Element
  kind : String
  property : String
  parent : Int32?
  index : Int32
  priv child_indices : Array[Int32]
  priv identity : String?
  priv id_property : (String, String)?
  scope : Map[String, String]
}

///|
pub struct Document {
  tree : @tree.Tree
  registry : @moddle.Registry
  extensions : Array[Json]
  mut entries : Array[Entry]
  mut ids : Map[String, Int32]
  mut diagnostics : Array[Diagnostic]
}

///|
pub fn diagnostic(
  code : String,
  message : String,
  element_id? : String,
  severity~ : String = "error",
) -> Diagnostic {
  { code, message, severity, element_id, line: None, column: None, }
}

///|
pub fn Entry::id(self : Entry) -> String? {
  self.identity
}

///|
pub fn Entry::located(
  self : Entry,
  code : String,
  message : String,
  severity~ : String = "warning",
) -> Diagnostic {
  {
    code,
    message,
    severity,
    element_id: self.id(),
    line: if self.node.line > 0 {
      Some(self.node.line)
    } else {
      None
    },
    column: if self.node.column > 0 {
      Some(self.node.column)
    } else {
      None
    },
  }
}

///|
fn read_tree(xml : String) -> @tree.Tree raise Failure {
  let tree = @tree.parse(xml) catch {
    @tree.Invalid(message, line, column) =>
      raise Failure({
        code: "invalid-xml",
        message,
        severity: "error",
        element_id: None,
        line: Some(line),
        column: Some(column),
      })
  }
  if tree.root.uri != bpmn || tree.root.name_part != "definitions" {
    raise Failure({
      code: "invalid-root",
      message: "Expected BPMN definitions",
      severity: "error",
      element_id: None,
      line: Some(tree.root.line),
      column: Some(tree.root.column),
    })
  }
  tree
}

///|
let builtin_registry : @moddle.Registry = @moddle.Registry::new(descriptors())

///|
fn create_document(
  tree : @tree.Tree,
  registry : @moddle.Registry,
  extensions : Array[Json],
) -> Document {
  let doc = {
    tree,
    registry,
    extensions,
    entries: [],
    ids: {},
    diagnostics: [],
  }
  doc.reindex()
  doc
}

///|
pub fn parse(
  xml : String,
  extensions~ : Array[Json] = [],
) -> (Document, Array[Diagnostic]) raise Failure {
  let tree = read_tree(xml)
  let registry = if extensions.is_empty() {
    builtin_registry
  } else {
    let schema = descriptors()
    schema.append(extensions)
    @moddle.Registry::new(schema)
  }
  let doc = create_document(tree, registry, extensions.copy())
  (doc, doc.diagnostics)
}

///|
pub fn stringify(document : Document) -> String raise Failure {
  @tree.write(document.tree) catch {
    _ =>
      raise Failure(
        diagnostic("invalid-xml-output", "Cannot serialize the XML tree"),
      )
  }
}

///|
pub fn Document::copy(self : Document) -> Document raise Failure {
  create_document(read_tree(stringify(self)), self.registry, self.extensions)
}

///|
pub fn Document::lookup(self : Document, id : String) -> Entry? {
  self.ids.get(id).map(fn(i) { self.entries[i] })
}

///|
pub fn Document::parent(self : Document, entry : Entry) -> Entry? {
  entry.parent.map(fn(i) { self.entries[i] })
}

///|
pub fn Document::is_a(self : Document, entry : Entry, kind : String) -> Bool {
  self.registry.is_a(entry.kind, kind)
}

///|
pub fn Document::children(self : Document, entry : Entry) -> Array[Entry] {
  entry.child_indices.map(fn(index) { self.entries[index] })
}

///|
fn declared_kind(
  doc : Document,
  node : @tree.Element,
  scope : Map[String, String],
) -> String {
  let direct = doc.registry.type_for(node.uri, node.name_part)
  guard node.get("type", uri=xsi) is Some(value) else { return direct }
  let (uri, name) = resolve_name(value, scope)
  doc.registry.xsi_type(uri, name).unwrap_or(direct)
}

///|
fn resolve_name(
  value : String,
  scope : Map[String, String],
) -> (String, String) {
  match value.split_once(":") {
    Some((prefix, suffix)) =>
      (scope.get(prefix.to_owned()).unwrap_or(""), suffix.to_owned())
    None => (scope.get("").unwrap_or(""), value)
  }
}

///|
fn add(doc : Document, node : @tree.Element, parent : Entry?) -> Unit {
  let scope = match parent {
    Some(entry) => entry.scope.copy()
    None => {}
  }
  for prefix, uri in node.declarations {
    scope[prefix] = uri
  }
  let mut kind = declared_kind(doc, node, scope)
  let mut property_name = node.name_part
  if parent is Some(owner) {
    let candidates = doc.registry.properties(owner.kind)
    let exact = candidates
      .iter()
      .find_first(fn(p) {
        !p.attribute && !p.body && p.name == node.name_part && p.uri == node.uri
      })
    if exact is Some(p) {
      property_name = p.name
      if kind == "" && !p.reference {
        kind = p.kind
      }
    } else if kind != "" &&
      candidates
      .iter()
      .find_first(fn(p) {
        !p.attribute &&
        !p.reference &&
        !p.body &&
        doc.registry.is_a(kind, p.kind)
      })
      is Some(p) {
      property_name = p.name
    }
  }
  let index = doc.entries.length()
  let id_property = doc.registry
    .properties(kind)
    .iter()
    .find_first(fn(p) { p.identifier && p.attribute })
    .map(fn(p) { (p.name, attr_uri(doc.registry, kind, p)) })
  // Semantic.xsd derives tInputOutputBinding from tBaseElement. The
  // descriptor omits its inherited ID, but XML references can address it.
  let id_property = if id_property is None &&
    node.uri == bpmn &&
    node.name_part == "ioBinding" &&
    kind == "bpmn:InputOutputBinding" {
    Some(("id", ""))
  } else {
    id_property
  }
  let identity = id_property.bind(fn(pair) {
    let (name, uri) = pair
    node.get(name, uri~)
  })
  let entry = {
    node,
    kind,
    property: property_name,
    parent: parent.map(fn(p) { p.index }),
    index,
    scope,
    child_indices: [],
    identity,
    id_property,
  }
  doc.entries.push(entry)
  if parent is Some(owner) {
    owner.child_indices.push(index)
  }
  if entry.id() is Some(id) && id != "" {
    if doc.ids.contains(id) {
      doc.diagnostics.push(
        entry.located("duplicate-id", "Duplicate ID " + id, severity="error"),
      )
    } else {
      doc.ids[id] = index
    }
  }
  for child in node.children() {
    add(doc, child, Some(entry))
  }
}

///|
pub struct Reference {
  location : Entry
  descriptor : @moddle.Property
  owner : Entry
  property : String
  text : String
  target : Entry?
}

///|
fn reference_target(doc : Document, owner : Entry, value : String) -> Entry? {
  match value.split_once(":") {
    Some((prefix, suffix)) => {
      guard owner.scope.get(prefix.to_owned()) ==
        doc.tree.root.get("targetNamespace") &&
        owner.scope.contains(prefix.to_owned()) else {
        return None
      }
      doc.lookup(suffix.to_owned())
    }
    None => doc.lookup(value)
  }
}

///|
fn tokens(value : String, many : Bool) -> Array[String] {
  let trimmed = value.trim().to_owned()
  if !many {
    return if trimmed == "" { [] } else { [trimmed] }
  }
  trimmed
  .replace_all(old="\t", new=" ")
  .replace_all(old="\n", new=" ")
  .replace_all(old="\r", new=" ")
  .split(" ")
  .filter_map(fn(v) { if v.is_empty() { None } else { Some(v.to_owned()) } })
  .to_array()
}

///|
fn xml_scalar_reference(entry : Entry, name : String) -> Bool {
  entry.node.uri == bpmn &&
  (
    (
      entry.kind == "bpmn:SequenceFlow" &&
      entry.node.name_part == "sequenceFlow" &&
      (name == "sourceRef" || name == "targetRef")
    ) ||
    (
      entry.kind == "bpmn:ExclusiveGateway" &&
      entry.node.name_part == "exclusiveGateway" &&
      name == "default"
    ) ||
    (
      entry.kind == "bpmn:BoundaryEvent" &&
      entry.node.name_part == "boundaryEvent" &&
      name == "attachedToRef"
    )
  )
}

///|
fn xml_reference_token(value : String) -> String {
  value.trim(chars=" \t\r\n").to_owned()
}

///|
fn attribute_tokens(
  entry : Entry,
  property : @moddle.Property,
  value : String,
) -> Array[String] {
  if property.uri == bpmn && xml_scalar_reference(entry, property.name) {
    let token = xml_reference_token(value)
    if token == "" {
      []
    } else {
      [token]
    }
  } else {
    tokens(value, property.many)
  }
}

///|
fn attr_uri(
  registry : @moddle.Registry,
  owner : String,
  property : @moddle.Property,
) -> String {
  match registry.type_by_name(owner) {
    Some(entry) if entry.uri == property.uri ||
      [bpmn, bpmndi, dc, di].contains(property.uri) => ""
    _ => property.uri
  }
}

///|
/// Resolve the effective Documentation textFormat attribute namespace and default.
pub fn Document::documentation_format(self : Document) -> (String, Bool)? {
  let kind = "bpmn:Documentation"
  let formats = self.registry
    .properties(kind)
    .filter(property => {
      property.name == "textFormat" && (property.attribute || property.body)
    })
  guard formats is [format] &&
    format.attribute &&
    !format.body &&
    !format.reference &&
    !format.identifier &&
    !format.many &&
    format.kind == "String" else {
    return None
  }
  Some(
    (
      attr_uri(self.registry, kind, format),
      format.default_value is Some(String("text/plain")),
    ),
  )
}

///|
pub fn Document::references(self : Document) -> Array[Reference] {
  let result = []
  for entry in self.entries {
    self.collect_references(entry, result)
  }
  result
}

///|
pub fn Document::references_from(
  self : Document,
  entry : Entry,
) -> Array[Reference] {
  let result = []
  self.collect_references(entry, result)
  result
}

///|
fn Document::collect_references(
  self : Document,
  entry : Entry,
  result : Array[Reference],
) -> Unit {
  for property in self.registry.properties(entry.kind) {
    if !property.reference {
      continue
    }
    if property.attribute {
      let value = entry.node
        .get(property.name, uri=attr_uri(self.registry, entry.kind, property))
        .unwrap_or("")
      for value in attribute_tokens(entry, property, value) {
        result.push(Reference::{
          location: entry,
          descriptor: property,
          owner: entry,
          property: property.name,
          text: value,
          target: reference_target(self, entry, value),
        })
      }
      // The upstream descriptor represents participant mappings as
      // attributes. Semantic.xsd serializes both as QName children.
      if entry.kind != "bpmn:ParticipantAssociation" ||
        property.uri != bpmn ||
        !(property.name == "innerParticipantRef" ||
        property.name == "outerParticipantRef") {
        continue
      }
    }
    // Semantic.xsd uses singular tags for these two plural descriptor
    // properties. Retain the original element when updating its text.
    let xml_name = if property.uri == bpmn {
      match property.name {
        "messageFlowRefs" if self.is_a(entry, "bpmn:ConversationNode") =>
          "messageFlowRef"
        "endPointRefs" if entry.kind == "bpmn:Participant" => "endPointRef"
        _ => property.name
      }
    } else {
      property.name
    }
    for child in self.children(entry) {
      if child.node.uri != property.uri ||
        (
          child.node.name_part != property.name &&
          child.node.name_part != xml_name
        ) {
        continue
      }
      for value in tokens(child.node.text(), false) {
        result.push(Reference::{
          location: child,
          descriptor: property,
          owner: entry,
          property: property.name,
          text: value,
          target: reference_target(self, child, value),
        })
      }
    }
  }
}

///|
pub fn Document::reindex(self : Document) -> Unit {
  self.entries = []
  self.ids = {}
  self.diagnostics = []
  add(self, self.tree.root, None)
  for reference in self.references() {
    if reference.target is None {
      self.diagnostics.push(
        reference.owner.located(
          "unresolved-reference",
          "Unresolved " + reference.property + " reference " + reference.text,
        ),
      )
    }
  }
}

///|
pub fn typed_value(kind : String, text : String) -> Json {
  match kind {
    "Boolean" => Json::boolean(text == "true" || text == "1")
    "Real" => {
      let number = @string.parse_double(text) catch {
        _ => return Json::string(text)
      }
      if number.is_nan() || number.is_inf() {
        Json::string(text)
      } else {
        Json::number(number)
      }
    }
    "Integer" => {
      let value = @string.parse_int(text) catch {
        _ => return Json::string(text)
      }
      @json.ToJson::to_json(value)
    }
    _ => Json::string(text)
  }
}

///|
pub fn Document::attribute(
  self : Document,
  entry : Entry,
  name : String,
) -> Json? {
  let (expected_uri, name) = match name.split_once(":") {
    Some((prefix, part)) =>
      (
        Some(self.registry.uri_for(prefix.to_owned()).unwrap_or("")),
        part.to_owned(),
      )
    None => (None, name)
  }
  for property in self.registry.properties(entry.kind) {
    if property.name == name &&
      (property.attribute || property.body) &&
      (expected_uri is None || expected_uri == Some(property.uri)) {
      let value = if property.body {
        Some(entry.node.text())
      } else {
        entry.node.get(name, uri=attr_uri(self.registry, entry.kind, property))
      }
      return match value {
        Some(text) => Some(typed_value(property.kind, text))
        None => property.default_value
      }
    }
  }
  None
}

///|
fn name_start(c : Int32) -> Bool {
  c == 0x5F ||
  (c >= 0x41 && c <= 0x5A) ||
  (c >= 0x61 && c <= 0x7A) ||
  (c >= 0xC0 && c <= 0xD6) ||
  (c >= 0xD8 && c <= 0xF6) ||
  (c >= 0xF8 && c <= 0x2FF) ||
  (c >= 0x370 && c <= 0x37D) ||
  (c >= 0x37F && c <= 0x1FFF) ||
  (c >= 0x200C && c <= 0x200D) ||
  (c >= 0x2070 && c <= 0x218F) ||
  (c >= 0x2C00 && c <= 0x2FEF) ||
  (c >= 0x3001 && c <= 0xD7FF) ||
  (c >= 0xF900 && c <= 0xFDCF) ||
  (c >= 0xFDF0 && c <= 0xFFFD) ||
  (c >= 0x10000 && c <= 0xEFFFF)
}

///|
pub fn valid_id(id : String) -> Bool {
  let chars = id.to_array()
  if chars.is_empty() || !name_start(chars[0].to_int()) {
    return false
  }
  chars.all(fn(char) {
    let c = char.to_int()
    name_start(c) ||
    c == 0x2D ||
    c == 0x2E ||
    (c >= 0x30 && c <= 0x39) ||
    c == 0xB7 ||
    (c >= 0x300 && c <= 0x36F) ||
    (c >= 0x203F && c <= 0x2040)
  })
}

///|
pub fn Document::rename_id(
  self : Document,
  before : String,
  after : String,
) -> Unit raise Failure {
  guard self.lookup(before) is Some(entry) && valid_id(after) else {
    raise Failure(
      diagnostic("invalid-id", "Invalid ID rename", element_id=before),
    )
  }
  if before == after {
    return
  }
  if self.ids.contains(after) ||
    self.entries.filter(fn(e) { e.id() == Some(before) }).length() != 1 {
    raise Failure(
      diagnostic(
        "duplicate-id",
        "ID rename is ambiguous or the new ID already exists",
        element_id=after,
      ),
    )
  }
  for reference in self.references() {
    guard reference.target is Some(target) && target.index == entry.index else {
      continue
    }
    let next = match reference.text.split_once(":") {
      Some((prefix, _)) => prefix.to_owned() + ":" + after
      None => after
    }
    if reference.location.index == reference.owner.index {
      let uri = self.attribute_uri(reference.owner, reference.descriptor)
      let values = tokens(
        reference.location.node.get(reference.property, uri~).unwrap_or(""),
        reference.descriptor.many,
      )
      reference.location.node.set(
        reference.property,
        values
        .map(fn(v) { if v == reference.text { next } else { v } })
        .join(" "),
        uri~,
      )
    } else {
      reference.location.node.set_text(next)
    }
  }
  if entry.id_property is Some((name, uri)) {
    entry.node.set(name, after, uri~)
  }
  self.reindex()
}

///|
#derive(ToJson)
priv struct SnapshotAttribute {
  uri : String
  name : String
  value : String
}

///|
#derive(ToJson)
priv struct SnapshotEntry {
  id : String?
  type_name : String
  tag : String
  uri : String
  property : String
  parent : Int32?
  attributes : Array[SnapshotAttribute]
  text : String
}

///|
#derive(ToJson)
priv struct SnapshotReference {
  owner : Int32
  property : String
  text : String
  target : Int32?
}

///|
#derive(ToJson)
priv struct Snapshot {
  elements : Array[SnapshotEntry]
  references : Array[SnapshotReference]
}

///|
pub fn Document::snapshot(self : Document) -> Json {
  let elements = self.entries.map(fn(entry) {
    let attributes = entry.node.attributes.map(fn(a) {
      { uri: a.uri, name: a.name_part, value: a.value, }
    })
    {
      id: entry.id(),
      type_name: entry.kind,
      tag: entry.node.name_part,
      uri: entry.node.uri,
      property: entry.property,
      parent: entry.parent,
      attributes,
      text: entry.node.text(),
    }
  })
  let references = self
    .references()
    .map(fn(r) {
      SnapshotReference::{
        owner: r.owner.index,
        property: r.property,
        text: r.text,
        target: r.target.map(fn(x) { x.index }),
      }
    })
  @json.ToJson::to_json(Snapshot::{ elements, references, })
}

///|
pub fn Document::resolve(
  self : Document,
  owner : Entry,
  value : String,
) -> Entry? {
  if value == "" {
    None
  } else {
    reference_target(self, owner, value)
  }
}

///|
/// Resolve an unqualified reference attribute without modifying its authored value.
pub fn Document::resolve_ref_attribute(
  self : Document,
  owner : Entry,
  name : String,
) -> Entry? {
  owner.node
  .get(name)
  .bind(value => {
    let token = if xml_scalar_reference(owner, name) {
      xml_reference_token(value)
    } else {
      value
    }
    self.resolve(owner, token)
  })
}

///|
pub fn remove_reference(doc : Document, reference : Reference) -> Unit {
  let owner = reference.owner
  let property = reference.descriptor
  if reference.location.index == owner.index {
    let uri = doc.attribute_uri(owner, property)
    let keep = attribute_tokens(
      owner,
      property,
      owner.node.get(property.name, uri~).unwrap_or(""),
    ).filter(fn(v) { v != reference.text })
    if keep.is_empty() {
      owner.node.unset(property.name, uri~)
    } else {
      owner.node.set(property.name, keep.join(" "), uri~)
    }
  } else {
    for i = owner.node.content.length() - 1; i >= 0; i = i - 1 {
      if owner.node.content[i] is @tree.Child(child) &&
        physical_equal(child.content, reference.location.node.content) {
        ignore(owner.node.content.remove(i))
        break
      }
    }
  }
}

///|
pub fn Document::attribute_uri(
  self : Document,
  entry : Entry,
  property : @moddle.Property,
) -> String {
  attr_uri(self.registry, entry.kind, property)
}
