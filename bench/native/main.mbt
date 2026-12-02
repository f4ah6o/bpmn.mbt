///|
fn main {
  let args = @env.args()
  let xml = @fs.read_file_to_string(args[2]) catch {
    _ => abort("Cannot read benchmark input")
  }
  let start = @bench.monotonic_clock_start()
  try {
    let (doc, _) = @bpmn.parse(xml)
    match args[1] {
      "parse" => ()
      "lint" => ignore(@bpmn.lint(doc))
      "layout" => ignore(@bpmn.layout(doc))
      "renderSvg" => ignore(@bpmn.render_svg(doc))
      other => abort("unknown operation " + other)
    }
  } catch {
    _ => abort("BPMN operation failed")
  }
  println(@bench.monotonic_clock_end(start) / 1000.0)
}
