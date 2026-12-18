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
    "Usage: bpmn (lint|fmt|render) FILE --profile business-flow [--view-config FILE] [--strict] | compare AS_IS TO_BE [--as-is-config FILE] [--to-be-config FILE] [--mapping FILE] [--effort FILE] [--monthly-volume N] [--hourly-rate N] [--currency CODE] [--format json|md|svg] [--no-label-match] | normalize [--interoperable] FILE | lint FILE [recommended|correctness] | layout FILE [--regenerate ROOT_ID] | render FILE [DIAGRAM_ID] | diff [--xml|--di-identity] BEFORE AFTER | inspect FILE",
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
  if args.length() >= 3 &&
    ["lint", "fmt", "render"].contains(args[0]) &&
    args.contains("--profile") {
    let mut strict = false
    let mut profile = false
    let opts : Map[String, Json] = Map([])
    let mut i = 2
    while i < args.length() {
      match args[i] {
        "--profile" if !profile && args.get(i + 1) == Some("business-flow") => {
          profile = true
          i += 2
        }
        "--strict" if !strict => {
          strict = true
          i += 1
        }
        "--view-config" if !opts.contains("config") && i + 1 < args.length() => {
          opts["config"] = @json.parse(@fs.read_file_to_string(args[i + 1]))
          i += 2
        }
        _ => return usage()
      }
    }
    if !profile {
      return usage()
    }
    let doc = read(args[1])
    let options = Json::object(opts)
    let view = @bpmn.format_view(doc, options~)
    diagnostics(view.diagnostics)
    match args[0] {
      "fmt" => println(@json.ToJson::to_json(view).stringify())
      "render" => println(@bpmn.render_view(doc, options~))
      _ => println(@json.ToJson::to_json(view.diagnostics).stringify())
    }
    return if (doc.diagnostics + view.diagnostics).any(fn(d) {
        d.severity == "error" || (strict && d.severity == "warning")
      }) {
      1
    } else {
      0
    }
  }
  if args.length() >= 3 && args[0] == "compare" {
    let mut format = "json"
    let opts : Map[String, Json] = Map([])
    let effort_opts : Map[String, Json] = Map([])
    let mut has_effort = false
    let mut i = 3
    while i < args.length() {
      match args[i] {
        "--as-is-config" if !opts.contains("asIsConfig") &&
          i + 1 < args.length() => {
          opts["asIsConfig"] = @json.parse(@fs.read_file_to_string(args[i + 1]))
          i += 2
        }
        "--to-be-config" if !opts.contains("toBeConfig") &&
          i + 1 < args.length() => {
          opts["toBeConfig"] = @json.parse(@fs.read_file_to_string(args[i + 1]))
          i += 2
        }
        "--mapping" if !opts.contains("mapping") && i + 1 < args.length() => {
          let parsed = @json.parse(@fs.read_file_to_string(args[i + 1]))
          match parsed {
            Array(_) => opts["mapping"] = parsed
            Object(obj) =>
              for k, v in obj {
                if k == "effort" {
                  match v {
                    Object(eobj) => {
                      has_effort = true
                      for ek, ev in eobj {
                        if !effort_opts.contains(ek) {
                          effort_opts[ek] = ev
                        }
                      }
                    }
                    _ => ()
                  }
                } else if !opts.contains(k) {
                  opts[k] = v
                }
              }
            _ => opts["mapping"] = parsed
          }
          i += 2
        }
        "--effort" if i + 1 < args.length() => {
          let parsed = @json.parse(@fs.read_file_to_string(args[i + 1]))
          match parsed {
            Object(eobj) => {
              has_effort = true
              for ek, ev in eobj {
                effort_opts[ek] = ev
              }
            }
            _ => return usage()
          }
          i += 2
        }
        "--monthly-volume" if i + 1 < args.length() => {
          let parsed = @json.parse(args[i + 1])
          match parsed {
            Number(_, ..) => {
              has_effort = true
              effort_opts["monthlyVolume"] = parsed
            }
            _ => return usage()
          }
          i += 2
        }
        "--hourly-rate" if i + 1 < args.length() => {
          let parsed = @json.parse(args[i + 1])
          match parsed {
            Number(_, ..) => {
              has_effort = true
              effort_opts["hourlyRate"] = parsed
            }
            _ => return usage()
          }
          i += 2
        }
        "--currency" if i + 1 < args.length() => {
          has_effort = true
          effort_opts["currency"] = Json::string(args[i + 1])
          i += 2
        }
        "--format" if i + 1 < args.length() &&
          ["json", "md", "svg"].contains(args[i + 1]) => {
          format = args[i + 1]
          i += 2
        }
        "--no-label-match" if !opts.contains("matchByLabel") => {
          opts["matchByLabel"] = Json::boolean(false)
          i += 1
        }
        _ => return usage()
      }
    }
    if has_effort {
      opts["effort"] = Json::object(effort_opts)
    }
    let as_is = read(args[1])
    let to_be = read(args[2])
    let options = Json::object(opts)
    let report = @bpmn.compare_processes(as_is, to_be, options~)
    diagnostics(report.diagnostics)
    match format {
      "md" => println(@bpmn.render_comparison_markdown(report))
      "svg" => println(@bpmn.render_comparison_svg(as_is, to_be, options~))
      _ => println(@json.ToJson::to_json(report).stringify())
    }
    return if (as_is.diagnostics + to_be.diagnostics + report.diagnostics).any(fn(
        d,
      ) {
        d.severity == "error"
      }) {
      1
    } else {
      0
    }
  }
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
