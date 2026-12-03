///|
let xor_warning = "xor-unconditional-flow-order"

///|
let xor_gateway = "<b:exclusiveGateway id=\"Decision\"/>"

///|
let xor_condition =
  #|<b:conditionExpression xsi:type="b:tFormalExpression">${approved}</b:conditionExpression>

///|
let xor_fallback =
  #|<b:sequenceFlow id="Fallback" sourceRef=" &#9;tn:Decision&#13; " targetRef=" &#10;tn:Escalate "/>

///|
let xor_approved =
  $|<b:sequenceFlow id="Approved" sourceRef="Decision" targetRef="Approve">\{xor_condition}</b:sequenceFlow>

///|
let xor_lint_fixture =
  $|<b:definitions xmlns:b="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:tn="urn:approval" xmlns:ext="urn:external" targetNamespace="urn:approval">
  $|  <b:process id="Process" isExecutable=" &#9;1&#13; ">
  $|    <b:task id="Start"/>
  $|    <b:task id="Escalate"/>
  $|    <b:task id="Approve"/>
  $|    \{xor_gateway}
  $|    <b:sequenceFlow id="Incoming" sourceRef="Start" targetRef="Decision"/>
  $|    \{xor_fallback}
  $|    \{xor_approved}
  $|  </b:process>
  $|</b:definitions>

///|
fn xor_order_findings(doc : Document) -> Array[Diagnostic] {
  lint(doc, config={ preset: "none", rules: Map([(xor_warning, "warning")]), })
}

///|
test "XOR order lint is explicit and leaves upstream rule results intact" {
  let explicit =
    #|<b:exclusiveGateway id="Decision"><b:outgoing> &#9;tn:Fallback&#13; </b:outgoing><b:outgoing>Approved</b:outgoing></b:exclusiveGateway>
  let source = xor_lint_fixture.replace(old=xor_gateway, new=explicit)
  let (doc, _) = parse(source)
  let before = stringify(doc)
  let findings = xor_order_findings(doc)
  assert_eq(
    findings.map(issue => (issue.code, issue.element_id, issue.severity)),
    [(xor_warning, Some("Fallback"), "warning")],
  )
  assert_eq(findings[0].line, Some(8))
  assert_true(
    findings[0].message.contains(
      "Add a condition or set this flow as the default",
    ),
  )
  for preset in ["recommended", "correctness", "none"] {
    assert_false(
      lint(doc, config={ preset, rules: {}, }).any(issue => {
        issue.code == xor_warning
      }),
    )
  }
  assert_false(lint(doc).any(issue => issue.code == xor_warning))
  let existing = lint(doc, config={
    preset: "none",
    rules: Map([("conditional-flows", "warn"), (xor_warning, "off")]),
  })
  assert_eq(
    existing.map(issue => {
      (issue.code, issue.element_id, issue.severity, issue.message)
    }),
    [
      (
        "conditional-flows",
        Some("Fallback"),
        "warning",
        "Sequence flow is missing condition",
      ),
    ],
  )
  assert_eq(stringify(doc), before)
}

///|
test "XOR order lint supports editable nested scopes and reports the first matching flow once" {
  let nested = xor_lint_fixture
    .replace(
      old="    <b:task id=\"Start\"/>",
      new="    <b:subProcess id=\"Nested\"><b:task id=\"Start\"/>",
    )
    .replace(old="</b:process>", new="</b:subProcess></b:process>")
    .replace(
      old=xor_fallback,
      new=xor_fallback +
        "<b:sequenceFlow id=\"Other\" sourceRef=\"Decision\" targetRef=\"Start\"/>",
    )
    .replace(old=" &#9;1&#13; ", new=" &#10;true&#9; ")
  let (doc, _) = parse(nested)
  assert_eq(xor_order_findings(doc).map(issue => issue.element_id), [
    Some("Fallback"),
  ])
  let default_gateway =
    #|<b:exclusiveGateway id="Decision" default=" &#9;tn:Fallback&#10; "/>
  let (with_default, _) = parse(
    nested.replace(old=xor_gateway, new=default_gateway),
  )
  assert_eq(xor_order_findings(with_default).map(issue => issue.element_id), [
    Some("Other"),
  ])
}

///|
test "XOR order lint skips ordering conflicts, ineligible branches and nonexec processes" {
  let cases = [
    (
      "reversed explicit order", xor_gateway, "<b:exclusiveGateway id=\"Decision\"><b:outgoing>Approved</b:outgoing><b:outgoing>Fallback</b:outgoing></b:exclusiveGateway>",
    ),
    (
      "partial explicit order", xor_gateway, "<b:exclusiveGateway id=\"Decision\"><b:outgoing>Fallback</b:outgoing></b:exclusiveGateway>",
    ),
    (
      "duplicate explicit edge", xor_gateway, "<b:exclusiveGateway id=\"Decision\"><b:outgoing>Fallback</b:outgoing><b:outgoing>Fallback</b:outgoing></b:exclusiveGateway>",
    ),
    (
      "incoming in explicit order", xor_gateway, "<b:exclusiveGateway id=\"Decision\"><b:outgoing>Fallback</b:outgoing><b:outgoing>Incoming</b:outgoing></b:exclusiveGateway>",
    ),
    (
      "non-XML whitespace in explicit order", xor_gateway, "<b:exclusiveGateway id=\"Decision\"><b:outgoing>&#160;Fallback</b:outgoing><b:outgoing>Approved</b:outgoing></b:exclusiveGateway>",
    ),
    ("all unconditional", xor_condition, ""),
    ("single outgoing", xor_approved, ""),
    (
      "intentional last unconditional",
      xor_fallback + "\n    " + xor_approved,
      xor_approved + xor_fallback,
    ),
    (
      "valid default", xor_gateway, "<b:exclusiveGateway id=\"Decision\" default=\" &#9;tn:Fallback&#10; \"/>",
    ),
    (
      "conditioned default", xor_gateway, "<b:exclusiveGateway id=\"Decision\" default=\"Approved\"/>",
    ),
    (
      "incoming default", xor_gateway, "<b:exclusiveGateway id=\"Decision\" default=\"Incoming\"/>",
    ),
    (
      "empty default", xor_gateway, "<b:exclusiveGateway id=\"Decision\" default=\"\"/>",
    ),
    (
      "ambiguous default", xor_gateway, "<b:exclusiveGateway id=\"Decision\" default=\"Fallback\" b:default=\"Incoming\"/>",
    ),
    ("missing executable flag", " isExecutable=\" &#9;1&#13; \"", ""),
    ("false executable flag", "&#9;1&#13;", "false"),
    ("malformed executable flag", "&#9;1&#13;", "TRUE"),
    ("non-XML whitespace around executable flag", "&#9;1&#13;", "&#160;true"),
    ("different gateway kind", "exclusiveGateway", "inclusiveGateway"),
  ]
  for (name, before, after) in cases {
    let (doc, _) = parse(xor_lint_fixture.replace(old=before, new=after))
    assert_eq((name, xor_order_findings(doc).length()), (name, 0))
  }
}

///|
test "XOR order lint suppresses ambiguous references and unsupported flows or conditions" {
  let cases = [
    ("duplicate gateway", xor_gateway, xor_gateway + xor_gateway),
    ("duplicate edge", xor_fallback, xor_fallback + xor_fallback),
    (
      "duplicate target", "<b:task id=\"Approve\"/>", "<b:task id=\"Approve\"/><b:task id=\"Approve\"/>",
    ),
    ("unknown target", "tn:Escalate", "tn:Unknown"),
    ("foreign source", "tn:Decision", "ext:Decision"),
    ("foreign target", "tn:Escalate", "ext:Escalate"),
    ("malformed QName", "tn:Escalate", "tn::Escalate"),
    (
      "non-XML whitespace around target", "&#10;tn:Escalate", "&#160;tn:Escalate",
    ),
    (
      "shadowed local namespace",
      xor_fallback,
      xor_fallback.replace(old="id=", new="xmlns:tn=\"urn:external\" id="),
    ),
    (
      "edge outside scope",
      xor_fallback,
      "<b:subProcess id=\"Nested\">" + xor_fallback + "</b:subProcess>",
    ),
    (
      "unsupported target", "<b:task id=\"Approve\"/>", "<b:startEvent id=\"Approve\"/>",
    ),
    (
      "foreign edge",
      xor_fallback,
      xor_fallback +
      "<ext:sequenceFlow id=\"Foreign\" sourceRef=\"Decision\" targetRef=\"Escalate\"/>",
    ),
    (
      "foreign condition",
      xor_condition,
      xor_condition.replace_all(
        old="b:conditionExpression",
        new="ext:conditionExpression",
      ),
    ),
    ("foreign type", "b:tFormalExpression", "ext:tFormalExpression"),
    ("unsupported language", "xsi:type=", "language=\"custom\" xsi:type="),
    ("duplicate conditions", xor_condition, xor_condition + xor_condition),
    ("empty condition", "${approved}", "&#10; "),
    ("nested condition body", "${approved}", "<ext:expression/>"),
    (
      "extension on unconditional flow",
      xor_fallback,
      xor_fallback.replace(
        old="/>",
        new="><b:extensionElements><ext:routing/></b:extensionElements></b:sequenceFlow>",
      ),
    ),
  ]
  for (name, before, after) in cases {
    let (doc, _) = parse(xor_lint_fixture.replace(old=before, new=after))
    assert_eq((name, xor_order_findings(doc).length()), (name, 0))
  }
}

///|
test "XOR order lint clears after editing either the default or the earlier condition" {
  let (doc, _) = parse(xor_lint_fixture)
  let editor = Editor::new(doc)
  let before = stringify(editor.document())
  ignore(
    editor.apply(SetGatewayDefault(id="Decision", flow_id=Some("Fallback"))),
  )
  assert_true(xor_order_findings(editor.document()).is_empty())
  ignore(editor.apply(SetGatewayDefault(id="Decision", flow_id=None)))
  assert_eq(stringify(editor.document()), before)
  assert_eq(
    xor_order_findings(editor.document()).map(issue => issue.element_id),
    [Some("Fallback")],
  )
  ignore(
    editor.apply(
      SetProperty(
        id="Fallback",
        property="conditionExpression",
        value="${!approved}",
      ),
    ),
  )
  assert_true(xor_order_findings(editor.document()).is_empty())
  assert_true(editor.undo())
  assert_eq(stringify(editor.document()), before)
  assert_eq(
    xor_order_findings(editor.document()).map(issue => issue.element_id),
    [Some("Fallback")],
  )
}
