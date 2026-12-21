///|
fn synthetic_bpmn(task_count : Int) -> String {
  let xml = StringBuilder()
  xml.write_string(
    "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n" +
    "<bpmn:definitions xmlns:bpmn=\"http://www.omg.org/spec/BPMN/20100524/MODEL\" " +
    "xmlns:bpmndi=\"http://www.omg.org/spec/BPMN/20100524/DI\" " +
    "xmlns:dc=\"http://www.omg.org/spec/DD/20100524/DC\" " +
    "xmlns:di=\"http://www.omg.org/spec/DD/20100524/DI\" " +
    "id=\"Defs_Bench\" targetNamespace=\"urn:bpmn-mbt:bench\">\n" +
    "  <bpmn:process id=\"Proc_Bench\" isExecutable=\"true\">\n" +
    "    <bpmn:startEvent id=\"Start_0\" name=\"Start\"><bpmn:outgoing>Flow_0</bpmn:outgoing></bpmn:startEvent>\n",
  )
  for i in 0..<task_count {
    let tid = "Task_" + i.to_string()
    let fin = "Flow_" + i.to_string()
    let fout = "Flow_" + (i + 1).to_string()
    xml.write_string(
      "    <bpmn:userTask id=\"" +
      tid +
      "\" name=\"Step " +
      (i + 1).to_string() +
      "\"><bpmn:incoming>" +
      fin +
      "</bpmn:incoming><bpmn:outgoing>" +
      fout +
      "</bpmn:outgoing></bpmn:userTask>\n",
    )
  }
  let last_flow = "Flow_" + task_count.to_string()
  xml.write_string(
    "    <bpmn:endEvent id=\"End_0\" name=\"End\"><bpmn:incoming>" +
    last_flow +
    "</bpmn:incoming></bpmn:endEvent>\n",
  )
  for i in 0..<=task_count {
    let fid = "Flow_" + i.to_string()
    let src = if i == 0 { "Start_0" } else { "Task_" + (i - 1).to_string() }
    let tgt = if i == task_count { "End_0" } else { "Task_" + i.to_string() }
    xml.write_string(
      "    <bpmn:sequenceFlow id=\"" +
      fid +
      "\" sourceRef=\"" +
      src +
      "\" targetRef=\"" +
      tgt +
      "\"/>\n",
    )
  }
  xml.write_string(
    "  </bpmn:process>\n" +
    "  <bpmndi:BPMNDiagram id=\"Diag_Bench\"><bpmndi:BPMNPlane id=\"Plane_Bench\" bpmnElement=\"Proc_Bench\">\n" +
    "    <bpmndi:BPMNShape id=\"Sh_Start\" bpmnElement=\"Start_0\"><dc:Bounds x=\"40\" y=\"82\" width=\"36\" height=\"36\"/></bpmndi:BPMNShape>\n",
  )
  for i in 0..<task_count {
    let x = 110 + i * 140
    xml.write_string(
      "    <bpmndi:BPMNShape id=\"Sh_T" +
      i.to_string() +
      "\" bpmnElement=\"Task_" +
      i.to_string() +
      "\"><dc:Bounds x=\"" +
      x.to_string() +
      "\" y=\"60\" width=\"100\" height=\"80\"/></bpmndi:BPMNShape>\n",
    )
  }
  let end_x = 110 + task_count * 140
  xml.write_string(
    "    <bpmndi:BPMNShape id=\"Sh_End\" bpmnElement=\"End_0\"><dc:Bounds x=\"" +
    end_x.to_string() +
    "\" y=\"82\" width=\"36\" height=\"36\"/></bpmndi:BPMNShape>\n",
  )
  for i in 0..<=task_count {
    let x1 = if i == 0 { 76 } else { 110 + (i - 1) * 140 + 100 }
    let x2 = if i == task_count { end_x } else { 110 + i * 140 }
    xml.write_string(
      "    <bpmndi:BPMNEdge id=\"Ed_" +
      i.to_string() +
      "\" bpmnElement=\"Flow_" +
      i.to_string() +
      "\"><di:waypoint x=\"" +
      x1.to_string() +
      "\" y=\"100\"/><di:waypoint x=\"" +
      x2.to_string() +
      "\" y=\"100\"/></bpmndi:BPMNEdge>\n",
    )
  }
  xml.write_string("  </bpmndi:BPMNPlane></bpmndi:BPMNDiagram>\n</bpmn:definitions>\n")
  xml.to_string()
}

///|
fn main {
  let sizes = [
    ("Small", 10),     // ~20 elements (nodes + edges)
    ("Medium", 50),    // ~100 elements
    ("Large", 250),    // ~500 elements
    ("ExtraLarge", 500), // ~1,000 elements
  ]
  println("Size | Elements | Static(B) | Autoplay(B) | Interactive(B) | SceneNodes")
  println("---|---:|---:|---:|---:|---:")
  for pair in sizes {
    let (label, tasks) = pair
    let xml = synthetic_bpmn(tasks)
    let (doc, _) = @bpmn.parse(xml) catch { _ => continue }
    let scene = @bpmn.build_scene(doc) catch { _ => continue }
    let s_static = @bpmn.render_svg_with_options(doc) catch { _ => "" }
    let s_auto = @bpmn.render_animated_svg(doc) catch { _ => "" }
    let s_inter = @bpmn.render_interactive_svg(doc) catch { _ => "" }
    let total_elems = scene.nodes.length() + scene.edges.length()
    println(
      label +
      " | " +
      total_elems.to_string() +
      " | " +
      s_static.length().to_string() +
      " | " +
      s_auto.length().to_string() +
      " | " +
      s_inter.length().to_string() +
      " | " +
      scene.nodes.length().to_string(),
    )
  }
}
