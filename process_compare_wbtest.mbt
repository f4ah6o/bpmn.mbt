///|
test "compare_processes computes metrics, explicit consolidation, label matching, risks and manual updates" {
  let as_is_xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:example">
    #|  <process id="P_AsIs">
    #|    <laneSet id="LS1">
    #|      <lane id="L_Sales" name="Sales">
    #|        <flowNodeRef>Start</flowNodeRef>
    #|        <flowNodeRef>T_Draft</flowNodeRef>
    #|        <flowNodeRef>T_Print</flowNodeRef>
    #|      </lane>
    #|      <lane id="L_Back" name="Back Office">
    #|        <flowNodeRef>T_Reenter</flowNodeRef>
    #|        <flowNodeRef>T_Archive</flowNodeRef>
    #|        <flowNodeRef>End</flowNodeRef>
    #|      </lane>
    #|    </laneSet>
    #|    <startEvent id="Start" name="Start"/>
    #|    <userTask id="T_Draft" name="Draft Order"><documentation>Fill paper sheet</documentation></userTask>
    #|    <userTask id="T_Print" name="Print Form"/>
    #|    <userTask id="T_Reenter" name="Reenter Into ERP"/>
    #|    <userTask id="T_Archive" name="Archive Copy"/>
    #|    <endEvent id="End" name="End"/>
    #|    <dataObject id="D_Order"/>
    #|    <dataObjectReference id="DO_Paper" name="Order Sheet" dataObjectRef="D_Order"/>
    #|    <sequenceFlow id="F1" sourceRef="Start" targetRef="T_Draft"/>
    #|    <sequenceFlow id="F2" sourceRef="T_Draft" targetRef="T_Print"/>
    #|    <sequenceFlow id="F3" sourceRef="T_Print" targetRef="T_Reenter"/>
    #|    <sequenceFlow id="F4" sourceRef="T_Reenter" targetRef="T_Archive"/>
    #|    <sequenceFlow id="F5" sourceRef="T_Archive" targetRef="End"/>
    #|  </process>
    #|</definitions>
  let to_be_xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:example">
    #|  <process id="P_ToBe">
    #|    <laneSet id="LS2">
    #|      <lane id="L_Sales2" name="Sales">
    #|        <flowNodeRef>Start2</flowNodeRef>
    #|        <flowNodeRef>T_Draft2</flowNodeRef>
    #|      </lane>
    #|      <lane id="L_Sys" name="ERP System">
    #|        <flowNodeRef>S_Sync</flowNodeRef>
    #|        <flowNodeRef>End2</flowNodeRef>
    #|      </lane>
    #|    </laneSet>
    #|    <startEvent id="Start2" name="Start"/>
    #|    <userTask id="T_Draft2" name="Draft Order"><documentation>Enter directly in portal</documentation></userTask>
    #|    <serviceTask id="S_Sync" name="Sync Order to ERP"/>
    #|    <endEvent id="End2" name="End"/>
    #|    <dataObject id="D_Order2"/>
    #|    <dataObjectReference id="DO_Elec" name="Order Sheet" dataObjectRef="D_Order2"/>
    #|    <sequenceFlow id="G1" sourceRef="Start2" targetRef="T_Draft2"/>
    #|    <sequenceFlow id="G2" sourceRef="T_Draft2" targetRef="S_Sync"/>
    #|    <sequenceFlow id="G3" sourceRef="S_Sync" targetRef="End2"/>
    #|  </process>
    #|</definitions>
  let (as_is, _) = parse(as_is_xml)
  let (to_be, _) = parse(to_be_xml)
  let options = @json.parse(
    #|{
    #|  "asIsConfig": {
    #|    "version": "1.0",
    #|    "profile": "business-flow",
    #|    "elements": {
    #|      "T_Print": { "operation": "print" },
    #|      "T_Reenter": { "operation": "reentry", "system": "LegacyERP" },
    #|      "DO_Paper": { "medium": "paper" }
    #|    }
    #|  },
    #|  "toBeConfig": {
    #|    "version": "1.0",
    #|    "profile": "business-flow",
    #|    "elements": {
    #|      "L_Sys": { "role": "system" },
    #|      "S_Sync": { "system": "CloudERP" },
    #|      "DO_Elec": { "medium": "electronic" }
    #|    }
    #|  },
    #|  "mapping": [
    #|    {
    #|      "asIs": ["T_Print", "T_Reenter"],
    #|      "toBe": ["S_Sync"],
    #|      "note": "Eliminate printing and manual reentry via API sync"
    #|    }
    #|  ]
    #|}
    ,
  )
  let report = compare_processes(as_is, to_be, options~)
  assert_eq(report.diagnostics.length(), 0)
  assert_eq(report.metrics.as_is.human_tasks, 4)
  assert_eq(report.metrics.as_is.automatic_tasks, 0)
  assert_eq(report.metrics.to_be.human_tasks, 1)
  assert_eq(report.metrics.to_be.automatic_tasks, 1)
  assert_eq(report.metrics.delta["human_tasks"], -3)
  assert_eq(report.metrics.delta["automatic_tasks"], 1)
  assert_eq(report.metrics.delta["paper_objects"], -1)
  assert_eq(report.metrics.delta["electronic_objects"], 1)
  assert_eq(report.metrics.delta["reentries"], -1)
  assert_eq(report.metrics.delta["prints"], -1)

  let explicit = report.correspondences[0]
  assert_eq(explicit.source, "explicit")
  assert_eq(explicit.kind, "automated")
  assert_true(explicit.tags.contains("automated"))
  assert_true(explicit.tags.contains("paperless"))
  assert_true(explicit.tags.contains("reentry-eliminated"))
  assert_true(explicit.tags.contains("print-eliminated"))

  assert_true(
    report.correspondences.any(fn(c) {
      c.source == "label" &&
      c.as_is == ["T_Draft"] &&
      c.to_be == ["T_Draft2"] &&
      c.tags.contains("documentation-changed")
    }),
  )
  assert_true(
    report.correspondences.any(fn(c) {
      c.source == "label" &&
      c.as_is == ["DO_Paper"] &&
      c.to_be == ["DO_Elec"] &&
      c.kind == "digitized"
    }),
  )
  assert_true(
    report.correspondences.any(fn(c) {
      c.source == "unmatched" && c.as_is == ["T_Archive"] && c.kind == "removed"
    }),
  )
  assert_true(
    report.transition_risks.any(fn(r) {
      r.code == "new-system" && r.element_id == "CloudERP"
    }),
  )
  assert_true(
    report.transition_risks.any(fn(r) {
      r.code == "dropped-system" && r.element_id == "LegacyERP"
    }),
  )
  assert_true(
    report.manual_updates.any(fn(m) {
      m.id == "T_Draft2" && m.reason == "documentation-changed"
    }),
  )
  let md = render_comparison_markdown(report)
  assert_true(md.contains("# As-Is vs To-Be Process Comparison"))
  assert_true(md.contains("S_Sync"))

  let svg = render_comparison_svg(as_is, to_be, options~)
  assert_true(svg.contains("data-compare-panel='as-is'"))
  assert_true(svg.contains("data-compare-panel='to-be'"))
  assert_true(svg.contains("data-compare-kind='automated'"))
  assert_true(svg.contains("data-compare-kind='removed'"))
  assert_true(svg.contains("data-correspondence='#1'"))
}

///|
test "compare_processes suggests heuristic mappings and computes effort and cost savings" {
  let as_is_xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:example:p3">
    #|  <process id="P_AsIs">
    #|    <laneSet id="LS1">
    #|      <lane id="L_Mgr" name="上長">
    #|        <flowNodeRef>Start</flowNodeRef>
    #|        <flowNodeRef>T_Stamp</flowNodeRef>
    #|      </lane>
    #|      <lane id="L_Acc" name="経理">
    #|        <flowNodeRef>T_Manual</flowNodeRef>
    #|        <flowNodeRef>End</flowNodeRef>
    #|      </lane>
    #|    </laneSet>
    #|    <startEvent id="Start" name="開始"/>
    #|    <userTask id="T_Stamp" name="経費申請を承認"/>
    #|    <userTask id="T_Manual" name="会計システムへ手入力"/>
    #|    <endEvent id="End" name="終了"/>
    #|    <sequenceFlow id="F1" sourceRef="Start" targetRef="T_Stamp"/>
    #|    <sequenceFlow id="F2" sourceRef="T_Stamp" targetRef="T_Manual"/>
    #|    <sequenceFlow id="F3" sourceRef="T_Manual" targetRef="End"/>
    #|  </process>
    #|</definitions>
  let to_be_xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:example:p3">
    #|  <process id="P_ToBe">
    #|    <laneSet id="LS2">
    #|      <lane id="L_Mgr2" name="上長">
    #|        <flowNodeRef>Start</flowNodeRef>
    #|        <flowNodeRef>T_Online</flowNodeRef>
    #|      </lane>
    #|      <lane id="L_Sys" name="システム">
    #|        <flowNodeRef>S_Auto</flowNodeRef>
    #|        <flowNodeRef>End</flowNodeRef>
    #|      </lane>
    #|    </laneSet>
    #|    <startEvent id="Start" name="開始"/>
    #|    <userTask id="T_Online" name="経費申請をオンライン承認"/>
    #|    <serviceTask id="S_Auto" name="会計システム自動連携"/>
    #|    <endEvent id="End" name="終了"/>
    #|    <sequenceFlow id="G1" sourceRef="Start" targetRef="T_Online"/>
    #|    <sequenceFlow id="G2" sourceRef="T_Online" targetRef="S_Auto"/>
    #|    <sequenceFlow id="G3" sourceRef="S_Auto" targetRef="End"/>
    #|  </process>
    #|</definitions>
  let (as_is, _) = parse(as_is_xml)
  let (to_be, _) = parse(to_be_xml)
  let options = @json.parse(
    #|{
    #|  "effort": {
    #|    "monthlyVolume": 600,
    #|    "hourlyRate": 3000,
    #|    "currency": "JPY",
    #|    "defaultHumanMinutes": 10,
    #|    "defaultAutoMinutes": 0.5,
    #|    "asIsMinutes": { "T_Manual": 15 },
    #|    "toBeMinutes": { "T_Online": 5 }
    #|  }
    #|}
    ,
  )
  let report = compare_processes(as_is, to_be, options~)
  assert_true(
    report.suggested_mappings.any(fn(s) {
      s.as_is == ["T_Stamp"] &&
      s.to_be == ["T_Online"] &&
      s.score >= 0.5 &&
      s.reasons.contains("similar-label") &&
      s.reasons.contains("same-lane")
    }),
  )
  assert_true(
    report.suggested_mappings.any(fn(s) {
      s.as_is == ["T_Manual"] &&
      s.to_be == ["S_Auto"] &&
      s.suggested_kind == "automated" &&
      s.reasons.contains("automation-candidate")
    }),
  )
  assert_true(report.effort.enabled)
  assert_eq(report.effort.as_is_minutes_per_case, 25.0)
  assert_eq(report.effort.to_be_minutes_per_case, 5.5)
  assert_eq(report.effort.saved_minutes_per_case, 19.5)
  assert_eq(report.effort.saved_hours_per_month, 195.0)
  assert_eq(report.effort.saved_cost_per_month, 585000.0)
  assert_eq(report.effort.saved_cost_per_year, 7020000.0)

  let md = render_comparison_markdown(report)
  assert_true(md.contains("## Effort & Cost Estimate"))
  assert_true(md.contains("## Suggested Correspondences"))
}

///|
test "compare_processes reports invalid mapping IDs as error diagnostics" {
  let xml =
    #|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" targetNamespace="urn:example">
    #|  <process id="P"><task id="T1" name="One"/></process>
    #|</definitions>
  let (doc, _) = parse(xml)
  let options = @json.parse(
    #|{"mapping":[{"asIs":["Missing"],"toBe":["T1"]}]}
    ,
  )
  let report = compare_processes(doc, doc, options~)
  assert_true(
    report.diagnostics.any(fn(d) {
      d.code == "invalid-compare-mapping" && d.severity == "error"
    }),
  )
}
