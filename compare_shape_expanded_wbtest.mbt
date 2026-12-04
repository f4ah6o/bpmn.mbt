///|
fn compare_expansion_xml(attributes : String, typed~ : Bool) -> String {
  let tag = if typed { "di:DiagramElement" } else { "d:BPMNShape" }
  let xsi_type = if typed { " xsi:type=\"d:BPMNShape\"" } else { "" }
  (
    $|<definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:d="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:v="urn:example" targetNamespace="urn:compare-expansion">
    $|<process id="P"><subProcess id="S"/></process>
    $|<d:BPMNDiagram id="D"><d:BPMNPlane bpmnElement="P">
    $|<\{tag}\{xsi_type} id="S_di" bpmnElement="S"\{attributes}><dc:Bounds x="0" y="0" width="160" height="120"/></\{tag}>
    $|</d:BPMNPlane></d:BPMNDiagram>
    $|<d:BPMNDiagram id="Other"><d:BPMNPlane bpmnElement="P">
    $|<d:BPMNShape id="S_other" bpmnElement="S" isExpanded="true"><dc:Bounds x="200" y="0" width="160" height="120"/></d:BPMNShape>
    $|</d:BPMNPlane></d:BPMNDiagram></definitions>
  )
}

///|
fn expansion_attribute(value : String?) -> String {
  match value {
    Some(value) => " isExpanded=\"\{value}\""
    None => ""
  }
}

///|
test "Compare isExpanded uses DI boolean semantics and preserves XML and DI identity" {
  let yes = Json::boolean(true)
  let no = Json::boolean(false)
  let padded_true = " &#9;true&#10;&#13; "
  let padded_one = " &#9;1&#10;&#13; "
  let cases = [
    (Some("false"), Some(padded_true), [(no, yes)]),
    (Some("false"), Some(padded_one), [(no, yes)]),
    (Some("true"), Some("false"), [(yes, no)]),
    (Some("true"), Some(padded_true), []),
    (Some("1"), Some(padded_one), []),
    (Some("true"), Some(padded_one), []),
    (Some("false"), Some(" &#9;false&#10;&#13; "), []),
    (Some("0"), Some(" &#9;0&#10;&#13; "), []),
    (Some("false"), Some(" &#9;0&#10;&#13; "), []),
    (None, Some("false"), [(Json::null(), no)]),
    (Some("true"), Some("\u{a0}true"), [(yes, no)]),
    (Some("true"), Some("tr&#9;ue"), [(yes, no)]),
  ]
  for typed in [false, true] {
    for (old, new, changes) in cases {
      let old_attr = expansion_attribute(old)
      let new_attr = expansion_attribute(new)
      let old_xml = compare_expansion_xml(old_attr, typed~)
      let new_xml = compare_expansion_xml(new_attr, typed~)
      let (before, _) = parse(old_xml)
      let (after, _) = parse(new_xml)
      let detailed = diff_detailed(before, after)
      assert_eq(detailed.added, [])
      assert_eq(detailed.removed, [])
      assert_eq(detailed.semantic.length(), 0)
      assert_eq(
        detailed.geometry.map(row => {
          (
            row.id,
            row.diagram_id,
            row.di_key,
            row.di_kind,
            row.di_id,
            row.property,
            row.before,
            row.after,
          )
        }),
        changes.map(pair => {
          (
            "S",
            "D",
            "S_di",
            "bpmndi:BPMNShape",
            Some("S_di"),
            "isExpanded",
            pair.0,
            pair.1,
          )
        }),
      )
      assert_eq(
        diff(before, after).geometry.map(row => {
          (row.id, row.diagram_id, row.property, row.before, row.after)
        }),
        changes.map(pair => ("S", Some("D"), "isExpanded", pair.0, pair.1)),
      )
      let xml_changes = diff_xml(old_xml, new_xml).filter(line => {
        !line.has_prefix(" ")
      })
      assert_eq(xml_changes, [
        "-" + old_xml.split("\n").to_array()[3].to_owned(),
        "+" + new_xml.split("\n").to_array()[3].to_owned(),
      ])
      assert_true(
        stringify(before).contains(
          "id=\"S_di\" bpmnElement=\"S\"" + old_attr + "><",
        ),
      )
      assert_true(
        stringify(after).contains(
          "id=\"S_di\" bpmnElement=\"S\"" + new_attr + "><",
        ),
      )
    }
  }

  let (before, _) = parse(
    compare_expansion_xml(
      " isHorizontal=\"true\" isMarkerVisible=\"1\" v:isExpanded=\"false\" v:note=\"keep\"",
      typed=false,
    ),
  )
  let (after, _) = parse(
    compare_expansion_xml(
      " isHorizontal=\" true \" isMarkerVisible=\" 1 \" v:isExpanded=\" true \" v:note=\"keep\"",
      typed=false,
    ),
  )
  let canary = diff_detailed(before, after)
  assert_eq(canary.semantic.length(), 0)
  assert_eq(
    canary.geometry.map(row => {
      (row.diagram_id, row.di_key, row.property, row.before, row.after)
    }),
    [
      ("D", "S_di", "isHorizontal", yes, no),
      ("D", "S_di", "isMarkerVisible", yes, no),
      (
        "D",
        "S_di",
        "urn:example#isExpanded",
        Json::string("false"),
        Json::string(" true "),
      ),
    ],
  )
  assert_true(
    stringify(after).contains("v:isExpanded=\" true \" v:note=\"keep\""),
  )
}
