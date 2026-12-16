///|
/// BPMN 2.0.2 §10.4.3 defines a small XPath 1.0 extension vocabulary.
/// Tokenize only enough to recognize calls and their literal arguments.
/// Never evaluate authored XPath or infer types for computed expressions.
fn xpath_tokens(value : String) -> Array[String] {
  let chars = value.to_array()
  let tokens = []
  let mut i = 0
  while i < chars.length() {
    let first = chars[i]
    let start = i
    i += 1
    if [' ', '\n', '\r', '\t'].contains(first) {
      continue
    }
    if first == '\'' || first == '"' {
      while i < chars.length() && chars[i] != first {
        i += 1
      }
      if i == chars.length() {
        return []
      }
      i += 1
    } else if xpath_name_char(first) {
      while i < chars.length() && xpath_name_char(chars[i]) {
        i += 1
      }
    }
    tokens.push(String::from_array(chars[start:i]))
  }
  tokens
}

///|
fn xpath_name_char(c : Char) -> Bool {
  (c >= 'a' && c <= 'z') ||
  (c >= 'A' && c <= 'Z') ||
  (c >= '0' && c <= '9') ||
  ['_', '-', ':', '.'].contains(c) ||
  c.to_int() > 127
}

///|
fn xpath_accessors(
  doc : Document,
  e : Entry,
) -> Array[(String, Array[String]?)] {
  guard uses_xpath(doc, e) else { return [] }
  let text = e.node.text()
  guard text.contains("get") else { return [] }
  let tokens = xpath_tokens(text)
  let result = []
  // A computed I/O name need not be a literal. Count only separators
  // directly inside its call, leaving nested functions and strings intact.
  let opens = []
  let multiple : Map[Int32, Bool] = Map([])
  for i, token in tokens {
    if token == "(" {
      opens.push(i)
    } else if token == ")" {
      ignore(opens.pop())
    } else if token == "," && opens.last() is Some(open) {
      multiple[open] = true
    }
  }
  for i, token in tokens {
    guard tokens.get(i + 1) == Some("(") else { continue }
    let name = match token.split_once(":") {
      Some((prefix, local_name)) => {
        guard e.scope.get(prefix.to_owned()) == Some(@model.bpmn) else {
          continue
        }
        local_name.to_owned()
      }
      None => token
    }
    guard [
      "getDataObject", "getDataInput", "getDataOutput", "getProcessProperty", "getActivityProperty",
      "getEventProperty", "getProcessInstanceAttribute", "getActivityInstanceAttribute",
      "getChoreographyInstanceAttribute",
    ].contains(name) else {
      continue
    }
    let args = []
    let mut j = i + 2
    while tokens.get(j) is Some(arg) &&
          (arg.has_prefix("'") || arg.has_prefix("\"")) {
      args.push(arg[1:arg.length() - 1].to_owned())
      j += 1
      if tokens.get(j) != Some(",") {
        break
      }
      j += 1
    }
    if tokens.get(j) == Some(")") && tokens.get(j - 1) != Some(",") {
      result.push((name, Some(args)))
    } else if (name == "getDataInput" || name == "getDataOutput") &&
      multiple.contains(i + 1) {
      // An empty list also fails the one-argument signature.
      result.push((name, Some([])))
    } else {
      result.push((name, None))
    }
  }
  result
}

///|
/// The optional process name is for access to an enclosing scope.
/// Unknown names may be supplied externally. Only flag provable mistakes.
fn check_xpath(doc : Document, expression : Entry, report : Report) -> Unit {
  for call in xpath_accessors(doc, expression) {
    let (name, args) = call
    // Tables 10.65, 10.67 and 10.68 require literal names. Table
    // 10.66 only requires string-valued input/output names.
    if args is None && (name == "getDataInput" || name == "getDataOutput") {
      continue
    }
    let scoped = [
      "getDataObject", "getProcessProperty", "getProcessInstanceAttribute",
    ].contains(name)
    let count = if [
        "getActivityProperty", "getEventProperty", "getActivityInstanceAttribute",
      ].contains(name) {
      2
    } else {
      1
    }
    guard args is Some(values) &&
      (values.length() == count || (scoped && values.length() == 2)) else {
      report(
        "xpath-arguments",
        expression,
        name + " does not match the BPMN XPath argument signature",
      )
      continue
    }
    guard scoped &&
      ancestor_of_type(doc, expression, "FlowElementsContainer") is Some(index) else {
      continue
    }
    let scope = doc.entries[index]
    if values.length() == 2 {
      let mut possible = false
      for current = doc.parent(scope) {
        guard current is Some(owner) &&
          is_a(doc, owner, "FlowElementsContainer") else {
          break
        }
        if attr(owner, "name") == "" || attr(owner, "name") == values[0] {
          possible = true
          break
        }
        continue doc.parent(owner)
      }
      if !possible {
        report(
          "xpath-process", expression, "Specify a process name only when reading from an enclosing scope",
        )
      }
    } else if name != "getProcessInstanceAttribute" && values[0] != "" {
      let type_name = if name == "getDataObject" {
        "DataObject"
      } else {
        "Property"
      }
      let declared = fn(owner) {
        children_of(doc, owner, type_name).any(item => {
          attr(item, "name") == values[0]
        })
      }
      if !declared(scope) {
        for current = doc.parent(scope) {
          guard current is Some(owner) &&
            is_a(doc, owner, "FlowElementsContainer") else {
            break
          }
          if declared(owner) {
            report(
              "xpath-process", expression, "Access to outer data requires its enclosing process name",
            )
            break
          }
          continue doc.parent(owner)
        }
      }
    }
  }
}

///|
/// A conditional top-level start cannot read a yet-to-be-created instance.
/// Event subprocesses instead run in a live parent context. Check referenced
/// declarations at their use, independent of where the definition is stored.
fn check_start_condition(
  doc : Document,
  event : Entry,
  def : Entry,
  report : Report,
) -> Unit {
  guard kind(event, "StartEvent") &&
    kind(def, "ConditionalEventDefinition") &&
    doc.parent(event) is Some(owner) &&
    kind(owner, "Process") else {
    return
  }
  for condition in doc.children(def) {
    if condition.node.uri == @model.bpmn &&
      condition.node.name_part == "condition" &&
      !xpath_accessors(doc, condition).is_empty() {
      report(
        "start-instance-data", event, "A conditional start cannot read data from the process instance it would create",
      )
    }
  }
}

///|
fn uses_xpath(doc : Document, e : Entry) -> Bool {
  let xpath = "http://www.w3.org/1999/XPath"
  e.node
  .get("language")
  .unwrap_or(doc.tree.root.get("expressionLanguage").unwrap_or(xpath)) ==
  xpath
}

///|
/// §10.3.8. Only a standalone decimal literal proves a non-integral
/// cardinality here. A computed expression can still yield an integer.
fn fractional_literal(text : String) -> Bool {
  guard text.trim().to_owned().split_once(".") is Some((whole, fraction)) else {
    return false
  }
  let left = whole.to_owned().to_array()
  for index, c in left {
    if index == 0 && c == '-' {
      continue
    }
    if c < '0' || c > '9' {
      return false
    }
  }
  let right = fraction.to_owned().to_array()
  right.all(c => c >= '0' && c <= '9') && right.any(c => c != '0')
}
