///|
pub(all) struct Attribute {
  qualified : String
  uri : String
  name_part : String
  mut value : String
}

///|
pub(all) enum Content {
  Child(Element)
  Text(String)
  CData(String)
  Comment(String)
  PI(String, String)
  Declaration(String, String?)
}

///|
pub(all) struct Element {
  qualified : String
  uri : String
  name_part : String
  attributes : Array[Attribute]
  declarations : Map[String, String]
  content : Array[Content]
  line : Int32
  column : Int32
}

///|
pub(all) struct Tree {
  content : Array[Content]
  root : Element
}

///|
pub(all) suberror Failure {
  Invalid(String, Int32, Int32)
}

///|
pub let max_element_depth : Int32 = 512

///|
fn convert(
  element : @xml.NamespaceElement,
  line : Int32,
  column : Int32,
) -> Element {
  let attributes = element.attributes.map(fn(a) {
    {
      qualified: a.name.qualified_name,
      uri: a.name.namespace_uri.unwrap_or(""),
      name_part: a.name.local_name,
      value: a.value,
    }
  })
  let declarations = Map([])
  for d in element.namespace_declarations {
    declarations[d.prefix.unwrap_or("")] = d.namespace_uri
  }
  {
    qualified: element.name.qualified_name,
    uri: element.name.namespace_uri.unwrap_or(""),
    name_part: element.name.local_name,
    attributes,
    declarations,
    content: [],
    line,
    column,
  }
}

///|
pub fn parse(source : String) -> Tree raise Failure {
  let reader = @xml.NamespaceReader::from_string(source)
  let stack : Array[Element] = []
  let content : Array[Content] = []
  let mut root = None
  while true {
    let event = reader.read_event() catch {
      @xml.XmlError::At(error~, span~) =>
        raise Invalid(error.to_string(), span.start.line, span.start.column)
    }
    let line = event.span.start.line
    let column = event.span.start.column
    let target = match stack.last() {
      Some(parent) => parent.content
      None => content
    }
    match event.kind {
      Start(e) | Empty(e) => {
        if stack.length() >= max_element_depth {
          raise Invalid(
            "XML nesting exceeds \{max_element_depth} elements",
            line,
            column,
          )
        }
        let node = convert(e, line, column)
        if stack.is_empty() {
          root = Some(node)
        }
        target.push(Child(node))
        if event.kind is Start(_) {
          stack.push(node)
        }
      }
      End(_) => ignore(stack.pop())
      Text(value) => target.push(Text(value))
      CData(value) => target.push(CData(value))
      Comment(value) => target.push(Comment(value))
      PI(target=name, data~) => target.push(PI(name, data))
      Decl(version~, standalone~, ..) =>
        target.push(Declaration(version, standalone))
      DocType(_) =>
        raise Invalid("DTD declarations are prohibited", line, column)
      Eof => break
    }
  }
  match root {
    Some(root) => { content, root, }
    None => raise Invalid("XML document has no root element", 1, 1)
  }
}

///|
pub fn Element::new(
  name_part : String,
  uri : String,
  prefix : String,
) -> Element {
  let declarations = Map([])
  declarations[prefix] = uri
  {
    qualified: if prefix == "" {
      name_part
    } else {
      prefix + ":" + name_part
    },
    name_part,
    uri,
    attributes: [],
    declarations,
    content: [],
    line: 0,
    column: 0,
  }
}

///|
pub fn Element::get(
  self : Element,
  name_part : String,
  uri~ : String = "",
) -> String? {
  for attribute in self.attributes {
    if attribute.name_part == name_part && attribute.uri == uri {
      return Some(attribute.value)
    }
  }
  None
}

///|
pub fn Element::set(
  self : Element,
  name_part : String,
  value : String,
  uri~ : String = "",
  prefix~ : String = "",
) -> Unit {
  for attribute in self.attributes {
    if attribute.name_part == name_part && attribute.uri == uri {
      attribute.value = value
      return
    }
  }
  if prefix != "" {
    self.declarations[prefix] = uri
  }
  self.attributes.push({
    name_part,
    uri,
    value,
    qualified: if prefix == "" {
      name_part
    } else {
      prefix + ":" + name_part
    },
  })
}

///|
pub fn Element::unset(
  self : Element,
  name_part : String,
  uri~ : String = "",
) -> Unit {
  for i, attribute in self.attributes {
    if attribute.name_part == name_part && attribute.uri == uri {
      ignore(self.attributes.remove(i))
      return
    }
  }
}

///|
pub fn Element::children(self : Element) -> Array[Element] {
  self.content.filter_map(fn(item) {
    match item {
      Child(child) => Some(child)
      _ => None
    }
  })
}

///|
pub fn Element::append(self : Element, child : Element) -> Unit {
  self.content.push(Child(child))
}

///|
pub fn Element::text(self : Element) -> String {
  let out = StringBuilder()
  for item in self.content {
    match item {
      Text(text) | CData(text) => out.write_string(text)
      _ => ()
    }
  }
  out.to_string()
}

///|
pub fn Element::set_text(self : Element, value : String) -> Unit {
  for index = self.content.length() - 1; index >= 0; index = index - 1 {
    if self.content[index] is Text(_) || self.content[index] is CData(_) {
      ignore(self.content.remove(index))
    }
  }
  self.content.push(Text(value))
}

///|
pub fn write(tree : Tree) -> String raise @xml.WriterError {
  let writer = @xml.Writer::new()
  for item in tree.content {
    write_item(writer, item)
  }
  writer.to_string()
}

///|
fn write_item(
  writer : @xml.Writer,
  item : Content,
) -> Unit raise @xml.WriterError {
  match item {
    Child(node) => {
      let attrs = node.declarations
        .to_array()
        .map(fn(pair) {
          let (prefix, uri) = pair
          (if prefix == "" { "xmlns" } else { "xmlns:" + prefix }, uri)
        })
      attrs.append(node.attributes.map(fn(a) { (a.qualified, a.value) }))
      if node.content.is_empty() {
        writer.empty_element(node.qualified, attrs)
      } else {
        writer.start_element(node.qualified, attrs)
        for child in node.content {
          write_item(writer, child)
        }
        writer.end_element(node.qualified)
      }
    }
    Text(text) => writer.text(text)
    CData(text) => writer.cdata(text)
    Comment(text) => writer.comment(text)
    PI(name, data) =>
      writer.write_event(
        make_event(
          "<?" + name + (if data == "" { "" } else { " " + data }) + "?>",
        ),
      )
    Declaration(version, standalone) => {
      let tail = match standalone {
        Some(value) => " standalone=\"" + value + "\""
        None => ""
      }
      writer.write_event(
        make_event(
          "<?xml version=\"" + version + "\" encoding=\"UTF-8\"" + tail + "?>",
        ),
      )
    }
  }
}

///|
fn make_event(xml : String) -> @xml.Event raise @xml.WriterError {
  @xml.Reader::from_string(xml).read_event() catch {
    error => raise @xml.WriterError::InvalidContent(error.to_string())
  }
}
