///|
#borrow(bytes)
extern "c" fn write_stderr(bytes : Bytes) = "bpmn_stderr"

///|
fn err(message : String) -> Unit {
  write_stderr(@utf8.encode(message))
}

///|
fn diagnostics(items : Array[@bpmn.Diagnostic]) -> Unit {
  for item in items {
    err(@json.ToJson::to_json(item).stringify())
  }
}

///|
fn usage() -> Int32 {
  err(
    "Usage: bpmn normalize [--interoperable] FILE | lint FILE [recommended|correctness] | layout FILE [--regenerate ROOT_ID] | render FILE [DIAGRAM_ID] | diff [--xml|--di-identity] BEFORE AFTER | inspect FILE",
  )
  2
}

///|
fn read(path : String) -> @bpmn.Document raise {
  let (doc, issues) = @bpmn.parse(@fs.read_file_to_string(path))
  diagnostics(issues)
  doc
}

///|
fn run(args : Array[String]) -> Int32 raise {
  match args {
    ["normalize", "--interoperable", path] =>
      println(@bpmn.stringify_interoperable(read(path)))
    ["normalize", path] => println(@bpmn.stringify(read(path)))
    ["inspect", path] => println(read(path).snapshot().stringify())
    ["lint", path, .. tail] if tail.length() <= 1 => {
      let preset = tail.get(0).unwrap_or("recommended")
      if !["recommended", "correctness"].contains(preset) {
        return usage()
      }
      let doc = read(path)
      let issues = @bpmn.lint(doc, config={ preset, rules: {}, })
      diagnostics(issues)
      println(@json.ToJson::to_json(issues).stringify())
      return if issues.any(fn(issue) { issue.severity == "error" }) ||
        doc.diagnostics.any(fn(issue) { issue.severity == "error" }) {
        1
      } else {
        0
      }
    }
    ["layout", path] => {
      let (doc, issues) = @bpmn.layout(read(path))
      diagnostics(issues)
      println(@bpmn.stringify(doc))
    }
    ["layout", path, "--regenerate", root] => {
      let (doc, issues) = @bpmn.layout(read(path), options={
        root_id: Some(root),
        regenerate: true,
      })
      diagnostics(issues)
      println(@bpmn.stringify(doc))
    }
    ["render", path, .. ids] if ids.length() <= 1 => {
      let drawing = @bpmn.draw(read(path), diagram_id?=ids.get(0))
      diagnostics(drawing.diagnostics)
      println(@bpmn.drawing_svg(drawing))
    }
    ["diff", "--xml", first, second] =>
      for
        line in @bpmn.diff_xml(
          @fs.read_file_to_string(first),
          @fs.read_file_to_string(second),
        ) {
        println(line)
      }
    ["diff", "--di-identity", first, second] =>
      println(
        @json.ToJson::to_json(@bpmn.diff_detailed(read(first), read(second))).stringify(),
      )
    ["diff", first, second] =>
      println(
        @json.ToJson::to_json(@bpmn.diff(read(first), read(second))).stringify(),
      )
    _ => return usage()
  }
  0
}

///|
fn main {
  let status = run(@env.args()[1:].to_owned()) catch {
    @model.Failure::Failure(issue) => {
      diagnostics([issue])
      1
    }
    error => {
      err(error.to_string())
      1
    }
  }
  if status != 0 {
    @env.exit(status)
  }
}
