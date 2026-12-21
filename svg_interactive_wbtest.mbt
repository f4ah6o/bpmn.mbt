///|
fn sample_interactive_bpmn() -> String {
  let xml =
    #|<?xml version="1.0" encoding="UTF-8"?>
    #|<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    #|  xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
    #|  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    #|  xmlns:di="http://www.omg.org/spec/DD/20100524/DI"
    #|  id="Defs_Test" targetNamespace="urn:bpmn-mbt:test">
    #|  <bpmn:collaboration id="Collab_1">
    #|    <bpmn:participant id="Pool_Main" name="サンプル組織" processRef="Proc_1"/>
    #|    <bpmn:participant id="Pool_BlackBox" name="外部パートナー"/>
    #|    <bpmn:messageFlow id="MF_1" name="通知連絡" sourceRef="Task_Prepare" targetRef="Pool_BlackBox"/>
    #|  </bpmn:collaboration>
    #|  <bpmn:process id="Proc_1" isExecutable="true">
    #|    <bpmn:laneSet id="LS_1">
    #|      <bpmn:lane id="Lane_Intake" name="受付部門">
    #|        <bpmn:flowNodeRef>Start_1</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>Task_Request</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>Gw_Approve</bpmn:flowNodeRef>
    #|      </bpmn:lane>
    #|      <bpmn:lane id="Lane_Exec" name="担当部門">
    #|        <bpmn:flowNodeRef>Sub_Process</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>Bnd_Timeout</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>Task_Prepare</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>End_1</bpmn:flowNodeRef>
    #|        <bpmn:flowNodeRef>End_Escalated</bpmn:flowNodeRef>
    #|      </bpmn:lane>
    #|    </bpmn:laneSet>
    #|    <bpmn:startEvent id="Start_1" name="申請受付">
    #|      <bpmn:outgoing>Flow_1</bpmn:outgoing>
    #|    </bpmn:startEvent>
    #|    <bpmn:userTask id="Task_Request" name="申請書作成 &lt;重要&gt;">
    #|      <bpmn:documentation>受付担当が申請内容と要件詳細を記載する。</bpmn:documentation>
    #|      <bpmn:incoming>Flow_1</bpmn:incoming>
    #|      <bpmn:outgoing>Flow_2</bpmn:outgoing>
    #|    </bpmn:userTask>
    #|    <bpmn:exclusiveGateway id="Gw_Approve" name="承認判定" default="Flow_Approved">
    #|      <bpmn:incoming>Flow_2</bpmn:incoming>
    #|      <bpmn:outgoing>Flow_Approved</bpmn:outgoing>
    #|      <bpmn:outgoing>Flow_Reject</bpmn:outgoing>
    #|    </bpmn:exclusiveGateway>
    #|    <bpmn:subProcess id="Sub_Process" name="データ登録サブプロセス">
    #|      <bpmn:incoming>Flow_Approved</bpmn:incoming>
    #|      <bpmn:outgoing>Flow_3</bpmn:outgoing>
    #|      <bpmn:startEvent id="Sub_Start" name="登録開始">
    #|        <bpmn:outgoing>Sub_F1</bpmn:outgoing>
    #|      </bpmn:startEvent>
    #|      <bpmn:task id="Sub_Task_Check" name="内容確認">
    #|        <bpmn:incoming>Sub_F1</bpmn:incoming>
    #|        <bpmn:outgoing>Sub_F2</bpmn:outgoing>
    #|      </bpmn:task>
    #|      <bpmn:subProcess id="Sub_Nested" name="詳細検証">
    #|        <bpmn:incoming>Sub_F2</bpmn:incoming>
    #|        <bpmn:outgoing>Sub_F3</bpmn:outgoing>
    #|        <bpmn:startEvent id="Nested_Start" name="開始"><bpmn:outgoing>NF_1</bpmn:outgoing></bpmn:startEvent>
    #|        <bpmn:task id="Nested_Task" name="基本情報入力"><bpmn:incoming>NF_1</bpmn:incoming><bpmn:outgoing>NF_2</bpmn:outgoing></bpmn:task>
    #|        <bpmn:endEvent id="Nested_End" name="完了"><bpmn:incoming>NF_2</bpmn:incoming></bpmn:endEvent>
    #|        <bpmn:sequenceFlow id="NF_1" sourceRef="Nested_Start" targetRef="Nested_Task"/>
    #|        <bpmn:sequenceFlow id="NF_2" sourceRef="Nested_Task" targetRef="Nested_End"/>
    #|      </bpmn:subProcess>
    #|      <bpmn:endEvent id="Sub_End" name="登録完了">
    #|        <bpmn:incoming>Sub_F3</bpmn:incoming>
    #|      </bpmn:endEvent>
    #|      <bpmn:sequenceFlow id="Sub_F1" sourceRef="Sub_Start" targetRef="Sub_Task_Check"/>
    #|      <bpmn:sequenceFlow id="Sub_F2" sourceRef="Sub_Task_Check" targetRef="Sub_Nested"/>
    #|      <bpmn:sequenceFlow id="Sub_F3" sourceRef="Sub_Nested" targetRef="Sub_End"/>
    #|    </bpmn:subProcess>
    #|    <bpmn:boundaryEvent id="Bnd_Timeout" name="期限超過" attachedToRef="Sub_Process">
    #|      <bpmn:outgoing>Flow_Timeout</bpmn:outgoing>
    #|      <bpmn:timerEventDefinition id="Timer_1"/>
    #|    </bpmn:boundaryEvent>
    #|    <bpmn:task id="Task_Prepare" name="実行準備">
    #|      <bpmn:incoming>Flow_3</bpmn:incoming>
    #|      <bpmn:outgoing>Flow_4</bpmn:outgoing>
    #|    </bpmn:task>
    #|    <bpmn:endEvent id="End_1" name="処理完了">
    #|      <bpmn:incoming>Flow_4</bpmn:incoming>
    #|    </bpmn:endEvent>
    #|    <bpmn:endEvent id="End_Escalated" name="差戻し終了">
    #|      <bpmn:incoming>Flow_Reject</bpmn:incoming>
    #|      <bpmn:incoming>Flow_Timeout</bpmn:incoming>
    #|    </bpmn:endEvent>
    #|    <bpmn:sequenceFlow id="Flow_1" sourceRef="Start_1" targetRef="Task_Request"/>
    #|    <bpmn:sequenceFlow id="Flow_2" sourceRef="Task_Request" targetRef="Gw_Approve"/>
    #|    <bpmn:sequenceFlow id="Flow_Approved" name="承認" sourceRef="Gw_Approve" targetRef="Sub_Process"/>
    #|    <bpmn:sequenceFlow id="Flow_Reject" name="差戻し" sourceRef="Gw_Approve" targetRef="End_Escalated">
    #|      <bpmn:conditionExpression>approved == false</bpmn:conditionExpression>
    #|    </bpmn:sequenceFlow>
    #|    <bpmn:sequenceFlow id="Flow_3" sourceRef="Sub_Process" targetRef="Task_Prepare"/>
    #|    <bpmn:sequenceFlow id="Flow_4" sourceRef="Task_Prepare" targetRef="End_1"/>
    #|    <bpmn:sequenceFlow id="Flow_Timeout" name="タイムアウト" sourceRef="Bnd_Timeout" targetRef="End_Escalated"/>
    #|  </bpmn:process>
    #|  <bpmndi:BPMNDiagram id="Diag_1">
    #|    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Collab_1">
    #|      <bpmndi:BPMNShape id="Sh_Pool" bpmnElement="Pool_Main" isHorizontal="true"><dc:Bounds x="40" y="40" width="980" height="440"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_LaneS" bpmnElement="Lane_Intake" isHorizontal="true"><dc:Bounds x="70" y="40" width="950" height="160"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_LaneC" bpmnElement="Lane_Exec" isHorizontal="true"><dc:Bounds x="70" y="200" width="950" height="280"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_BB" bpmnElement="Pool_BlackBox" isHorizontal="true"><dc:Bounds x="40" y="520" width="980" height="60"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_Start" bpmnElement="Start_1"><dc:Bounds x="120" y="102" width="36" height="36"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_Order" bpmnElement="Task_Request"><dc:Bounds x="200" y="80" width="120" height="80"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_Gw" bpmnElement="Gw_Approve"><dc:Bounds x="365" y="95" width="50" height="50"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_Sub" bpmnElement="Sub_Process" isExpanded="true"><dc:Bounds x="180" y="230" width="500" height="190"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_SubStart" bpmnElement="Sub_Start"><dc:Bounds x="200" y="305" width="36" height="36"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_SubCheck" bpmnElement="Sub_Task_Check"><dc:Bounds x="260" y="283" width="100" height="80"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_Nested" bpmnElement="Sub_Nested" isExpanded="true"><dc:Bounds x="385" y="255" width="210" height="135"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_NStart" bpmnElement="Nested_Start"><dc:Bounds x="400" y="305" width="30" height="30"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_NTask" bpmnElement="Nested_Task"><dc:Bounds x="445" y="288" width="80" height="64"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_NEnd" bpmnElement="Nested_End"><dc:Bounds x="545" y="305" width="30" height="30"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_SubEnd" bpmnElement="Sub_End"><dc:Bounds x="620" y="305" width="36" height="36"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_Bnd" bpmnElement="Bnd_Timeout"><dc:Bounds x="420" y="402" width="36" height="36"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_Prep" bpmnElement="Task_Prepare"><dc:Bounds x="730" y="285" width="110" height="80"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_End" bpmnElement="End_1"><dc:Bounds x="900" y="307" width="36" height="36"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNShape id="Sh_EndEsc" bpmnElement="End_Escalated"><dc:Bounds x="900" y="410" width="36" height="36"/></bpmndi:BPMNShape>
    #|      <bpmndi:BPMNEdge id="Ed_1" bpmnElement="Flow_1"><di:waypoint x="156" y="120"/><di:waypoint x="200" y="120"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_2" bpmnElement="Flow_2"><di:waypoint x="320" y="120"/><di:waypoint x="365" y="120"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_Ap" bpmnElement="Flow_Approved"><di:waypoint x="390" y="145"/><di:waypoint x="390" y="230"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_Rej" bpmnElement="Flow_Reject"><di:waypoint x="415" y="120"/><di:waypoint x="918" y="120"/><di:waypoint x="918" y="410"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_3" bpmnElement="Flow_3"><di:waypoint x="680" y="325"/><di:waypoint x="730" y="325"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_4" bpmnElement="Flow_4"><di:waypoint x="840" y="325"/><di:waypoint x="900" y="325"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_To" bpmnElement="Flow_Timeout"><di:waypoint x="438" y="438"/><di:waypoint x="900" y="428"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_SF1" bpmnElement="Sub_F1"><di:waypoint x="236" y="323"/><di:waypoint x="260" y="323"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_SF2" bpmnElement="Sub_F2"><di:waypoint x="360" y="323"/><di:waypoint x="385" y="323"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_SF3" bpmnElement="Sub_F3"><di:waypoint x="595" y="323"/><di:waypoint x="620" y="323"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_NF1" bpmnElement="NF_1"><di:waypoint x="430" y="320"/><di:waypoint x="445" y="320"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_NF2" bpmnElement="NF_2"><di:waypoint x="525" y="320"/><di:waypoint x="545" y="320"/></bpmndi:BPMNEdge>
    #|      <bpmndi:BPMNEdge id="Ed_MF1" bpmnElement="MF_1"><di:waypoint x="785" y="365"/><di:waypoint x="785" y="520"/></bpmndi:BPMNEdge>
    #|    </bpmndi:BPMNPlane>
    #|  </bpmndi:BPMNDiagram>
    #|</bpmn:definitions>
  xml
}

///|
test "M01 static SVG backward compatibility and XML non-destructiveness" {
  let xml = sample_interactive_bpmn()
  let (doc, _) = parse(xml)
  let before_xml = stringify(doc)
  let static_old = render_svg(doc)
  let static_new = render_svg_with_options(doc, options=SvgOptions::default())
  assert_eq(static_old, static_new)
  // Building scene and rendering interactive SVG must never mutate source Document
  let _ = render_interactive_svg(doc, options={
    ..SvgOptions::default(),
    mode: Interactive,
    collapse_all: true,
  })
  assert_eq(stringify(doc), before_xml)
}

///|
test "M01 scene graph, DI key matching, Japanese text, and XML escaping" {
  let (doc, _) = parse(sample_interactive_bpmn())
  let scene = build_scene(doc)
  assert_true(scene.nodes.length() >= 15)
  let req = scene.nodes.iter().find_first(fn(n) { n.id == "Task_Request" }).unwrap()
  assert_eq(req.lane_id, Some("Lane_Intake"))
  assert_eq(req.meta.department, "受付部門")
  assert_true(req.meta.documentation.contains("受付担当"))
  assert_true(req.di_key != "")
  let svg = render_interactive_svg(doc)
  assert_true(svg.contains("&lt;重要&gt;"))
  assert_true(svg.contains("data-bpmn-id=\"Task_Request\""))
  assert_true(svg.contains("data-di-key=\""))
  assert_true(svg.contains("data-lane-id=\"Lane_Intake\""))
}

///|
test "M02 transition planner and polyline normalization" {
  let p2 : Array[Point] = [{ x: 0.0, y: 0.0 }, { x: 100.0, y: 0.0 }]
  let resampled = normalize_polyline(p2, 5)
  assert_eq(resampled.length(), 5)
  assert_eq(resampled[0].x, 0.0)
  assert_eq(resampled[2].x, 50.0)
  assert_eq(resampled[4].x, 100.0)

  let (doc, _) = parse(sample_interactive_bpmn())
  let scene_expanded = build_scene(doc)
  let scene_collapsed = build_scene(doc, options={
    ..SvgOptions::default(),
    collapse_all: true,
  })
  let plan = plan_transition(scene_expanded, scene_collapsed)
  assert_true(plan.tracks.length() > 0)
  assert_true(
    plan.tracks.any(fn(t) {
      t.element_id == "Sub_Process" && t.kind == GroupCollapse
    }),
  )
}

///|
test "M03 subprocess collapse, nested subprocess, and boundary event docking" {
  let (doc, _) = parse(sample_interactive_bpmn())
  let scene_d1 = build_scene(doc, options={
    ..SvgOptions::default(),
    expand_depth: Some(1),
  })
  let sub = scene_d1.nodes.iter().find_first(fn(n) { n.id == "Sub_Process" }).unwrap()
  let nested = scene_d1.nodes.iter().find_first(fn(n) { n.id == "Sub_Nested" }).unwrap()
  let nested_task = scene_d1.nodes.iter().find_first(fn(n) { n.id == "Nested_Task" }).unwrap()
  assert_true(sub.expanded)
  assert_true(!nested.expanded)
  assert_true(!nested_task.visible)

  // Collapse all: boundary event must remain docked to Sub_Process's collapsed border
  let scene_col = build_scene(doc, options={
    ..SvgOptions::default(),
    collapse_all: true,
  })
  let sub_c = scene_col.nodes.iter().find_first(fn(n) { n.id == "Sub_Process" }).unwrap()
  let bnd_c = scene_col.nodes.iter().find_first(fn(n) { n.id == "Bnd_Timeout" }).unwrap()
  assert_true(!sub_c.expanded)
  assert_true(bnd_c.bounds.y >= sub_c.bounds.y)
  assert_true(bnd_c.bounds.y <= sub_c.bounds.y + sub_c.bounds.height)
}

///|
test "M04 collapsible pool and lane with Black Box pool distinction and proxy edges" {
  let (doc, _) = parse(sample_interactive_bpmn())
  let scene = build_scene(doc, options={
    ..SvgOptions::default(),
    view_state: { ..SvgViewState::default(), collapsed_lanes: ["Lane_Intake"] },
  })
  let lane = scene.nodes.iter().find_first(fn(n) { n.id == "Lane_Intake" }).unwrap()
  let task = scene.nodes.iter().find_first(fn(n) { n.id == "Task_Request" }).unwrap()
  let bb = scene.nodes.iter().find_first(fn(n) { n.id == "Pool_BlackBox" }).unwrap()
  assert_eq(lane.bounds.height, 36.0)
  assert_true(!task.visible)
  assert_true(lane.collapsed_count >= 2)
  assert_true(!bb.pool_with_process)
  assert_true(!bb.collapsible)
  // Flow_Approved crosses from collapsed Lane_Intake to visible Sub_Process -> proxy_source set
  let flow = scene.edges.iter().find_first(fn(e) { e.id == "Flow_Approved" }).unwrap()
  assert_eq(flow.proxy_source, Some("Lane_Intake"))
}

///|
test "M05 process playback via existing Simulator and Autoplay zero-JS guarantee" {
  let (doc, _) = parse(sample_interactive_bpmn())
  let trace = build_playback_trace(doc, max_steps=50)
  assert_eq(trace.process_id, "Proc_1")
  assert_true(trace.steps.length() >= 4)
  assert_true(!trace.truncated)

  let autoplay_svg = render_simulation_svg(doc)
  assert_true(!autoplay_svg.contains("<script"))
  assert_true(!autoplay_svg.contains("onclick="))
  assert_true(autoplay_svg.contains("<animateMotion"))
  assert_true(autoplay_svg.contains("<mpath"))
  assert_true(autoplay_svg.contains("prefers-reduced-motion"))
}

///|
test "M06 conditional path branch extraction" {
  let (doc, _) = parse(sample_interactive_bpmn())
  let scene = build_scene(doc)
  let branches = extract_gateway_branches(scene)
  assert_eq(branches.length(), 2)
  assert_true(branches.any(fn(b) { b.flow_id == "Flow_Approved" && b.is_default }))
  assert_true(
    branches.any(fn(b) {
      b.flow_id == "Flow_Reject" && b.condition_expr == "approved == false"
    }),
  )
}

///|
test "M07 animated diff via diff_detailed" {
  let before_xml = sample_interactive_bpmn()
  let after_xml = before_xml.replace(old="実行準備", new="実行準備（改訂）")
  let (before_doc, _) = parse(before_xml)
  let (after_doc, _) = parse(after_xml)
  let plan = build_diff_animation(before_doc, after_doc)
  assert_true(
    plan.entries.any(fn(e) { e.id == "Task_Prepare" && e.change_kind == "renamed" }),
  )
  let diff_svg = render_diff_svg(before_doc, after_doc)
  assert_true(diff_svg.contains("BPMN Diff"))
  assert_true(!diff_svg.contains("<script"))
}

///|
test "M08 role/department focus and M10 URL scheme validation" {
  assert_true(is_safe_url("https://example.com/manual.pdf"))
  assert_true(is_safe_url("http://intranet.local/k/123"))
  assert_true(is_safe_url("./docs/manual.html"))
  assert_true(!is_safe_url("javascript:alert(1)"))
  assert_true(!is_safe_url("data:text/html,<script>alert(1)</script>"))
  assert_true(!is_safe_url("vbscript:msgbox(1)"))

  let (doc, _) = parse(sample_interactive_bpmn())
  let meta : Map[String, SvgElementMeta] = Map([
    (
      "Task_Request",
      {
        ..SvgElementMeta::empty(),
        links: [
          { label: "業務アプリ", href: "https://example.com/k/123/" },
          { label: "XSS", href: "javascript:alert(1)" },
        ],
      },
    ),
  ])
  let scene = build_scene(doc, options={
    ..SvgOptions::default(),
    dim_others: true,
    view_state: { ..SvgViewState::default(), focused_lanes: ["Lane_Intake"] },
    metadata: meta,
  })
  let intake_task = scene.nodes.iter().find_first(fn(n) { n.id == "Task_Request" }).unwrap()
  let exec_task = scene.nodes.iter().find_first(fn(n) { n.id == "Task_Prepare" }).unwrap()
  assert_true(intake_task.focused)
  assert_true(exec_task.dimmed)
  assert_eq(intake_task.meta.links.length(), 1)
  assert_eq(intake_task.meta.links[0].href, "https://example.com/k/123/")
}

///|
test "M11 semantic zoom, Guided Tour validation, and deterministic multi-instance output" {
  let (doc, _) = parse(sample_interactive_bpmn())
  let svg1 = render_interactive_svg(doc, options={
    ..SvgOptions::default(),
    mode: Interactive,
    semantic_zoom: true,
    instance_id: "inst-a",
  })
  let svg2 = render_interactive_svg(doc, options={
    ..SvgOptions::default(),
    mode: Interactive,
    semantic_zoom: true,
    instance_id: "inst-a",
  })
  assert_eq(svg1, svg2)
  let svg3 = render_interactive_svg(doc, options={
    ..SvgOptions::default(),
    mode: Interactive,
    instance_id: "inst-b",
  })
  assert_true(svg1.contains("id=\"inst-a-sequence-arrow\""))
  assert_true(svg3.contains("id=\"inst-b-sequence-arrow\""))
  assert_true(svg1.contains("<script"))
  assert_true(!svg1.contains("<foreignObject"))

  // Guided Tour validation
  let bad_steps : Array[TourStep] = [
    { action: "unknown-op", target: None, duration_ms: 500, label: None },
    { action: "focus", target: None, duration_ms: 500, label: None },
    { action: "fit", target: None, duration_ms: 0, label: None },
  ]
  let issues = validate_tour_steps(bad_steps)
  assert_eq(issues.length(), 3)
}
