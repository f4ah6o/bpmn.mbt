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
fn help_text() -> String {
  (
    #|Usage: bpmn COMMAND [OPTIONS]
    #|  bpmn render FILE [DIAGRAM_ID] [--animation static|autoplay|interactive]
    #|    [--kind expand-collapse|process-playback|path-highlight|diff|semantic-zoom|guided-tour]
    #|    [--expand ID] [--collapse-all] [--expand-depth N]
    #|    [--collapse-lane ID] [--collapse-pool ID]
    #|    [--focus-lane ID] [--focus-element ID] [--dim-others] [--collapse-others]
    #|    [--playback] [--scenario FILE] [--metadata FILE] [--tour FILE]
    #|    [--semantic-zoom] [--duration MS] [--speed N] [--repeat|--no-repeat]
    #|    [--reduced-motion] [--no-links]
    #|  bpmn diff BEFORE AFTER [--xml|--di-identity|--format json|svg]
    #|    [--animation static|autoplay|interactive] [--duration MS] [--speed N]
    #|    [--repeat|--no-repeat] [--reduced-motion]
    #|  bpmn (lint|fmt|render) FILE --profile business-flow [--view-config FILE] [--strict]
    #|  bpmn compare AS_IS TO_BE [--as-is-config FILE] [--to-be-config FILE] [--mapping FILE]
    #|    [--effort FILE] [--monthly-volume N] [--hourly-rate N] [--currency CODE]
    #|    [--format json|md|svg] [--no-label-match]
    #|  bpmn normalize [--interoperable] FILE
    #|  bpmn lint FILE [recommended|correctness]
    #|  bpmn layout FILE [--regenerate ROOT_ID]
    #|  bpmn inspect FILE
  )
}

fn usage() -> Int32 {
  err(help_text())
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
  if args.length() == 1 && (args[0] == "--help" || args[0] == "-h") {
    println(help_text())
    return 0
  }
  if args.length() >= 3 && args[0] == "render" && !args.contains("--profile") {
    let mut has_flag = false
    for idx in 2..<args.length() {
      if args[idx].has_prefix("--") {
        has_flag = true
        break
      }
    }
    if has_flag {
      let opts : Map[String, Json] = Map([])
      let anim : Map[String, Json] = Map([])
      let expanded : Array[Json] = []
      let collapsed_lanes : Array[Json] = []
      let collapsed_pools : Array[Json] = []
      let focused_lanes : Array[Json] = []
      let focused_elements : Array[Json] = []
      let mut i = 2
      while i < args.length() {
        match args[i] {
          "--animation" if i + 1 < args.length() => {
            opts["mode"] = Json::string(args[i + 1])
            i += 2
          }
          "--kind" if i + 1 < args.length() => {
            anim["kind"] = Json::string(args[i + 1])
            i += 2
          }
          "--expand" if i + 1 < args.length() => {
            expanded.push(Json::string(args[i + 1]))
            i += 2
          }
          "--collapse-all" => {
            opts["collapseAll"] = Json::boolean(true)
            i += 1
          }
          "--expand-depth" if i + 1 < args.length() => {
            opts["expandDepth"] = @json.parse(args[i + 1])
            i += 2
          }
          "--collapse-lane" if i + 1 < args.length() => {
            collapsed_lanes.push(Json::string(args[i + 1]))
            i += 2
          }
          "--collapse-pool" if i + 1 < args.length() => {
            collapsed_pools.push(Json::string(args[i + 1]))
            i += 2
          }
          "--focus-lane" if i + 1 < args.length() => {
            focused_lanes.push(Json::string(args[i + 1]))
            i += 2
          }
          "--focus-element" if i + 1 < args.length() => {
            focused_elements.push(Json::string(args[i + 1]))
            i += 2
          }
          "--dim-others" => {
            opts["dimOthers"] = Json::boolean(true)
            i += 1
          }
          "--collapse-others" => {
            opts["collapseOthers"] = Json::boolean(true)
            i += 1
          }
          "--playback" => {
            opts["playback"] = Json::boolean(true)
            if !anim.contains("kind") {
              anim["kind"] = Json::string("process-playback")
            }
            i += 1
          }
          "--scenario" if i + 1 < args.length() => {
            opts["scenario"] = @json.parse(@fs.read_file_to_string(args[i + 1]))
            i += 2
          }
          "--metadata" if i + 1 < args.length() => {
            opts["metadata"] = @json.parse(@fs.read_file_to_string(args[i + 1]))
            i += 2
          }
          "--tour" if i + 1 < args.length() => {
            opts["tour"] = @json.parse(@fs.read_file_to_string(args[i + 1]))
            if !anim.contains("kind") {
              anim["kind"] = Json::string("guided-tour")
            }
            i += 2
          }
          "--semantic-zoom" => {
            opts["semanticZoom"] = Json::boolean(true)
            i += 1
          }
          "--duration" if i + 1 < args.length() => {
            anim["duration"] = @json.parse(args[i + 1])
            i += 2
          }
          "--speed" if i + 1 < args.length() => {
            anim["speed"] = @json.parse(args[i + 1])
            i += 2
          }
          "--repeat" => {
            anim["repeat"] = Json::boolean(true)
            i += 1
          }
          "--no-repeat" => {
            anim["repeat"] = Json::boolean(false)
            i += 1
          }
          "--reduced-motion" => {
            anim["reducedMotion"] = Json::boolean(true)
            i += 1
          }
          "--no-links" => {
            opts["enableExternalLinks"] = Json::boolean(false)
            i += 1
          }
          arg if !arg.has_prefix("--") && !opts.contains("diagramId") => {
            opts["diagramId"] = Json::string(arg)
            i += 1
          }
          _ => return usage()
        }
      }
      if expanded.length() > 0 { opts["expanded"] = Json::array(expanded) }
      if collapsed_lanes.length() > 0 { opts["collapsedLanes"] = Json::array(collapsed_lanes) }
      if collapsed_pools.length() > 0 { opts["collapsedPools"] = Json::array(collapsed_pools) }
      if focused_lanes.length() > 0 { opts["focusedLanes"] = Json::array(focused_lanes) }
      if focused_elements.length() > 0 { opts["focusedElements"] = Json::array(focused_elements) }
      if anim.length() > 0 { opts["animation"] = Json::object(anim) }
      let doc = read(args[1])
      let parsed_opts = @bpmn.parse_svg_options_json(Json::object(opts))
      println(@bpmn.render_svg_with_options(doc, options=parsed_opts))
      return 0
    }
  }
  if args.length() >= 4 && args[0] == "diff" && args.contains("--format") {
    let mut format = "json"
    let opts : Map[String, Json] = Map([])
    let anim : Map[String, Json] = Map([])
    let mut i = 3
    while i < args.length() {
      match args[i] {
        "--format" if i + 1 < args.length() && ["json", "svg"].contains(args[i + 1]) => {
          format = args[i + 1]
          i += 2
        }
        "--animation" if i + 1 < args.length() => {
          opts["mode"] = Json::string(args[i + 1])
          i += 2
        }
        "--duration" if i + 1 < args.length() => {
          anim["duration"] = @json.parse(args[i + 1])
          i += 2
        }
        "--speed" if i + 1 < args.length() => {
          anim["speed"] = @json.parse(args[i + 1])
          i += 2
        }
        "--repeat" => {
          anim["repeat"] = Json::boolean(true)
          i += 1
        }
        "--no-repeat" => {
          anim["repeat"] = Json::boolean(false)
          i += 1
        }
        "--reduced-motion" => {
          anim["reducedMotion"] = Json::boolean(true)
          i += 1
        }
        _ => return usage()
      }
    }
    if anim.length() > 0 { opts["animation"] = Json::object(anim) }
    let before = read(args[1])
    let after = read(args[2])
    if format == "svg" {
      let parsed_opts = @bpmn.parse_svg_options_json(Json::object(opts))
      println(@bpmn.render_diff_svg(before, after, options=parsed_opts))
    } else {
      println(@json.ToJson::to_json(@bpmn.diff(before, after)).stringify())
    }
    return 0
  }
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
